"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, File as FileIcon, FileVideo, Image as ImageIcon, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Problem, money } from "@/components/developers/kit";
import { cn } from "@/lib/utils";
import { storageSamples } from "../models/samples";
import { Confirm, Drawer, Empty, Id, Table, Waiting, ago, bytes } from "../ui";
import { PlayError, usePlayCall } from "./call";
import { ErrorNote, PlayFrame, SideNote } from "./parts";
import type { PlayProps } from "./playground";

type Item = { id: string; bytes: number; modified: string };
type List = { items: Item[]; bytes: number; objects?: number; next?: string; limits: { objects: number; bytes: number; objectBytes: number } };
type Shown = { item: Item; url?: string; type?: string; error?: PlayError };

/** The API lists files by ID. People look for the one they just added. */
const newest = (items: Item[]) => [...items].sort((a, b) => Date.parse(b.modified) - Date.parse(a.modified));

export function StoragePlay({ project, catalog }: PlayProps) {
  const call = usePlayCall(project.id);
  const [list, setList] = useState<List | null>(null);
  const [error, setError] = useState<PlayError | null>(null);
  const [note, setNote] = useState<PlayError | null>(null);
  const [sending, setSending] = useState(0);
  const [over, setOver] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [removing, setRemoving] = useState<Item | null>(null);
  const [more, setMore] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const asError = (cause: unknown, fallback: string) => (cause instanceof PlayError ? cause : new PlayError(fallback, 0, null, null));

  const load = useCallback(async (after?: string) => {
    setError(null);
    try {
      const { data } = (await (await call(`storage/objects${after ? `?after=${encodeURIComponent(after)}` : ""}`)).json()) as { data: List };
      setList((now) => (after && now ? { ...data, items: [...now.items, ...data.items] } : data));
    } catch (cause) {
      setError(asError(cause, "The files could not be loaded."));
    }
  }, [call]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { if (shown?.url) URL.revokeObjectURL(shown.url); }, [shown?.url]);

  async function upload(files: FileList | null) {
    const chosen = Array.from(files ?? []);
    if (!chosen.length) return;
    setNote(null);
    setSending(chosen.length);
    for (const file of chosen) {
      try {
        if (file.size > 4_000_000) throw new PlayError(`${file.name} is over the playground's 4 MB. The API takes files up to ${bytes(list?.limits.objectBytes ?? 100_000_000)}.`, 413, null, null);
        const form = new FormData();
        form.set("file", file);
        await call(`storage/objects/${crypto.randomUUID()}`, { method: "POST", body: form });
      } catch (cause) {
        setNote(asError(cause, `${file.name} could not be uploaded.`));
      }
      setSending((now) => now - 1);
    }
    setSending(0);
    await load();
  }
  async function open(item: Item) {
    setShown({ item });
    try {
      const file = await (await call(`storage/objects/${item.id}`)).blob();
      setShown({ item, url: URL.createObjectURL(file), type: file.type });
    } catch (cause) {
      setShown({ item, error: asError(cause, "The file could not be opened.") });
    }
  }
  async function remove(item: Item) {
    await call(`storage/objects/${item.id}`, { method: "DELETE" });
    setShown(null);
    setRemoving(null);
    await load();
  }
  const { perGbMonth, freeGb, transferPerGb } = catalog.storage;
  return (
    <PlayFrame kind="storage" code={storageSamples()}
      actions={<><Button className="h-9 rounded-lg" disabled={sending > 0} onClick={() => picker.current?.click()}><Upload strokeWidth={1.75} />{sending ? `Uploading ${sending}` : "Upload"}</Button><input ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav" onChange={(event) => { void upload(event.target.files); event.target.value = ""; }} /></>}
      settings={<>
        <dl className="space-y-4 text-sm">
          <div><dt className="text-xs text-muted-foreground">In use</dt><dd className="mt-1 text-lg font-medium tabular-nums">{list ? bytes(list.bytes) : "…"}</dd>{list && <><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className="h-full rounded-full bg-foreground" style={{ width: `${Math.min(100, Math.max(list.bytes ? 1 : 0, (list.bytes / list.limits.bytes) * 100))}%` }} /></div><p className="mt-1.5 text-xs text-muted-foreground">of {bytes(list.limits.bytes)}</p></>}</div>
          <div><dt className="text-xs text-muted-foreground">Files</dt><dd className="mt-1 tabular-nums">{list ? (list.objects ?? list.items.length).toLocaleString() : "…"}{list && <span className="text-muted-foreground"> of {list.limits.objects.toLocaleString()}</span>}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Price</dt><dd className="mt-1 leading-6">{freeGb} GB free, then {money(perGbMonth)} per GB each month. Downloads cost {money(transferPerGb)} per GB.</dd></div>
        </dl>
        <SideNote>Files are private to this project. Only a key with the storage scopes can read them, so serve them to people through your own server.</SideNote>
      </>}>
      <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 transition-colors sm:px-8", over && "bg-accent")} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event) => { event.preventDefault(); setOver(false); void upload(event.dataTransfer.files); }}>
        {note && <ErrorNote error={note} className="mb-4" />}
        {error ? <Problem retry={() => void load()}>{error.message}</Problem> : !list ? <Waiting rows={4} />
          : !list.items.length ? <Empty title="No files yet" action={<Button variant="outline" className="h-9 rounded-lg" onClick={() => picker.current?.click()}><Upload strokeWidth={1.75} />Upload a file</Button>}>Drop an image, a video or a sound here. Results from the image and video playgrounds land here too.</Empty>
          : <><Table label="Files" min="30rem" head={["File", "Size", "Added", ""]}>{newest(list.items).map((item) => (
            <tr key={item.id} className="cursor-pointer border-t border-border transition-colors hover:bg-accent/60" onClick={() => void open(item)}>
              <td className="px-4 py-2.5"><button type="button" className="flex items-center gap-2.5 font-mono text-xs"><FileIcon className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />{item.id}</button></td>
              <td className="px-4 py-2.5 tabular-nums">{bytes(item.bytes)}</td><td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{ago(item.modified)}</td>
              <td className="px-4 py-2.5 text-right"><button type="button" aria-label={`Delete ${item.id}`} onClick={(event) => { event.stopPropagation(); setRemoving(item); }} className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"><Trash2 className="h-4 w-4" strokeWidth={1.75} /></button></td>
            </tr>
          ))}</Table>
            {list.next && <div className="mt-4 text-center"><Button variant="outline" className="h-9 rounded-lg" disabled={more} onClick={async () => { setMore(true); await load(list.next); setMore(false); }}>{more ? "Loading" : "Show more"}</Button></div>}</>}
      </div>
      <Drawer open={Boolean(shown)} onOpenChange={(next) => { if (!next) setShown(null); }} title="File"
        footer={shown && <><Button variant="outline" className="h-9 rounded-lg" onClick={() => setRemoving(shown.item)}><Trash2 strokeWidth={1.75} />Delete</Button>{shown.url && <Button asChild className="h-9 rounded-lg"><a href={shown.url} download={`${shown.item.id}.${(shown.type ?? "").split("/")[1]?.replace("jpeg", "jpg").replace("mpeg", "mp3") || "bin"}`}><Download strokeWidth={1.75} />Download</a></Button>}</>}>
        {shown && <div className="space-y-5">
          <div className="flex min-h-48 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
            {shown.error ? <ErrorNote error={shown.error} /> : !shown.url ? <p className="text-shimmer text-sm">Opening</p>
              : shown.type?.startsWith("image/") ? <img src={shown.url} alt="" className="max-h-96 w-full object-contain" /> : shown.type?.startsWith("video/") ? <video src={shown.url} controls playsInline className="max-h-96 w-full" /> : shown.type?.startsWith("audio/") ? <audio src={shown.url} controls className="w-full p-4" /> : <p className="p-6 text-sm text-muted-foreground">No preview for this kind of file.</p>}
          </div>
          <dl className="grid grid-cols-[6rem_1fr] gap-y-3 text-sm"><dt className="text-muted-foreground">ID</dt><dd><Id value={shown.item.id} /></dd><dt className="text-muted-foreground">Kind</dt><dd className="flex items-center gap-1.5">{shown.type?.startsWith("video") ? <FileVideo className="h-3.5 w-3.5" strokeWidth={1.75} /> : shown.type?.startsWith("image") ? <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.75} /> : null}{shown.type || "…"}</dd><dt className="text-muted-foreground">Size</dt><dd>{bytes(shown.item.bytes)}</dd><dt className="text-muted-foreground">Added</dt><dd>{new Date(shown.item.modified).toLocaleString()}</dd></dl>
        </div>}
      </Drawer>
      <Confirm open={Boolean(removing)} onOpenChange={(next) => { if (!next) setRemoving(null); }} title="Delete this file?" action="Delete file" onConfirm={() => remove(removing!)}>Your app will no longer be able to fetch it. This cannot be undone.</Confirm>
    </PlayFrame>
  );
}
