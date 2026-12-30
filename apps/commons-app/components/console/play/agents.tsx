"use client";

import { AgentAvatar } from "@/components/agents/agent-avatar";
import AgentAvatarUploader from "@/components/agents/agent-avatar-uploader";
import { newAgentAvatar } from "@agent-commons/agent-core/avatar";
import { notifyAgentsChanged } from "@/hooks/use-agents";
import { presentRun } from "@/lib/agent-presence";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Bot, Check, ChevronRight, CircleAlert, Plus, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Problem, reason } from "@/components/developers/kit";
import type { ModelKind } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { useConsole, useParam } from "../context";
import { agentSamples } from "../models/samples";
import { Pick } from "../pick";
import { Drawer, Empty, Field, Id, Waiting, duration } from "../ui";
import { PlayError, events, useKept, usePlayCall, type PlayCall, type Receipt } from "./call";
import { Answer, ErrorNote, ModelPicker, PlayFrame, playComposer, ReceiptLine, SideNote, Starters, startModel, useFollow } from "./parts";
import type { PlayProps } from "./playground";

export type Agent = { agentId: string; createdAt?: string; avatar?: string | null; name: string; instructions?: string | null; modelId?: string | null; modelProvider?: string | null; isSystemManaged?: boolean };

/** The project's agents, shared by the playgrounds that need one. */
export function useAgents(call: PlayCall) {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    setError(null);
    call("agents").then((response) => response.json()).then((body: { data: Agent[] }) => { if (current) setAgents(body.data.filter((agent) => !agent.isSystemManaged)); })
      .catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : reason(null, "The agents could not be loaded.")); });
    return () => { current = false; };
  }, [call, round]);
  const put = (agent: Agent) => setAgents((now) => (now?.some((item) => item.agentId === agent.agentId) ? now.map((item) => (item.agentId === agent.agentId ? { ...item, ...agent } : item)) : [agent, ...(now ?? [])]));
  return { agents, error, reload: () => setRound((now) => now + 1), put };
}

type Step = { id: string; name: string; status: "running" | "done" | "failed"; input?: unknown; result?: unknown; ms?: number };
type Turn = { id: string; role: "user" | "agent"; text: string; steps: Step[]; live: boolean; status?: string; receipt?: Receipt; error?: PlayError };
type Talk = { sessionId?: string; turns: Turn[] };

const wordy = (name: string) => { const text = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase(); return text[0].toUpperCase() + text.slice(1); };
const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "").slice(0, 4_000);

export function AgentsPlay({ project, catalog }: PlayProps) {
  const call = usePlayCall(project.id);
  const { workspace } = useConsole();
  const { agents, error: failed, reload, put } = useAgents(call);
  const [asked, setAsked] = useParam("agent");
  const [form, setForm] = useState<"new" | "edit" | null>(null);
  const setCreating = (open: boolean) => setForm(open ? "new" : null);
  const [talks, setTalks] = useKept<Record<string, Talk>>(`agents:${project.id}`, {});
  const [draft, setDraft] = useKept(`agents-draft:${project.id}`, "");
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const agent = agents?.find((item) => item.agentId === asked) ?? agents?.[0];
  const talk = (agent && talks[agent.agentId]) || { turns: [] };
  const live = talk.turns.some((turn) => turn.live);
  const follow = useFollow(talk.turns);
  useEffect(() => () => abort.current?.abort(), []);

  async function send(text = draft) {
    if (!agent || !text.trim() || live) return;
    const id = crypto.randomUUID();
    const key = agent.agentId;
    const mine = (abort.current = new AbortController());
    setDraft("");
    setTalks((now) => ({ ...now, [key]: { ...now[key], turns: [...(now[key]?.turns ?? []), { id: `${id}-ask`, role: "user", text: text.trim(), steps: [], live: false }, { id, role: "agent", text: "", steps: [], live: true, status: "Starting" }] } }));
    const patch = (change: (turn: Turn) => Turn, sessionId?: string) => setTalks((now) => ({ ...now, [key]: { sessionId: sessionId ?? now[key].sessionId, turns: now[key].turns.map((turn) => (turn.id === id ? change(turn) : turn)) } }));
    const started = performance.now();
    let requestId: string | null = null;
    let firstMs: number | undefined;
    let finished = false;
    try {
      const response = await call("agents/run/stream", { method: "POST", signal: mine.signal, body: JSON.stringify({ agentId: key, ...(talk.sessionId ? { sessionId: talk.sessionId } : {}), messages: [{ role: "user", content: text.trim() }] }) });
      requestId = response.headers.get("x-request-id");
      for await (const event of presentRun(key, events(response))) {
        if (event.type === "token" && event.content) { firstMs ??= performance.now() - started; patch((turn) => ({ ...turn, text: turn.text + event.content, status: undefined })); }
        else if (event.type === "status" && event.status === "running") patch((turn) => ({ ...turn, status: event.stage === "session" && turn.text ? undefined : event.message }), event.sessionId);
        else if (event.type === "status") { if (event.sessionId) patch((turn) => turn, event.sessionId); }
        // Words before a tool are the agent thinking aloud, so they join its steps.
        else if (event.type === "toolStart") patch((turn) => ({ ...turn, status: undefined, steps: [...turn.steps, { id: event.toolCallId ?? crypto.randomUUID(), name: event.toolName, status: "running", input: event.input }] }));
        else if (event.type === "tool" || event.type === "toolEnd") patch((turn) => ({ ...turn, steps: turn.steps.map((step) => (step.id === event.toolCallId ? { ...step, status: event.status === "error" ? "failed" : "done", result: event.result ?? event.output, ms: event.duration } : step)) }));
        else if (event.type === "final") {
          finished = true;
          const data = event.payload?.data ?? {};
          const usage = data.usage_metadata ?? data.response_metadata?.estimatedTokenUsage;
          const words = typeof data.content === "string" ? data.content : Array.isArray(data.content) ? data.content.map((part: { text?: string }) => part.text ?? "").join("") : "";
          patch((turn) => ({ ...turn, text: words || turn.text, status: undefined, live: false, receipt: { requestId, ms: performance.now() - started, firstMs, inputTokens: usage?.input_tokens, outputTokens: usage?.output_tokens } }));
        } else if (event.type === "error" && !finished) throw new PlayError(event.message ?? "The run stopped early.", 0, event.code ?? null, requestId);
      }
      patch((turn) => (turn.live ? { ...turn, live: false, receipt: { requestId, ms: performance.now() - started, firstMs } } : turn));
    } catch (cause) {
      const stopped = mine.signal.aborted;
      patch((turn) => (finished ? { ...turn, live: false } : { ...turn, live: false, status: undefined, ...(stopped ? { receipt: { requestId, ms: performance.now() - started } } : { error: cause instanceof PlayError ? cause : new PlayError("The connection was lost. The agent may still be working.", 0, null, requestId) }) }));
    }
  }

  const question = [...talk.turns].reverse().find((turn) => turn.role === "user")?.text ?? (draft.trim() || "What can you help me with?");
  return (
    <PlayFrame kind="agents" code={agentSamples(agent?.agentId ?? "AGENT_ID", question)}
      actions={talk.turns.length > 0 && agent && <Button variant="ghost" className="h-9 rounded-lg px-2.5 text-muted-foreground" onClick={() => { abort.current?.abort(); setTalks((now) => ({ ...now, [agent.agentId]: { turns: [] } })); }}><RotateCcw strokeWidth={1.75} />New session</Button>}
      settings={<>
        <Field label="Agent"><div className="flex gap-2">{agent && <AgentAvatar agentId={agent.agentId} name={agent.name} src={agent.avatar} size={36} />}{agent ? <Pick label="Agent" className="min-w-0 flex-1" value={agent.agentId} onChange={(id) => setAsked(id)} options={(agents ?? []).map((item) => ({ id: item.agentId, label: item.name }))} /> : <span className="flex h-9 flex-1 items-center text-sm text-muted-foreground">No agents yet</span>}
          <Button variant="outline" size="icon" aria-label="New agent" title="New agent" disabled={!agents && !failed} className="h-9 w-9 shrink-0 rounded-lg bg-white" onClick={() => setCreating(true)}><Plus strokeWidth={1.75} /></Button></div></Field>
        {agent && <dl className="space-y-3 text-sm"><div><dt className="text-xs text-muted-foreground">ID</dt><dd className="mt-1"><Id value={agent.agentId} /></dd></div>
          <div><dt className="text-xs text-muted-foreground">Model</dt><dd className="mt-1">{catalog.models.find((model) => model.id === agent.modelId)?.name ?? agent.modelId ?? "Default"}</dd></div>
          {agent.instructions && <div><dt className="text-xs text-muted-foreground">Instructions</dt><dd className="mt-1 line-clamp-6 whitespace-pre-wrap leading-6">{agent.instructions}</dd></div>}</dl>}
        {agent && <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><Button variant="outline" className="h-9 rounded-lg bg-white" onClick={() => setForm("edit")}>Edit agent</Button>
          {/* Studio is for a person's own agents. A team's are edited here. */}
          {workspace?.kind === "personal" && <a href={`/studio/agents/${agent.agentId}`} className="text-sm underline underline-offset-4">Tools, skills and memory</a>}</div>}
        <SideNote>An agent keeps its instructions, tools and memory between calls, so your app only sends the message. Send the same session ID to carry on a conversation.</SideNote>
      </>}>
      <div {...follow} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 sm:px-8" aria-live="polite">
        <div className="mx-auto max-w-3xl space-y-6">
          {failed ? <Problem retry={reload}>{failed}</Problem> : !agents ? <Waiting rows={3} />
            : !agent ? <Empty bare icon={Bot} title="Create your first agent" docs="agents" action={<Button className="h-9 rounded-lg" onClick={() => setCreating(true)}><Plus strokeWidth={1.75} />New agent</Button>}>An agent has instructions, tools and a memory of its own. Your app sends it messages and gets answers back.</Empty>
            : !talk.turns.length && <Starters title={`Run ${agent.name}`} text="Watch it think, use its tools and answer." items={["What can you help me with?", "Find three recent articles about solar power in Kenya and sum them up.", "Write a short plan for launching a newsletter, then turn it into a checklist."]} onPick={(idea) => { setDraft(idea); box.current?.focus(); }} />}
          {talk.turns.map((turn) => turn.role === "user" ? <p key={turn.id} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-indigo-100 px-4 py-2.5 text-sm leading-6 text-stone-900 dark:bg-indigo-950/60 dark:text-stone-100">{turn.text}</p> : (
            <div key={turn.id} className="space-y-3">
              {turn.steps.length > 0 && <ol className="space-y-1">{turn.steps.map((step) => <StepRow key={step.id} step={step} />)}</ol>}
              {turn.text && <Answer>{turn.text}</Answer>}
              {turn.live && turn.status && <p className="text-shimmer w-fit text-sm">{turn.status}</p>}
              {turn.error && <ErrorNote error={turn.error} />}
              {turn.receipt && <ReceiptLine receipt={turn.receipt} />}
            </div>
          ))}
        </div>
      </div>
      {agent && <div className={playComposer}>
        <form className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-border bg-white p-2 shadow-composer focus-within:border-foreground/25" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <textarea ref={box} rows={1} aria-label="Message" value={draft} placeholder={`Message ${agent.name}`} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }}
            className="block max-h-48 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-1 text-base leading-6 outline-none [field-sizing:content] placeholder:text-muted-foreground sm:text-sm sm:leading-6" />
          {live ? <button type="button" aria-label="Stop" onClick={() => abort.current?.abort()} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Square className="h-3 w-3 fill-current" /></button>
            : <button type="submit" aria-label="Send" disabled={!draft.trim()} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-30"><ArrowUp className="h-4 w-4" strokeWidth={2} /></button>}
        </form></div>}
      <AgentForm agents={agents} open={form !== null} agent={form === "edit" ? agent : undefined} onOpenChange={(open) => { if (!open) setForm(null); }} call={call} catalog={catalog} onSaved={(saved) => { put(saved); setAsked(saved.agentId); }} />
    </PlayFrame>
  );
}

function StepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  return (
    <li><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex max-w-full items-center gap-2 rounded-md py-1 text-sm text-muted-foreground hover:text-foreground">
      {step.status === "failed" ? <CircleAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} /> : step.status === "done" ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} /> : <span className="flex h-3.5 w-3.5 items-center justify-center"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /></span>}
      <span className={cn("truncate", step.status === "running" && "text-shimmer")}>{wordy(step.name)}</span>
      {step.status === "failed" && <span className="text-xs">did not work</span>}{step.ms !== undefined && <span className="text-xs tabular-nums">{duration(step.ms)}</span>}
      <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-90")} strokeWidth={1.75} /></button>
      {open && <div className="mb-2 ml-5 mt-1 space-y-2">{[["Sent", step.input], ["Got back", step.result]].map(([label, value]) => value !== undefined && <div key={String(label)}><p className="text-xs text-muted-foreground">{String(label)}</p><pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted px-3 py-2 font-mono text-xs leading-5">{show(value)}</pre></div>)}</div>}
    </li>
  );
}

const starters = [
  { label: "Helper", name: "Helper", text: "You are a helpful assistant. Answer in plain words, and say so when you are not sure." },
  { label: "Researcher", name: "Researcher", text: "You research questions on the web. Check at least two sources, say where each fact came from, and keep the answer short." },
  { label: "Support", name: "Support", text: "You answer customer questions for our product. Be warm and brief. When you cannot solve something, say that a person will follow up." },
];

/** Makes an agent, or changes one. */
export function AgentForm({ open, onOpenChange, agents, agent, call, catalog, onSaved }: { open: boolean; agents: Agent[] | null; onOpenChange: (open: boolean) => void; agent?: Agent; call: PlayCall; catalog: PlayProps["catalog"]; onSaved: (agent: Agent) => void }) {
  const kinds = useMemo<ModelKind[]>(() => ["text"], []);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<string | null>();
  const [instructions, setInstructions] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PlayError | null>(null);
  useEffect(() => {
    if (!open) return;
    setAvatar(agent ? agent.avatar : newAgentAvatar());
    setName(agent?.name ?? ""); setInstructions(agent ? agent.instructions ?? "" : starters[0].text);
    setModel(agent?.modelId ?? startModel(catalog, kinds, catalog.defaultModel)?.id ?? ""); setError(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const picked = catalog.models.find((item) => item.id === model);
      // An agent on a model that is not listed here keeps it until another is picked.
      const uses = agent && agent.modelId === model ? {} : { modelProvider: picked?.host ?? picked?.maker ?? "openai", modelId: model };
      const response = await call(agent ? `agents/${agent.agentId}` : "agents", { method: agent ? "PUT" : "POST", body: JSON.stringify({ name: name.trim(), avatar, instructions: instructions.trim(), ...uses }) });
      onSaved((await response.json()).data);
      notifyAgentsChanged();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof PlayError ? cause : new PlayError(`The agent could not be ${agent ? "saved" : "created"}. Try again.`, 0, null, null));
    } finally { setBusy(false); }
  };
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={agent ? "Edit agent" : "New agent"} description={agent ? "Every project that runs it gets the change at once." : "It belongs to this workspace, and any project in it can run it."} footer={<Button className="h-9 rounded-lg" disabled={!name.trim() || !instructions.trim() || busy} onClick={() => void save()}>{agent ? (busy ? "Saving" : "Save") : busy ? "Creating" : "Create agent"}</Button>}>
      <div className="space-y-5">
        {!agent && <Field label="Start from"><div className="flex flex-wrap gap-2">{starters.map((item) => <button key={item.label} type="button" onClick={() => { setInstructions(item.text); if (!name.trim() || starters.some((other) => other.name === name)) setName(item.name); }} className={cn("rounded-lg border px-3 py-1.5 text-sm transition-colors", instructions === item.text ? "border-foreground" : "border-border text-muted-foreground hover:bg-accent")}>{item.label}</button>)}</div></Field>}
        <div className="flex justify-center">
          <AgentAvatarUploader agentId={agent?.agentId} name={name} avatarUrl={avatar} onApply={(url, nextName) => { setAvatar(url); setName(nextName); }} />
        </div>
        <Field label="Name" htmlFor="agent-name"><Input id="agent-name" autoFocus className="h-9 rounded-lg" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Instructions" htmlFor="agent-text" docs="agentInstructions" hint="Who the agent is, what it should do and what it should leave alone. It reads this before every message."><Textarea id="agent-text" rows={agent ? 14 : 7} className="rounded-lg text-sm" value={instructions} onChange={(event) => setInstructions(event.target.value)} /></Field>
        <Field label="Model"><ModelPicker catalog={catalog} kinds={kinds} value={model} className="w-full" onChange={(next) => setModel(next.id)} /></Field>
        {error && <ErrorNote error={error} />}
      </div>
    </Drawer>
  );
}
