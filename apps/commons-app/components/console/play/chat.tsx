"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowUp, ImagePlus, Play, Plus, RotateCcw, Square, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Segmented } from "@/components/developers/kit";
import type { CatalogModel } from "@/lib/catalog";
import type { DocsTopic } from "@/lib/docs";
import { cn } from "@/lib/utils";
import { useParam } from "../context";
import { chatSamples, type ChatBody } from "../models/samples";
import { tokens } from "../models/kinds";
import { Field } from "../ui";
import { PlayError, events, fitImage, readFile, useKept, usePlayCall, type Receipt } from "./call";
import { Answer, ErrorNote, ModelPicker, PlayFrame, ReceiptLine, Starters, startModel, textCost, useFollow } from "./parts";
import type { PlayProps } from "./playground";
import { Pick } from "../pick";

type ToolCall = { id: string; name: string; args: string };
type Turn =
  | { id: string; role: "user"; text: string; images: string[] }
  | { id: string; role: "assistant"; text: string; calls: ToolCall[]; results: Record<string, string>; live: boolean; receipt?: Receipt; error?: PlayError };
type Pane = { id: string; model: string; turns: Turn[] };
type Options = { system: string; effort: string; temperature: string; most: string; format: "text" | "json_object" | "json_schema"; schema: string; tools: string };

const kinds = ["text" as const];
const uid = () => crypto.randomUUID().slice(0, 8);
const plain: Options = { system: "", effort: "", temperature: "", most: "", format: "text", schema: "", tools: "" };
const weather = JSON.stringify([{ type: "function", function: { name: "get_weather", description: "Current weather in a city", parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } } }], null, 2);
const invoice = JSON.stringify({ type: "object", properties: { vendor: { type: "string" }, total: { type: "number" }, currency: { type: "string" }, due: { type: "string" } }, required: ["vendor", "total", "currency", "due"], additionalProperties: false }, null, 2);
const examples: { label: string; text: string; options?: Partial<Options> }[] = [
  { label: "Explain a hard idea simply", text: "Explain how a hash map works to someone who has never programmed. Use one everyday comparison." },
  { label: "Call a tool to check the weather", text: "Should I take an umbrella in Nairobi today?", options: { tools: weather } },
  { label: "Turn an email into JSON that fits a schema", text: "Hi, please find our invoice for the September hosting. The total is 1,240.50 euros, payable by 31 October. Thanks, Northwind Cloud", options: { format: "json_schema", schema: invoice, system: "Extract the invoice details." } },
];

function parse(text: string): { value?: any; problem?: string } {
  if (!text.trim()) return {};
  try { return { value: JSON.parse(text) }; } catch { return { problem: "This is not valid JSON yet." }; }
}

export function ChatPlay({ project, catalog }: PlayProps) {
  const call = usePlayCall(project.id);
  const [asked] = useParam("model");
  const [panes, setPanes] = useKept<Pane[]>(`chat:${project.id}`, () => [{ id: uid(), model: startModel(catalog, kinds, asked)?.id ?? "", turns: [] }]);
  const [options, setOptions] = useKept<Options>(`chat-options:${project.id}`, plain);
  const [draft, setDraft] = useKept(`chat-draft:${project.id}`, "");
  const [images, setImages] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(new Map<string, AbortController>());
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const modelOf = (id: string) => catalog.models.find((model) => model.id === id);
  const chosen = panes.map((pane) => modelOf(pane.model)).filter(Boolean) as CatalogModel[];
  const live = panes.some((pane) => pane.turns.some((turn) => turn.role === "assistant" && turn.live));
  const sees = chosen.every((model) => model.inputs.includes("image"));
  const thinks = chosen.some((model) => model.features.includes("reasoning"));
  const tools = useMemo(() => parse(options.tools), [options.tools]);
  const schema = useMemo(() => parse(options.schema), [options.schema]);
  const set = (next: Partial<Options>) => setOptions((now) => ({ ...now, ...next }));

  // A model named in the address wins over the one kept from an earlier visit.
  const wanted = useRef(asked);
  if (wanted.current && modelOf(wanted.current)?.kind === "text" && panes[0]?.model !== wanted.current) {
    const model = wanted.current;
    wanted.current = "";
    setPanes((now) => now.map((pane, i) => (i ? pane : { ...pane, model })));
  }

  function bodyFor(model: CatalogModel | undefined, turns: Turn[]): ChatBody {
    const messages: unknown[] = options.system.trim() ? [{ role: "system", content: options.system.trim() }] : [];
    for (const turn of turns) {
      if (turn.role === "user")
        messages.push({ role: "user", content: turn.images.length ? [{ type: "text", text: turn.text }, ...turn.images.map((url) => ({ type: "image_url", image_url: { url } }))] : turn.text });
      else if (!turn.error && (turn.text || turn.calls.length)) {
        messages.push({ role: "assistant", content: turn.text, ...(turn.calls.length ? { tool_calls: turn.calls.map((made) => ({ id: made.id, type: "function", function: { name: made.name, arguments: made.args } })) } : {}) });
        for (const made of turn.calls) messages.push({ role: "tool", tool_call_id: made.id, content: turn.results[made.id] ?? "" });
      }
    }
    const reasons = model?.features.includes("reasoning");
    return {
      model: model?.id ?? "", messages,
      ...(reasons && options.effort ? { reasoning_effort: options.effort } : {}),
      ...(!reasons && options.temperature ? { temperature: Number(options.temperature) } : {}),
      ...(options.most ? { max_completion_tokens: Number(options.most) } : {}),
      ...(options.format === "json_object" ? { response_format: { type: "json_object" } } : {}),
      ...(options.format === "json_schema" && schema.value ? { response_format: { type: "json_schema", json_schema: { name: "answer", schema: schema.value } } } : {}),
      ...(Array.isArray(tools.value) && tools.value.length ? { tools: tools.value } : {}),
      stream: true,
    };
  }

  const patch = (paneId: string, turnId: string, change: (turn: Extract<Turn, { role: "assistant" }>) => Extract<Turn, { role: "assistant" }>) =>
    setPanes((now) => now.map((pane) => pane.id !== paneId ? pane : { ...pane, turns: pane.turns.map((turn) => (turn.id === turnId && turn.role === "assistant" ? change(turn) : turn)) }));

  async function answer(pane: Pane, turns: Turn[]) {
    const model = modelOf(pane.model);
    const id = uid();
    const abort = new AbortController();
    running.current.get(pane.id)?.abort();
    running.current.set(pane.id, abort);
    setPanes((now) => now.map((item) => (item.id === pane.id ? { ...item, turns: [...turns, { id, role: "assistant", text: "", calls: [], results: {}, live: true }] } : item)));
    const started = performance.now();
    let firstMs: number | undefined;
    let requestId: string | null = null;
    try {
      const response = await call("chat/completions", { method: "POST", signal: abort.signal, body: JSON.stringify({ ...bodyFor(model, turns), stream_options: { include_usage: true } }) });
      requestId = response.headers.get("x-request-id");
      let usage: { input: number; output: number; cached: number } | undefined;
      for await (const event of events(response)) {
        if (event.error) throw new PlayError(event.error.message ?? "The answer stopped early.", 0, event.error.code ?? null, requestId);
        if (event.usage) usage = { input: event.usage.prompt_tokens, output: event.usage.completion_tokens, cached: event.usage.prompt_tokens_details?.cached_tokens ?? 0 };
        const delta = event.choices?.[0]?.delta;
        if (!delta) continue;
        if (delta.content || delta.tool_calls) firstMs ??= performance.now() - started;
        if (delta.content) patch(pane.id, id, (turn) => ({ ...turn, text: turn.text + delta.content }));
        for (const part of delta.tool_calls ?? [])
          patch(pane.id, id, (turn) => {
            const calls = [...turn.calls];
            const at = part.index ?? calls.length;
            const now = calls[at] ?? { id: "", name: "", args: "" };
            calls[at] = { id: part.id ?? now.id, name: now.name + (part.function?.name ?? ""), args: now.args + (part.function?.arguments ?? "") };
            return { ...turn, calls };
          });
      }
      const receipt: Receipt = { requestId, ms: performance.now() - started, firstMs, model: model?.id, inputTokens: usage?.input, outputTokens: usage?.output, usd: textCost(model, usage) };
      patch(pane.id, id, (turn) => ({ ...turn, live: false, receipt }));
    } catch (cause) {
      const stopped = abort.signal.aborted;
      patch(pane.id, id, (turn) => ({ ...turn, live: false, ...(stopped ? { receipt: { requestId, ms: performance.now() - started } } : { error: cause instanceof PlayError ? cause : new PlayError("The connection was lost. Try again.", 0, null, requestId) }) }));
    } finally {
      if (running.current.get(pane.id) === abort) running.current.delete(pane.id);
    }
  }

  function send(text = draft, pictures = images) {
    if (!text.trim() || live) return;
    if (tools.problem || (options.format === "json_schema" && (schema.problem || !schema.value))) return setProblem("Fix the JSON in the settings first.");
    setProblem(null);
    setDraft("");
    setImages([]);
    const turn: Turn = { id: uid(), role: "user", text: text.trim(), images: pictures };
    for (const pane of panes) void answer(pane, [...pane.turns, turn]);
  }
  const stop = () => running.current.forEach((abort) => abort.abort());
  const clear = () => { stop(); setPanes((now) => now.map((pane) => ({ ...pane, turns: [] }))); setProblem(null); };
  const empty = panes.every((pane) => !pane.turns.length);

  async function attach(files: FileList | null) {
    setProblem(null);
    try {
      const next: string[] = [];
      for (const file of Array.from(files ?? []).slice(0, 4 - images.length)) next.push(await readFile(await fitImage(file, 1_500_000)));
      setImages((now) => [...now, ...next].slice(0, 4));
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "That image could not be read.");
    }
  }

  // Pictures are far too long to print, so the sample shows an address instead.
  const sample = useMemo(() => {
    const turns = panes[0]?.turns ?? [];
    const next: Turn[] = draft.trim() || !turns.length ? [...turns, { id: "draft", role: "user", text: draft.trim() || examples[0].text, images }] : turns.filter((turn, i) => !(i === turns.length - 1 && turn.role === "assistant" && !turn.calls.length));
    return chatSamples(bodyFor(modelOf(panes[0]?.model ?? ""), next.map((turn) => (turn.role === "user" ? { ...turn, images: turn.images.map(() => "https://example.com/photo.jpg") } : turn))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panes, draft, images.length, options, tools, schema]);

  return (
    <PlayFrame kind="chat" code={sample}
      actions={<>
        {!empty && <Button variant="ghost" className="h-9 rounded-lg px-2.5 text-muted-foreground" onClick={clear}><RotateCcw strokeWidth={1.75} />Clear</Button>}
        {panes.length < 3 && <Button variant="outline" className="h-9 rounded-lg bg-white" onClick={() => {
          const used = panes.map((pane) => pane.model);
          const next = catalog.models.find((model) => model.kind === "text" && model.access === "ready" && model.recommended && !used.includes(model.id)) ?? modelOf(used[0]);
          setPanes((now) => [...now, { id: uid(), model: next?.id ?? used[0], turns: upToQuestion(now[0].turns) }]);
        }}><Plus strokeWidth={1.75} />Compare</Button>}
      </>}
      settings={<>
        <Field label="Instructions" htmlFor="chat-system" docs="chatSettings" hint="Sent first, as the system message. Say who the model is and how it should answer."><Textarea id="chat-system" rows={4} className="rounded-lg bg-white text-sm" value={options.system} placeholder="You are a helpful assistant." onChange={(event) => set({ system: event.target.value })} /></Field>
        {thinks && <Field label="Thinking" htmlFor="chat-effort" docs="chatSettings" hint="How long a reasoning model may think before it answers. More takes longer and costs more."><Pick id="chat-effort" label="Thinking" value={options.effort} onChange={(effort) => set({ effort })} className="w-full" options={[{ id: "", label: "Model's default" }, { id: "none", label: "None" }, { id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }]} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Longest answer" htmlFor="chat-most" docs="chatSettings" hint="In tokens. A token is about four characters."><Input id="chat-most" inputMode="numeric" className="h-9 rounded-lg bg-white" value={options.most} placeholder="No limit" onChange={(event) => set({ most: event.target.value.replace(/\D/g, "").slice(0, 5) })} /></Field>
          <Field label="Temperature" htmlFor="chat-heat" docs="chatSettings" hint="From 0, steady, to 2, varied. Reasoning models choose this themselves."><Input id="chat-heat" inputMode="decimal" className="h-9 rounded-lg bg-white" value={options.temperature} placeholder="Default" disabled={chosen.every((model) => model.features.includes("reasoning"))} onChange={(event) => { if (/^[0-2]?(\.\d{0,2})?$/.test(event.target.value)) set({ temperature: event.target.value }); }} /></Field>
        </div>
        <Field label="Answer format"><Segmented label="Answer format" value={options.format} onChange={(format) => set({ format, ...(format === "json_schema" && !options.schema ? { schema: invoice } : {}) })} options={[{ id: "text", label: "Text" }, { id: "json_object", label: "JSON" }, { id: "json_schema", label: "Schema" }]} className="flex w-full [&>button]:flex-1" /></Field>
        {options.format === "json_schema" && <JsonField id="chat-schema" label="Schema" value={options.schema} problem={schema.problem} onChange={(value) => set({ schema: value })} />}
        <JsonField id="chat-tools" label="Tools" docs="chatFunctions" hint="Functions the model may ask your code to run. It answers with the arguments, and you send back the result." value={options.tools} problem={tools.problem ?? (tools.value && !Array.isArray(tools.value) ? "Tools are a list." : undefined)} onChange={(value) => set({ tools: value })}
          action={!options.tools && <button type="button" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => set({ tools: weather })}>Add an example</button>} />
      </>}>
      <div className={cn("flex min-h-0 flex-1", panes.length > 1 && "overflow-x-auto overscroll-x-contain")}>
        {panes.map((pane) => (
          <Column key={pane.id} pane={pane} model={modelOf(pane.model)} many={panes.length > 1}
            picker={<ModelPicker catalog={catalog} kinds={kinds} value={pane.model} className="max-w-64" onChange={(model) => setPanes((now) => now.map((item) => (item.id === pane.id ? { ...item, model: model.id } : item)))} />}
            onRemove={() => { running.current.get(pane.id)?.abort(); setPanes((now) => now.filter((item) => item.id !== pane.id)); }}
            onResults={(turnId, results) => {
              const turns = pane.turns.map((turn) => (turn.id === turnId && turn.role === "assistant" ? { ...turn, results } : turn));
              void answer(pane, turns);
            }}
            nameOf={(id) => modelOf(id)?.name ?? id} onAnswer={() => void answer(pane, pane.turns)}
            blank={panes.length === 1 ? <Starters title="Chat with a model" text="Pick a model above and send a message. Add a second model to compare their answers." items={examples.map((item) => item.label)}
              onPick={(label) => { const item = examples.find((entry) => entry.label === label)!; setOptions({ ...plain, ...item.options }); setDraft(item.text); box.current?.focus(); }} /> : null} />
        ))}
      </div>
      <div className="shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 sm:px-8">
        <div className="mx-auto max-w-3xl">
          {problem && <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-300">{problem}</p>}
          <form className="rounded-2xl border border-border bg-white p-2 shadow-composer focus-within:border-foreground/25" onSubmit={(event) => { event.preventDefault(); send(); }}>
            {images.length > 0 && <div className="flex flex-wrap gap-2 px-2 pb-1 pt-1.5">{images.map((url, i) => (
              <span key={i} className="relative"><img src={url} alt={`Attached ${i + 1}`} className="h-14 w-14 rounded-lg border border-border object-cover" />
                <button type="button" aria-label={`Remove image ${i + 1}`} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-white shadow-card" onClick={() => setImages(images.filter((_, at) => at !== i))}><X className="h-3 w-3" strokeWidth={2} /></button></span>
            ))}</div>}
            <textarea ref={box} rows={1} aria-label="Message" value={draft} placeholder={panes.length > 1 ? `Ask ${panes.length} models at once` : "Ask something"} onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }}
              className="block max-h-48 min-h-10 w-full resize-none bg-transparent px-2.5 py-2 text-base leading-6 outline-none [field-sizing:content] placeholder:text-muted-foreground sm:text-sm sm:leading-6" />
            <div className="flex items-center justify-between">
              <button type="button" aria-label={sees ? "Attach images" : "This model reads text only"} title={sees ? "Attach images" : "This model reads text only"} disabled={!sees || images.length >= 4} onClick={() => picker.current?.click()} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"><ImagePlus className="h-4 w-4" strokeWidth={1.75} /></button>
              <input ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={(event) => { void attach(event.target.files); event.target.value = ""; }} />
              {live ? <button type="button" aria-label="Stop" onClick={stop} className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Square className="h-3 w-3 fill-current" /></button>
                : <button type="submit" aria-label="Send" disabled={!draft.trim()} className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-30"><ArrowUp className="h-4 w-4" strokeWidth={2} /></button>}
            </div>
          </form>
        </div>
      </div>
    </PlayFrame>
  );
}

/** What a second model starts from: the same conversation, waiting for its own answer. */
function upToQuestion(turns: Turn[]) {
  const last = turns.map((turn) => turn.role).lastIndexOf("user");
  return turns.slice(0, last + 1);
}

function JsonField({ id, label, hint, docs, value, problem, onChange, action }: { id: string; label: string; hint?: string; docs?: DocsTopic; value: string; problem?: string; onChange: (value: string) => void; action?: React.ReactNode }) {
  return (
    <div><div className="flex items-end justify-between"><Field label={label} hint={hint} docs={docs} htmlFor={id}>{null}</Field>{action && <span className="mb-1.5">{action}</span>}</div>
      <Textarea id={id} rows={value ? 8 : 2} spellCheck={false} aria-invalid={Boolean(problem)} className="rounded-lg bg-white font-mono text-xs leading-5" value={value} placeholder="JSON" onChange={(event) => onChange(event.target.value)} />
      {problem && <p className="mt-1.5 text-xs text-red-700 dark:text-red-300">{problem}</p>}</div>
  );
}

function Column({ pane, model, many, picker, onRemove, onResults, onAnswer, nameOf, blank }: {
  pane: Pane; model?: CatalogModel; many: boolean; picker: React.ReactNode; blank: React.ReactNode; onRemove: () => void; onAnswer: () => void; nameOf: (id: string) => string; onResults: (turnId: string, results: Record<string, string>) => void;
}) {
  const follow = useFollow(pane.turns);
  return (
    <section aria-label={model?.name} className={cn("flex min-h-0 min-w-0 flex-1 flex-col border-l border-border first:border-0", many && "min-w-[20rem]")}>
      <div className="flex shrink-0 items-center gap-2 px-4 pt-3 sm:px-8">{picker}
        <span className="hidden text-xs text-muted-foreground xl:block">{model?.contextWindow && `${tokens(model.contextWindow)} context`}</span>
        {many && <button type="button" aria-label={`Remove ${model?.name ?? "model"}`} className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent" onClick={onRemove}><X className="h-4 w-4" strokeWidth={1.75} /></button>}
      </div>
      <div {...follow} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8" aria-live="polite">
        <div className="mx-auto max-w-3xl space-y-6">
          {!pane.turns.length && blank}
          {pane.turns.map((turn, i) => turn.role === "user" ? (
            <div key={turn.id} className="ml-auto w-fit max-w-[85%]">
              {turn.images.length > 0 && <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">{turn.images.map((url, at) => <img key={at} src={url} alt="" className="max-h-40 rounded-xl border border-border" />)}</div>}
              <p className="whitespace-pre-wrap break-words rounded-2xl bg-indigo-100 px-4 py-2.5 text-sm leading-6 text-stone-900 dark:bg-indigo-950/60 dark:text-stone-100">{turn.text}</p>
            </div>
          ) : (
            <div key={turn.id} className="space-y-3">
              {turn.live && !turn.text && !turn.calls.length && <p className="text-shimmer w-fit text-sm">Thinking</p>}
              {turn.text && <Answer>{turn.text}</Answer>}
              {turn.calls.length > 0 && <Tools turn={turn} open={!turn.live && i === pane.turns.length - 1} onSend={(results) => onResults(turn.id, results)} />}
              {turn.error && <ErrorNote error={turn.error} />}
              {turn.receipt && <ReceiptLine receipt={turn.receipt} from={turn.receipt.model && turn.receipt.model !== pane.model ? nameOf(turn.receipt.model) : undefined} />}
            </div>
          ))}
          {pane.turns.at(-1)?.role === "user" && <Button variant="outline" className="h-9 rounded-lg bg-white" onClick={onAnswer}><Play strokeWidth={1.75} />Answer with {model?.name ?? "this model"}</Button>}
        </div>
      </div>
    </section>
  );
}

/** The model asked for something. Here the person plays the part of the code. */
function Tools({ turn, open, onSend }: { turn: Extract<Turn, { role: "assistant" }>; open: boolean; onSend: (results: Record<string, string>) => void }) {
  const [results, setResults] = useState<Record<string, string>>(turn.results);
  const wait = open && !Object.keys(turn.results).length;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-white p-4 shadow-card">
      {turn.calls.map((made) => (
        <div key={made.id || made.name}>
          <p className="flex items-center gap-2 text-sm"><Wrench className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} /><span className="font-mono text-xs">{made.name}</span></p>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-muted px-3 py-2 font-mono text-xs leading-5">{pretty(made.args)}</pre>
          {wait ? <Input aria-label={`Result of ${made.name}`} className="mt-2 h-9 rounded-lg font-mono text-xs" value={results[made.id] ?? ""} placeholder={'What your code returns, such as {"rain": 80}'} onChange={(event) => setResults({ ...results, [made.id]: event.target.value })}
              onKeyDown={(event) => { if (event.key === "Enter" && turn.calls.every((item) => results[item.id]?.trim())) onSend(results); }} />
            : turn.results[made.id] && <p className="mt-2 break-words font-mono text-xs text-muted-foreground">{turn.results[made.id]}</p>}
        </div>
      ))}
      {wait && <Button size="sm" className="h-8 rounded-lg" disabled={!turn.calls.every((made) => results[made.id]?.trim())} onClick={() => onSend(results)}>Send {turn.calls.length > 1 ? "results" : "result"}</Button>}
    </div>
  );
}
function pretty(args: string) {
  try { return JSON.stringify(JSON.parse(args), null, 2); } catch { return args; }
}
