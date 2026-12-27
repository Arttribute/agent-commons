"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Download, Mic, Music2, Pause, Play, RotateCcw, Square, Trash2, Upload, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented, money } from "@/components/developers/kit";
import type { ModelKind } from "@/lib/catalog";
import { useParam } from "../context";
import { mediaSamples, speechSamples, transcriptionSamples } from "../models/samples";
import { Pick } from "../pick";
import { CopyButton, Field, bytes } from "../ui";
import { PlayError, useKept, usePlayCall, useRun } from "./call";
import { SettingField, estimate, makeMedia, type Made } from "./media";
import { ErrorNote, ModelPicker, PlayFrame, ReceiptLine, SideNote, Starters, startModel } from "./parts";
import type { PlayProps } from "./playground";

type Mode = "speak" | "transcribe" | "music";
const title = (text: string) => text[0].toUpperCase() + text.slice(1);
const clock = (seconds: number) => (Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : "0:00");

export function VoicePlay(props: PlayProps) {
  const [mode, setMode] = useParam("mode", "speak");
  const at: Mode = mode === "transcribe" || mode === "music" ? mode : "speak";
  const choose = <Segmented label="What to try" value={at} onChange={(next) => setMode(next === "speak" ? null : next)} options={[{ id: "speak", label: "Speak" }, { id: "transcribe", label: "Transcribe" }, { id: "music", label: "Music" }]} />;
  if (at === "transcribe") return <Transcribe {...props} choose={choose} />;
  return <Make key={at} {...props} mode={at} choose={choose} />;
}

type Choose = { choose: React.ReactNode };
const ideas = {
  speak: ["Welcome back. You have three new messages, and one of them looks urgent.", "Once upon a time, a small robot found a garden on the roof of the world.", "Your order has shipped. It should reach you on Thursday before noon."],
  music: ["Warm acoustic guitar with light percussion, unhurried", "Upbeat electronic loop for a product video, 110 bpm", "Calm piano with soft strings, late evening mood"],
};

/** Text to speech and music: both take words and give back a clip. */
function Make({ project, catalog, mode, choose }: PlayProps & Choose & { mode: "speak" | "music" }) {
  const call = usePlayCall(project.id);
  const kinds = useMemo<ModelKind[]>(() => [mode === "speak" ? "speech" : "music"], [mode]);
  const [asked] = useParam("model");
  const [clips, setClips] = useKept<Made[]>(`${mode}:${project.id}`, []);
  const [chosen, setChosen] = useKept<string>(`${mode}-model:${project.id}`, "");
  const [text, setText] = useKept(`${mode}-text:${project.id}`, "");
  const [settings, setSettings] = useKept<Record<string, unknown>>(`${mode}-settings:${project.id}`, {});
  const jobs = useRef(new Map<string, AbortController>());
  const box = useRef<HTMLTextAreaElement>(null);
  const ready = (id: string) => catalog.models.find((item) => item.id === id && kinds.includes(item.kind) && item.access === "ready");
  const model = ready(chosen) ?? ready(asked) ?? startModel(catalog, kinds);
  const voices = model?.voices;
  const voice = voices?.includes(String(settings.voice)) ? String(settings.voice) : voices?.find((name) => name.endsWith("-marin")) ?? voices?.[0];
  const fast = Boolean(voice?.startsWith("fast-"));
  const longest = voices ? 600 : 4000;
  const words = text.trim() || ideas[mode][0];
  const extra = Object.fromEntries((model?.settings ?? []).map((field) => [field.key, field.options?.some((option) => option.value === String(settings[field.key])) || (!field.options && settings[field.key]) ? settings[field.key] : field.default]).filter(([, value]) => value !== undefined && value !== ""));
  const speech = { voice: voice ?? "", text: words, ...(fast && settings.style ? { style: String(settings.style) } : {}) };
  const job = { model: model?.id ?? "", prompt: words, ...(Object.keys(extra).length ? { settings: extra } : {}), maxCostUsd: 1 };
  const working = clips.some((clip) => clip.status === "working");
  const cost = voices ? (model?.prices[0]?.unit === "1,000 characters" ? (Array.from(words).length / 1000) * model.prices[0].usd : undefined) : estimate(model, extra);

  async function run() {
    if (!model || !text.trim() || working) return;
    const id = crypto.randomUUID();
    const abort = new AbortController();
    jobs.current.set(id, abort);
    const patch = (change: Partial<Made>) => setClips((now) => now.map((item) => (item.id === id ? { ...item, ...change } : item)));
    const name = voices ? `${model.name}, ${title(voice!.split("-").slice(1).join(" ") || voice!)}` : extra.voice ? `${model.name}, ${title(String(extra.voice))}` : model.name;
    setClips((now) => [{ id, model: model.id, modelName: name, prompt: text.trim(), ratio: "", status: "working", fraction: 0, started: Date.now(), requestId: null }, ...now]);
    try {
      if (!voices) return await makeMedia(call, { id, ...job, prompt: text.trim() }, abort.signal, patch);
      const started = performance.now();
      const response = await call("runtime/speech", { method: "POST", signal: abort.signal, body: JSON.stringify({ ...speech, text: text.trim() }) });
      const file = await response.blob();
      patch({ status: "ready", url: URL.createObjectURL(file), mime: file.type, ms: performance.now() - started, requestId: response.headers.get("x-request-id"), usd: cost });
    } catch (cause) {
      if (abort.signal.aborted) setClips((now) => now.filter((item) => item.id !== id));
      else patch({ status: "failed", error: cause instanceof PlayError ? cause : new PlayError("The connection was lost. Try again.", 0, null, null) });
    } finally {
      jobs.current.delete(id);
    }
  }

  return (
    <PlayFrame kind="speech" code={voices ? speechSamples(speech) : mediaSamples(job)}
      settings={<>
        <Field label="Model"><ModelPicker catalog={catalog} kinds={kinds} value={model?.id ?? ""} className="w-full" onChange={(next) => setChosen(next.id)} />{model && <p className="mt-2 text-xs leading-5 text-muted-foreground">{model.description}</p>}</Field>
        {voices && <Field label="Voice" htmlFor="voice"><Pick id="voice" label="Voice" className="w-full" value={voice ?? ""} onChange={(next) => setSettings((now) => ({ ...now, voice: next }))} options={voices.map((id) => ({ id, label: title(id.split("-").slice(1).join(" ") || id) }))} /></Field>}
        {fast && <Field label="Delivery" htmlFor="style" docs="speech" hint="How to say it, such as calm, whispered or excited."><Input id="style" className="h-9 rounded-lg bg-white" maxLength={400} value={String(settings.style ?? "")} placeholder="Calm and friendly" onChange={(event) => setSettings((now) => ({ ...now, style: event.target.value }))} /></Field>}
        {!voices && (model?.settings ?? []).map((field) => <SettingField key={field.key} field={field} value={extra[field.key]} onChange={(value) => setSettings((now) => ({ ...now, [field.key]: value }))} />)}
        {!voices && <SideNote>Clips from this model are saved to this project&rsquo;s private storage.</SideNote>}
      </>}>
      <div className="shrink-0 px-4 pt-4 sm:px-8">{choose}</div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8">
        {clips.length ? <ul className="mx-auto max-w-3xl divide-y divide-border">{clips.map((clip) => (
          <li key={clip.id} className="py-4 first:pt-0">
            <div className="flex items-start gap-3">
              <p className="min-w-0 flex-1 text-sm leading-6">{clip.prompt}</p>
              <div className="flex shrink-0 text-muted-foreground">
                <Icon label="Use these words again" onClick={() => { setText(clip.prompt); box.current?.focus(); }}><RotateCcw className="h-4 w-4" strokeWidth={1.75} /></Icon>
                {clip.url && <a href={clip.url} download={`${mode === "speak" ? "speech" : "music"}.${/wav/.test(clip.mime ?? "") ? "wav" : "mp3"}`} aria-label="Download" title="Download" className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent hover:text-foreground"><Download className="h-4 w-4" strokeWidth={1.75} /></a>}
                <Icon label="Remove" onClick={() => {
                  jobs.current.get(clip.id)?.abort();
                  if (clip.outputId) void call(`storage/objects/${clip.outputId}`, { method: "DELETE" }).catch(() => undefined);
                  if (clip.url) URL.revokeObjectURL(clip.url);
                  setClips((now) => now.filter((item) => item.id !== clip.id));
                }}><Trash2 className="h-4 w-4" strokeWidth={1.75} /></Icon>
              </div>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">{clip.modelName}</p>
            {clip.status === "ready" && clip.url && <Player url={clip.url} autoPlay={Date.now() - clip.started < 90_000 && clip === clips[0]} />}
            {clip.status === "working" && <p className="text-shimmer w-fit text-sm">{mode === "speak" ? "Recording" : "Composing"}</p>}
            {clip.error && <ErrorNote error={clip.error} />}
            {clip.status === "ready" && <ReceiptLine className="mt-2.5" receipt={{ requestId: clip.requestId, ms: clip.ms ?? 0, usd: clip.usd }} />}
          </li>
        ))}</ul> : <Starters title={mode === "speak" ? "Read text aloud" : "Compose a clip"} text={mode === "speak" ? "Pick a voice, type a line and hear it in a second or two." : "Describe the mood, the instruments and the pace."} items={ideas[mode]} onPick={(idea) => { setText(idea); box.current?.focus(); }} />}
      </div>
      <div className="shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 sm:px-8">
        <form className="mx-auto max-w-3xl rounded-2xl border border-border bg-white p-2 shadow-composer focus-within:border-foreground/25" onSubmit={(event) => { event.preventDefault(); void run(); }}>
          <textarea ref={box} rows={2} maxLength={longest} aria-label={mode === "speak" ? "Text to read" : "Describe the music"} value={text} placeholder={mode === "speak" ? "What should the voice say?" : "Describe the music"} onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void run(); } }}
            className="block max-h-48 min-h-14 w-full resize-none bg-transparent px-2.5 py-2 text-base leading-6 outline-none [field-sizing:content] placeholder:text-muted-foreground sm:text-sm sm:leading-6" />
          <div className="flex items-center justify-end gap-3 pl-2.5">
            <span className="mr-auto text-xs tabular-nums text-muted-foreground">{text.length > longest * 0.8 && `${text.length} of ${longest}`}</span>
            <span className="text-xs tabular-nums text-muted-foreground">{cost !== undefined && cost > 0 && `About ${money(cost)}`}</span>
            <Button type="submit" size="sm" className="h-8 rounded-lg" disabled={!text.trim() || working}>{mode === "speak" ? <Volume2 strokeWidth={1.75} /> : <Music2 strokeWidth={1.75} />}{mode === "speak" ? "Speak" : "Compose"}</Button>
          </div>
        </form>
      </div>
    </PlayFrame>
  );
}

type Heard = { id: string; name: string; url: string; size: number; text?: string; ms?: number; usd?: number; requestId: string | null; model: string };

function Transcribe({ project, catalog, choose }: PlayProps & Choose) {
  const call = usePlayCall(project.id);
  const kinds = useMemo<ModelKind[]>(() => ["transcription"], []);
  const [asked] = useParam("model");
  const [chosen, setChosen] = useKept<string>(`hear-model:${project.id}`, "");
  const [heard, setHeard] = useKept<Heard[]>(`hear:${project.id}`, []);
  const model = catalog.models.find((item) => item.id === chosen) ?? startModel(catalog, kinds, asked);
  const { busy, error, run, stop, setError } = useRun();
  const recorder = useRef<MediaRecorder | null>(null);
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => setNow(Date.now() - since), 250);
    return () => clearInterval(timer);
  }, [since]);
  // Leaving the page must let go of the microphone.
  useEffect(() => () => { recorder.current?.stream.getTracks().forEach((track) => track.stop()); }, []);

  async function send(file: Blob, name: string) {
    if (file.size > 4_000_000) return setError(new PlayError("The playground takes recordings up to 4 MB. The API takes 25 MB.", 413, null, null));
    await run(async (signal) => {
      const url = URL.createObjectURL(file);
      const durationMs = await length(url);
      const form = new FormData();
      form.set("file", file, name);
      form.set("model", model?.id ?? "");
      if (durationMs) form.set("durationMs", String(Math.round(durationMs)));
      const started = performance.now();
      const response = await call("audio/transcriptions", { method: "POST", body: form, signal });
      const { data } = (await response.json()) as { data: { text: string } };
      setHeard((list) => [{ id: crypto.randomUUID(), name, url, size: file.size, text: data.text, ms: performance.now() - started, usd: durationMs && model ? (durationMs / 60_000) * model.prices[0].usd : undefined, requestId: response.headers.get("x-request-id"), model: model?.name ?? "" }, ...list]);
    });
  }
  async function record() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const made = new MediaRecorder(stream);
      made.ondataavailable = (event) => chunks.push(event.data);
      made.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setSince(null);
        const file = new Blob(chunks, { type: made.mimeType.split(";")[0] });
        if (file.size) void send(file, `recording.${file.type.includes("mp4") ? "mp4" : "webm"}`);
      };
      recorder.current = made;
      made.start();
      setNow(0);
      setSince(Date.now());
    } catch {
      setError(new PlayError("The browser did not allow the microphone. Allow it for this site, or upload a recording.", 0, null, null));
    }
  }

  return (
    <PlayFrame kind="speech" code={transcriptionSamples({ model: model?.id ?? "" })}
      settings={<Field label="Model"><ModelPicker catalog={catalog} kinds={kinds} value={model?.id ?? ""} className="w-full" onChange={(next) => setChosen(next.id)} />{model && <p className="mt-2 text-xs leading-5 text-muted-foreground">{model.description}</p>}</Field>}>
      <div className="shrink-0 px-4 pt-4 sm:px-8">{choose}</div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8"
        onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void send(file, file.name); }}>
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-border px-6 py-10 text-center">
            {since !== null ? <><p className="flex items-center gap-2 text-lg font-medium tabular-nums"><span className="h-2 w-2 animate-pulse rounded-full bg-red-600" />{clock(now / 1000)}</p><p className="mt-1.5 text-sm text-muted-foreground">Listening. Press stop when you are done.</p></>
              : <><h2 className="text-lg font-medium tracking-tight">Turn a recording into text</h2><p className="mt-1.5 text-sm leading-6 text-muted-foreground">Record a few seconds, or drop an MP3, M4A, WAV or WebM file here.</p></>}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {since !== null ? <Button className="h-9 rounded-lg" onClick={() => recorder.current?.stop()}><Square className="fill-current" strokeWidth={1.75} />Stop</Button>
                : busy ? <Button variant="outline" className="h-9 rounded-lg" onClick={stop}><span className="text-shimmer">Writing it down</span></Button>
                : <><Button className="h-9 rounded-lg" onClick={() => void record()}><Mic strokeWidth={1.75} />Record</Button><Button variant="outline" className="h-9 rounded-lg" onClick={() => picker.current?.click()}><Upload strokeWidth={1.75} />Upload</Button></>}
              <input ref={picker} type="file" hidden accept="audio/*,video/mp4,video/webm" onChange={(event) => { const file = event.target.files?.[0]; if (file) void send(file, file.name); event.target.value = ""; }} />
            </div>
          </div>
          {error && <ErrorNote error={error} />}
          {heard.map((item) => (
            <article key={item.id} className="rounded-xl border border-border bg-white p-4 shadow-card">
              <div className="flex items-center justify-between gap-3"><p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"><AudioLines className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} /><span className="truncate">{item.name}</span><span className="shrink-0">{bytes(item.size)}</span><span className="hidden shrink-0 sm:inline">{item.model}</span></p><CopyButton value={item.text ?? ""} text="Copy" /></div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-7">{item.text}</p>
              <div className="mt-3"><Player url={item.url} /></div>
              <ReceiptLine className="mt-3" receipt={{ requestId: item.requestId, ms: item.ms ?? 0, usd: item.usd }} />
            </article>
          ))}
        </div>
      </div>
    </PlayFrame>
  );
}

/** How long a recording is, which browsers only know once they have read it. */
function length(url: string) {
  return new Promise<number | undefined>((done) => {
    const audio = new Audio();
    const finish = () => done(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : undefined);
    const timer = setTimeout(() => done(undefined), 3_000);
    audio.onloadedmetadata = () => {
      if (audio.duration !== Infinity) { clearTimeout(timer); return finish(); }
      // A fresh recording has no length until it is played to the end.
      audio.ondurationchange = () => { if (audio.duration !== Infinity) { clearTimeout(timer); finish(); } };
      audio.currentTime = 1e7;
    };
    audio.onerror = () => { clearTimeout(timer); done(undefined); };
    audio.src = url;
  });
}

const Icon = ({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent hover:text-foreground">{children}</button>
);

export function Player({ url, autoPlay }: { url: string; autoPlay?: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [long, setLong] = useState(0);
  const known = () => { const value = audio.current?.duration ?? 0; if (Number.isFinite(value)) setLong(value); };
  return (
    <div className="flex h-11 items-center gap-3 rounded-full border border-border bg-white pl-1.5 pr-4">
      <audio ref={audio} src={url} autoPlay={autoPlay} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onLoadedMetadata={known} onDurationChange={known} onTimeUpdate={() => setAt(audio.current?.currentTime ?? 0)} onEnded={() => { setPlaying(false); setAt(0); }} />
      <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">{playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />}</button>
      <input type="range" aria-label="Position" min={0} max={long || 1} step={0.01} value={Math.min(at, long || 1)} onChange={(event) => { if (audio.current) audio.current.currentTime = Number(event.target.value); setAt(Number(event.target.value)); }} className="h-1 min-w-0 flex-1 cursor-pointer accent-stone-900 dark:accent-stone-100" />
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{clock(at)} / {clock(long)}</span>
    </div>
  );
}
