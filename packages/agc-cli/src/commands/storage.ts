import { Command } from "commander";
import { createHash } from "node:crypto";
import { mkdir, readFile, lstat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CommonsClient } from "@agent-commons/sdk";
import { loadConfig } from "../config.js";

const formats = new Map([
  ["image/png","png"],["image/jpeg","jpg"],["image/webp","webp"],
  ["video/mp4","mp4"],["video/webm","webm"],
  ["audio/mpeg","mp3"],["audio/wav","wav"]
]);
type Media = {id:string; mimeType:string; bytes:number; modified:string; sha256:string};
const format = "commons-storage-v1";
const digest=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
function filename(entry:Pick<Media,"id"|"mimeType">){
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(entry.id) || !formats.has(entry.mimeType))
    throw Error("Invalid media entry");
  return entry.id+"."+formats.get(entry.mimeType);
}
function scoped(){
  const {apiUrl,apiKey}=loadConfig();
  if (!apiKey?.startsWith("csk_")) throw Error("Set AGC_API_KEY to a scoped project key");
  return new CommonsClient({baseUrl:apiUrl,apiKey}).storage;
}
/** Everything, however many pages it takes. */
async function everything(storage:ReturnType<typeof scoped>){
  const first=(await storage.list()).data;
  const items=[...first.items];
  for(let after=first.next;after;){
    const page=(await storage.list({after})).data;
    items.push(...page.items);
    after=page.next;
  }
  return {...first,next:undefined,items};
}
async function verified(folder:string, media:Media){
  const path=join(folder,filename(media));
  const stat=await lstat(path);
  if (!stat.isFile() || stat.size!==media.bytes || stat.size>20*1024*1024) throw Error("Invalid file or size for "+media.id);
  const bytes=await readFile(path);
  if(digest(bytes)!==media.sha256)throw Error("Checksum mismatch for "+media.id);
  return bytes;
}
export function storageCommand(){
  const cmd=new Command("storage").description("Private project media. Supply a scoped AGC_API_KEY.");
  cmd.command("list").description("List objects, byte usage and limits as JSON")
    .action(async()=>{console.log(JSON.stringify(await everything(scoped()),null,2))});
  cmd.command("export <directory>").description("Save original files and a verified JSON manifest in a new directory")
    .action(async(folder:string)=>{
      const storage=scoped();
      const inventory=await everything(storage);
      await mkdir(folder,{mode:0o700});
      const items:Media[]=[];
      for(const item of inventory.items){
        const file=await storage.download(item.id);
        const mimeType=file.headers.get("content-type")?.split(";")[0]||"";
        const data=Buffer.from(await file.arrayBuffer());
        const sha256=digest(data);
        if(data.length!==item.bytes||sha256!==file.headers.get("x-content-sha256"))throw Error("File changed or failed verification for "+item.id);
        const entry={...item,mimeType,sha256};
        await writeFile(join(folder,filename(entry)),data,{flag:"wx",mode:0o600});
        items.push(entry);
      }
      if(JSON.stringify(inventory.items)!==JSON.stringify((await everything(storage)).items))throw Error("Inventory changed during export. Retry in a new directory.");
      const manifest={format,created:new Date().toISOString(),bytes:inventory.bytes,items};
      await writeFile(join(folder,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
      console.log("Exported and verified",items.length,"files");
    });
  cmd.command("import <directory>").description("Verify a media export locally. Add --apply to restore original IDs to the selected project.")
    .option("--apply","Write verified files to the destination")
    .action(async(folder:string,opts:{apply?:boolean})=>{
      const manifest=JSON.parse(await readFile(join(folder,"manifest.json"),"utf8"));
      if(manifest.format!==format||!Array.isArray(manifest.items)) throw Error("Unknown manifest format");
      const items=manifest.items as Media[];
      if(new Set(items.map(i=>i.id)).size!==items.length||items.reduce((n,item)=>n+item.bytes,0)!==manifest.bytes)throw Error("Invalid inventory");
      for(const item of items) await verified(folder,item);
      console.log("Verified",items.length,"files");
      if(!opts.apply)return;
      const storage=scoped();
      for(const item of items){
        const file=new Blob([new Uint8Array(await verified(folder,item))],{type:item.mimeType});
        const result=(await storage.upload(item.id,file)).data;
        if(result.sha256!==item.sha256||result.id!==item.id)throw Error("Restore verification failed");
      }
      console.log("Restored",items.length,"files");
    });
  return cmd;
}
