"use client";

import { useState } from "react";
import { ArrowUpRight, Bot, Database, Download, Monitor, AudioLines, BookOpen, Receipt } from "lucide-react";

const services = [
  { name: "Agents", icon: Bot, scopes: "agents:run · runtime:decisions", note: "Run a native agent and check input and output. Restricted projects use isolated text turns." },
  { name: "Live voice", icon: AudioLines, scopes: "runtime:realtime", note: "Hold natural spoken conversations with interruptions, captions and live checks." },
  { name: "Voice", icon: AudioLines, scopes: "runtime:transcribe · runtime:speech", note: "Choose transcription, speech or both. Use a built-in voice or a licensed project alias." },
  { name: "Image and film", icon: Bot, scopes: "runtime:media · storage:read · storage:write", note: "Turn a private picture into a new image or a silent clip. Set a spending limit for each job." },
  { name: "Private storage", icon: Database, scopes: "storage:read · storage:write", note: "Store private images and videos. Grant permanent deletion separately with storage:delete." },
  { name: "Computers", icon: Monitor, scopes: "compute:read · compute:write", note: "Use a separate compute key. Start with read access for monitoring. Provisioning can incur charges." },
  { name: "Distribution", icon: BookOpen, scopes: "distribution:read · distribution:claim", note: "Show licensed courses and games. Only approved free offers can be claimed directly." },
  { name: "Credit statements", icon: Receipt, scopes: "billing:read", note: "See captured credits by service, model and agent, including managed computer minutes. Direct Common OS fleets are separate." },
];

export function ProjectServices({projectId, manage}:{projectId?:string;manage:()=>void}){
  const [progress,setProgress] = useState("");
  const [busy,setBusy] = useState(false);
  async function exportRecords(){
    if(!projectId||busy)return;
    setBusy(true);
    setProgress("Collecting project records…");
    try{
      let cursor="",count=0;
      const lines:BlobPart[]=[];
      do{
        const res = await fetch("/api/developers/export?"+new URLSearchParams({projectId,cursor}),{cache:"no-store"});
        if(!res.ok) throw Error();
        const {data}=await res.json();
        if(data.project.id!==projectId||!Array.isArray(data.events)) throw Error();
        if(!cursor)lines.push(JSON.stringify({format:"commons-project-v1",project:data.project,keys:data.keys})+"\n");
        if(data.events.length)lines.push(data.events.map((e:unknown)=>JSON.stringify(e)).join("\n")+"\n");
        count+=data.events.length;
        setProgress("Collected "+count.toLocaleString()+" events");
        cursor=data.next;
      }while(cursor);
      lines.push('{"complete":true}\n');
      const url=URL.createObjectURL(new Blob(lines,{type:"application/x-ndjson"}));
      const anchor=document.createElement("a");
      anchor.download=projectId+"-records.jsonl";
      anchor.href=url;
      anchor.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),30000);
      setProgress("Prepared "+count.toLocaleString()+" usage events.");
    }catch{setProgress("Could not finish the export. Check your project role and try again.")}
    finally{setBusy(false)}
  }
  return <section className="mt-7 space-y-6">
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {services.map(({name,icon:Icon,scopes,note})=><div key={name} className="flex flex-col rounded-2xl border border-stone-200 bg-white p-5">
        <div className="mb-3 flex items-center gap-2"><Icon size={18}/><h2 className="font-semibold">{name}</h2></div>
        <p className="mb-4 flex-1 text-sm leading-5 text-stone-600">{note}</p>
        <code className="break-words text-xs">{scopes}</code>
        <button className="mt-4 inline-flex items-center gap-1 self-start text-xs font-semibold underline underline-offset-4" onClick={manage}>Manage keys <ArrowUpRight size={13}/></button>
      </div>)}
    </div>
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="font-semibold">Take your data with you</h2>
      <p className="text-sm text-stone-600">Download project settings, key names and permissions, and all retained API usage in JSON Lines format. Project creators and workspace owners or admins can export. Secret keys are excluded.</p>
      <button className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50" disabled={!projectId||busy} onClick={()=>void exportRecords()}><Download size={16}/>Download project records</button>
      <p role="status" className="text-xs">{progress}</p>
      <h3 className="font-semibold">Original media and credit statements</h3>
      <p className="text-sm text-stone-600">Install the Agent Commons CLI. Set AGC_API_KEY on your server with read access to the services you want. The export verifies each file and records its original ID and checksum. Import checks the files locally before you choose to apply them.</p>
      <pre className="overflow-x-auto rounded-xl bg-stone-950 p-4 text-xs leading-6 text-white">{"agc storage list\nagc storage export ./media\nagc storage import ./media\nagc billing project"}</pre>
    </div>
  </section>;
}
