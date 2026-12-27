"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, ImagePlus, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { money } from "@/components/developers/kit";
import type { CatalogModel, ModelKind, Setting } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { useParam } from "../context";
import { mediaSamples } from "../models/samples";
import { Pick } from "../pick";
import { Field } from "../ui";
import { PlayError, fitImage, useKept, usePlayCall, type PlayCall } from "./call";
import { ErrorNote, ModelPicker, PlayFrame, ReceiptLine, SideNote, Starters, startModel } from "./parts";
import type { PlayProps } from "./playground";

type Job = { id: string; status: "working" | "ready" | "failed"; outputId: string; estimatedCostUsd: number; actualCostUsd?: number; mimeType?: string; progress?: { fraction: number }; error?: { message: string } };
export type Made = {
  id: string; model: string; modelName: string; prompt: string; ratio: string; status: "working" | "ready" | "failed"; fraction: number; started: number; ms?: number;
  usd?: number; url?: string; mime?: string; outputId?: string; requestId: string | null; error?: PlayError;
};
type Reference = { id: string; url: string; ready: boolean };
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((done, stop) => {
  const timer = setTimeout(done, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); stop(new DOMException("Stopped", "AbortError")); }, { once: true });
});

/** Starts a job, waits for it and fetches the file. */
export async function makeMedia(call: PlayCall, body: Record<string, unknown>, signal: AbortSignal, onChange: (change: Partial<Made>) => void) {
  const started = performance.now();
  const first = await call("runtime/media", { method: "POST", body: JSON.stringify(body), signal });
  const requestId = first.headers.get("x-request-id");
  let job = ((await first.json()) as { data: Job }).data;
  onChange({ requestId, fraction: job.progress?.fraction ?? 0 });
  while (job.status === "working") {
    await wait(2_000, signal);
    job = ((await (await call(`runtime/media/${job.id}`, { signal })).json()) as { data: Job }).data;
    onChange({ fraction: job.progress?.fraction ?? 0 });
  }
  if (job.status === "failed") throw new PlayError(job.error?.message ?? "The model did not return a result. You were not charged.", 0, null, requestId);
  const file = await (await call(`storage/objects/${job.outputId}`, { signal })).blob();
  onChange({ status: "ready", fraction: 1, url: URL.createObjectURL(file), mime: job.mimeType ?? file.type, outputId: job.outputId, usd: job.actualCostUsd ?? job.estimatedCostUsd, ms: performance.now() - started });
}

/** What one result costs, when the price list says so plainly. */
export function estimate(model: CatalogModel | undefined, settings: Record<string, unknown>): number | undefined {
  const [first] = model?.prices ?? [];
  if (!model || !first) return undefined;
  if (first.unit === "request") return first.usd;
  if (first.unit !== "second" && first.unit !== "image") return undefined;
  const size = settings.resolution ?? settings.imageSize;
  // An automatic shape is charged as a wide one.
  const shape = { "3:2": "1536×1024", "2:3": "1024×1536", auto: "1536×1024" }[String(settings.aspectRatio)] ?? "1024×1024";
  // The names the price list uses for these settings, most exact first.
  const names = [
    `${settings.quality ?? "medium"}, ${shape}`,
    `${size}, ${settings.nativeAudio === true || settings.nativeAudio === "true" ? "with audio" : "silent"}`,
    `${size}`, "standard",
  ].map((name) => name.toLowerCase());
  const priced = model.prices.filter((price) => price.unit === first.unit && price.label !== "Each reference image");
  const price = priced.length === 1 ? priced[0] : names.map((name) => priced.find((item) => item.label.toLowerCase() === name)).find(Boolean);
  if (!price) return undefined;
  return first.unit === "image" ? price.usd : price.usd * Number(settings.durationSeconds ?? settings.duration ?? 0) || undefined;
}

const start = (model?: CatalogModel) => Object.fromEntries((model?.settings ?? []).filter((field) => field.default !== undefined).map((field) => [field.key, field.default]));
const tidy = (text: string) => (/^[a-z]/.test(text) ? text[0].toUpperCase() + text.slice(1) : text);

export function SettingField({ field, value, onChange }: { field: Setting; value: unknown; onChange: (value: unknown) => void }) {
  const id = `set-${field.key}`;
  if (field.type === "boolean")
    return <div className="flex items-center justify-between gap-3"><label htmlFor={id} className="text-sm">{field.label}</label><Switch id={id} checked={value === true || value === "true"} onCheckedChange={onChange} /></div>;
  return (
    <Field label={field.label} hint={field.help} docs="mediaRequest" htmlFor={id}>
      {field.options ? <Pick id={id} label={field.label} className="w-full" value={String(value ?? "")} onChange={onChange} options={field.options.map((option) => ({ id: option.value, label: tidy(option.label) }))} />
        : <Input id={id} className="h-9 rounded-lg bg-white" type={field.type === "number" ? "number" : "text"} min={field.min} max={field.max} step={field.step} value={String(value ?? "")} onChange={(event) => onChange(field.type === "number" && event.target.value !== "" ? Number(event.target.value) : event.target.value)} />}
    </Field>
  );
}

const ideas: Record<"image" | "video", string[]> = {
  image: ["A lighthouse at dawn, painted in soft watercolor", "Product photo of a ceramic mug on warm linen, soft window light", "Flat icon of a paper plane on a pale teal background"],
  video: ["Waves roll past a lighthouse at dawn, slow aerial shot", "A paper boat drifts down a rainy street, close to the water", "Steam rises from a cup of tea by a window, gentle morning light"],
};

export const ImagePlay = (props: PlayProps) => <MediaPlay {...props} kind="image" />;
export const VideoPlay = (props: PlayProps) => <MediaPlay {...props} kind="video" />;

function MediaPlay({ project, catalog, kind }: PlayProps & { kind: "image" | "video" }) {
  const call = usePlayCall(project.id);
  const kinds = useMemo<ModelKind[]>(() => [kind], [kind]);
  const [asked] = useParam("model");
  const [made, setMade] = useKept<Made[]>(`${kind}:${project.id}`, []);
  const [chosen, setChosen] = useKept<string>(`${kind}-model:${project.id}`, "");
  const [used, setUsed] = useState(false);
  const model = (!used && asked ? catalog.models.find((item) => item.id === asked && item.kind === kind && item.access === "ready") : undefined)
    ?? catalog.models.find((item) => item.id === chosen) ?? startModel(catalog, kinds);
  const [changed, setChanged] = useKept<Record<string, unknown>>(`${kind}-settings:${project.id}`, {});
  const [prompt, setPrompt] = useKept(`${kind}-prompt:${project.id}`, "");
  const [references, setReferences] = useState<Reference[]>([]);
  const [error, setError] = useState<PlayError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const jobs = useRef(new Map<string, AbortController>());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const settings = useMemo(() => {
    const base = start(model);
    // Keep a choice when the next model offers it too.
    for (const field of model?.settings ?? []) if (changed[field.key] !== undefined && (!field.options || field.options.some((option) => option.value === String(changed[field.key])))) base[field.key] = changed[field.key];
    return base;
  }, [model, changed]);
  const cost = estimate(model, settings);
  const most = Math.min(8, model?.maxInputs ?? 0);
  // Room for the largest price tier, so a request is never refused for a few cents.
  const ceiling = Math.min(20, Math.max(1, Math.ceil((cost ?? 1) * 2)));
  const body = (forCode = false) => ({
    model: model?.id ?? "", prompt: prompt.trim() || ideas[kind][0], ...(Object.keys(settings).length ? { settings } : {}),
    ...(references.length ? { inputs: forCode ? references.map((_, i) => `FILE_ID_${i + 1}`) : references.map((item) => item.id) } : {}), maxCostUsd: ceiling,
  });
  const uploading = references.some((item) => !item.ready);
  const working = made.filter((item) => item.status === "working").length;

  async function attach(files: FileList | null) {
    setNote(null);
    for (const file of Array.from(files ?? []).slice(0, most - references.length)) {
      const id = crypto.randomUUID();
      try {
        const small = await fitImage(file);
        setReferences((now) => [...now, { id, url: URL.createObjectURL(small), ready: false }]);
        const form = new FormData();
        form.set("file", small, "reference");
        await call(`storage/objects/${id}`, { method: "POST", body: form });
        setReferences((now) => now.map((item) => (item.id === id ? { ...item, ready: true } : item)));
      } catch (cause) {
        setReferences((now) => now.filter((item) => item.id !== id));
        if (cause instanceof PlayError) setError(cause);
        else setNote(cause instanceof Error ? cause.message : "That image could not be used.");
      }
    }
  }

  async function run() {
    if (!model || !prompt.trim() || uploading || working >= 3) return;
    setError(null);
    setNote(null);
    const id = crypto.randomUUID();
    const abort = new AbortController();
    jobs.current.set(id, abort);
    const patch = (change: Partial<Made>) => setMade((now) => now.map((item) => (item.id === id ? { ...item, ...change } : item)));
    setMade((now) => [{ id, model: model.id, modelName: model.name, prompt: prompt.trim(), ratio: String(settings.aspectRatio ?? (kind === "video" ? "16:9" : "1:1")), status: "working", fraction: 0, started: Date.now(), requestId: null }, ...now]);
    try {
      await makeMedia(call, { id, ...body() }, abort.signal, patch);
    } catch (cause) {
      if (abort.signal.aborted) setMade((now) => now.filter((item) => item.id !== id));
      else patch({ status: "failed", error: cause instanceof PlayError ? cause : new PlayError("The connection was lost. The job may still finish in your storage.", 0, null, null) });
    } finally {
      jobs.current.delete(id);
    }
  }

  return (
    <PlayFrame kind={kind === "image" ? "images" : "video"} code={mediaSamples(body(true))}
      settings={<>
        <Field label="Model"><ModelPicker catalog={catalog} kinds={kinds} value={model?.id ?? ""} className="w-full" onChange={(next) => { setChosen(next.id); setUsed(true); setReferences((now) => now.slice(0, Math.min(8, next.maxInputs ?? 0))); }} />{model && <p className="mt-2 text-xs leading-5 text-muted-foreground">{model.description}</p>}</Field>
        {(model?.settings ?? []).map((field) => <SettingField key={`${model!.id}-${field.key}`} field={field} value={settings[field.key]} onChange={(value) => setChanged((now) => ({ ...now, [field.key]: value }))} />)}
        <SideNote>Results are saved to this project&rsquo;s private storage, where your app can fetch them. Remove the ones you do not need.</SideNote>
      </>}>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 sm:px-8">
        {made.length ? (
          <ul className={cn("grid gap-6", made.length === 1 ? "mx-auto max-w-2xl" : "sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2")}>
            {made.map((item) => <Result key={item.id} item={item} kind={kind}
              onAgain={() => { setPrompt(item.prompt); box.current?.focus(); }}
              onRemove={async () => {
                jobs.current.get(item.id)?.abort();
                if (item.outputId) await call(`storage/objects/${item.outputId}`, { method: "DELETE" }).catch(() => undefined);
                if (item.url) URL.revokeObjectURL(item.url);
                setMade((now) => now.filter((other) => other.id !== item.id));
              }} />)}
          </ul>
        ) : <Starters title={kind === "image" ? "Make an image" : "Make a video"} text={kind === "image" ? "Describe a picture, or add one of your own to edit. You see the price before you run it." : "Describe a short clip, or start from a picture. Most take one to three minutes."} items={ideas[kind]} onPick={(idea) => { setPrompt(idea); box.current?.focus(); }} />}
      </div>
      <div className="shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 sm:px-8">
        <div className="mx-auto max-w-3xl space-y-2">
          {error && <ErrorNote error={error} />}{note && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{note}</p>}
          <form className="rounded-2xl border border-border bg-white p-2 shadow-composer focus-within:border-foreground/25" onSubmit={(event) => { event.preventDefault(); void run(); }}>
            {references.length > 0 && <div className="flex flex-wrap gap-2 px-2 pb-1 pt-1.5">{references.map((item, i) => (
              <span key={item.id} className="relative"><img src={item.url} alt={`Reference ${i + 1}`} className={cn("h-14 w-14 rounded-lg border border-border object-cover", !item.ready && "animate-pulse opacity-60")} />
                <button type="button" aria-label={`Remove reference ${i + 1}`} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-white shadow-card" onClick={() => { setReferences((now) => now.filter((other) => other.id !== item.id)); void call(`storage/objects/${item.id}`, { method: "DELETE" }).catch(() => undefined); }}><X className="h-3 w-3" strokeWidth={2} /></button></span>
            ))}</div>}
            <textarea ref={box} rows={2} aria-label="Prompt" value={prompt} placeholder={references.length ? "Say what to change" : kind === "image" ? "Describe the image" : "Describe the clip"} onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void run(); } }}
              className="block max-h-48 min-h-14 w-full resize-none bg-transparent px-2.5 py-2 text-base leading-6 outline-none [field-sizing:content] placeholder:text-muted-foreground sm:text-sm sm:leading-6" />
            <div className="flex items-center justify-between gap-3">
              <button type="button" aria-label="Add a picture" title={most ? "Add a picture" : "This model does not take pictures"} disabled={references.length >= most} onClick={() => picker.current?.click()} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"><ImagePlus className="h-4 w-4" strokeWidth={1.75} /></button>
              <input ref={picker} type="file" hidden multiple={most > 1} accept="image/png,image/jpeg,image/webp" onChange={(event) => { void attach(event.target.files); event.target.value = ""; }} />
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">{cost !== undefined && `About ${money(cost)}`}</span>
              <Button type="submit" size="sm" className="h-8 rounded-lg" disabled={!prompt.trim() || uploading || working >= 3}>{references.length && kind === "image" ? "Edit" : "Make"}</Button>
            </div>
          </form>
        </div>
      </div>
    </PlayFrame>
  );
}

function Result({ item, kind, onAgain, onRemove }: { item: Made; kind: "image" | "video"; onAgain: () => void; onRemove: () => void }) {
  const [w, h] = item.ratio.split(":").map(Number);
  const shape = w && h ? w / h : 1;
  // A result fits in view with its details, whatever its shape.
  const size = { width: `min(100%, calc(56dvh * ${shape}))` };
  return (
    <li className="min-w-0">
      <div className="group relative overflow-hidden rounded-xl border border-border bg-muted" style={item.status === "ready" ? size : { ...size, aspectRatio: String(shape) }}>
        {item.status === "ready" && item.url && (kind === "image"
          ? <img src={item.url} alt={item.prompt} className="block w-full bg-[repeating-conic-gradient(rgb(0_0_0/0.04)_0_25%,transparent_0_50%)] bg-[length:16px_16px]" />
          : <video src={item.url} controls playsInline loop className="block w-full" />)}
        {item.status === "working" && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6"><p className="text-shimmer text-sm">{item.fraction > 0.84 ? "Almost there" : kind === "image" ? "Drawing" : "Filming"}</p>
          <div role="progressbar" aria-label="Progress" aria-valuenow={Math.round(item.fraction * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1 w-32 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700"><div className="h-full rounded-full bg-foreground transition-[width] duration-1000" style={{ width: `${Math.max(4, item.fraction * 100)}%` }} /></div></div>}
        {item.status === "failed" && <div className="absolute inset-0 flex items-center justify-center p-4">{item.error && <ErrorNote error={item.error} className="max-w-sm" />}</div>}
      </div>
      <div className="mt-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="line-clamp-2 text-sm leading-6" title={item.prompt}>{item.prompt}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{item.modelName}</p>
          {item.status === "ready" && <ReceiptLine className="mt-1" receipt={{ requestId: item.requestId, ms: item.ms ?? 0, usd: item.usd }} />}</div>
        <div className="flex shrink-0 text-muted-foreground">
          <IconButton label="Use this prompt again" onClick={onAgain}><RotateCcw className="h-4 w-4" strokeWidth={1.75} /></IconButton>
          {item.url && <a href={item.url} download={`${item.prompt.slice(0, 40).replace(/[^\w]+/g, "-").toLowerCase()}.${(item.mime ?? "").split("/")[1]?.replace("jpeg", "jpg") ?? "bin"}`} aria-label="Download" title="Download" className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent hover:text-foreground"><Download className="h-4 w-4" strokeWidth={1.75} /></a>}
          <IconButton label={item.status === "working" ? "Stop waiting" : "Remove"} onClick={onRemove}>{item.status === "working" ? <X className="h-4 w-4" strokeWidth={1.75} /> : <Trash2 className="h-4 w-4" strokeWidth={1.75} />}</IconButton>
        </div>
      </div>
    </li>
  );
}
const IconButton = ({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent hover:text-foreground">{children}</button>
);
