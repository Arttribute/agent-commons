"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Globe, Monitor, Moon, Plus, Power, SquareTerminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Problem, Segmented, money } from "@/components/developers/kit";
import type { Computer } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { useParam } from "../context";
import { computerSamples } from "../models/samples";
import { Pick } from "../pick";
import { Empty, Field, Id, Status, Waiting, duration, type Tone } from "../ui";
import { AgentForm, useAgents } from "./agents";
import { PlayError, useKept, usePlayCall, useRun } from "./call";
import { ErrorNote, PlayFrame, playComposer, SideNote, useFollow } from "./parts";
import type { PlayProps } from "./playground";

type Machine = { computerId: string; status: string; desiredState: string; startedAt?: string | null; errorMessage?: string | null; browser?: { url?: string; title?: string; screenshotUrl?: string } | null } | null;
type Setup = { enabled: boolean; resourceProfile: string };
type Line = { id: string; kind: "run" | "open"; asked: string; answer?: string; failed?: boolean; ms?: number };
type Tab = "terminal" | "browser" | "files";

const states: Record<string, { label: string; tone: Tone }> = {
  running: { label: "Awake", tone: "good" }, idle: { label: "Awake", tone: "good" }, sleeping: { label: "Asleep", tone: "off" }, stopped: { label: "Asleep", tone: "off" },
  provisioning: { label: "Starting", tone: "info" }, starting: { label: "Starting", tone: "info" }, restarting: { label: "Restarting", tone: "info" }, resizing: { label: "Changing size", tone: "info" },
  stopping: { label: "Going to sleep", tone: "info" }, error: { label: "Needs attention", tone: "bad" }, unavailable: { label: "Not available", tone: "bad" },
};
const sizeName = (id: string) => id === "gpu" ? "GPU" : id[0].toUpperCase() + id.slice(1);
const sizeText = (size: Computer) => `${size.vcpu} vCPU, ${size.memoryGb} GB memory, ${size.storageGb} GB disk${size.gpu ? `, ${size.gpu} GPU` : ""}`;

export function ComputersPlay({ project, catalog }: PlayProps) {
  const call = usePlayCall(project.id);
  const { agents, error: failed, reload, put } = useAgents(call);
  const [asked, setAsked] = useParam("agent");
  const [creating, setCreating] = useState(false);
  const [machine, setMachine] = useState<Machine | undefined>(undefined);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [problem, setProblem] = useState<PlayError | null>(null);
  const [size, setSize] = useState("standard");
  const [tab, setTab] = useState<Tab>("terminal");
  const [lines, setLines] = useKept<Record<string, Line[]>>(`computers:${project.id}`, {});
  const [command, setCommand] = useState("");
  const [address, setAddress] = useState("https://example.com");
  const power = useRun();
  const work = useRun();
  const agent = agents?.find((item) => item.agentId === asked) ?? agents?.[0];
  const id = agent?.agentId;
  const base = `agents/${id}/computer`;
  const mine = (id && lines[id]) || [];
  const follow = useFollow(mine);
  const state = machine ? states[machine.status] ?? { label: machine.status, tone: "info" as Tone } : { label: "Asleep", tone: "off" as Tone };
  const awake = machine?.status === "running" || machine?.status === "idle";
  const changing = state.tone === "info" || power.busy;
  const chosen = catalog.computers.find((item) => item.id === (setup?.enabled ? setup.resourceProfile : size));

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [config, computer] = await Promise.all([call(`agents/${id}/computer/config`), call(`agents/${id}/computer`)].map((ask) => ask.then((response) => response.json())));
      setSetup(config.data);
      setMachine(computer.data);
      setProblem(null);
    } catch (cause) {
      setProblem(cause instanceof PlayError ? cause : new PlayError("The computer could not be loaded.", 0, null, null));
    }
  }, [call, id]);
  useEffect(() => { setMachine(undefined); setSetup(null); void load(); }, [load]);
  // Only a computer that is starting or stopping needs watching.
  const watch = state.tone === "info";
  useEffect(() => {
    if (!watch) return;
    const timer = setInterval(() => void load(), 5_000);
    return () => clearInterval(timer);
  }, [watch, load]);

  const post = (path: string, body: unknown = {}, signal?: AbortSignal) => call(`${base}/${path}`, { method: "POST", body: JSON.stringify(body), signal }).then((response) => response.json());
  const enable = () => power.run(async () => { const response = await call(`${base}/config`, { method: "PUT", body: JSON.stringify({ enabled: true, resourceProfile: size }) }); setSetup((await response.json()).data); });
  const wake = () => power.run(async (signal) => { setMachine((await post("wake", { reason: "Playground" }, signal)).data); });
  const sleep = () => power.run(async (signal) => { setMachine((await post("sleep", {}, signal)).data); await load(); });
  const ask = (kind: Line["kind"], text: string) => {
    if (!id || !text.trim() || work.busy) return;
    const line: Line = { id: crypto.randomUUID(), kind, asked: text.trim() };
    const patch = (change: Partial<Line>) => setLines((now) => ({ ...now, [id]: (now[id] ?? []).map((item) => (item.id === line.id ? { ...item, ...change } : item)) }));
    setLines((now) => ({ ...now, [id]: [...(now[id] ?? []), line] }));
    if (kind === "run") setCommand("");
    void work.run(async (signal) => {
      const started = performance.now();
      try {
        const { data } = await (kind === "run" ? post("exec", { command: line.asked, timeoutSeconds: 60 }, signal) : post("browser/open", { url: line.asked }, signal));
        const bad = data.status === "failed" || data.status === "timeout";
        patch({ answer: String(data.error ?? data.response ?? "").trim() || (bad ? "It did not finish." : "Done, with nothing to show."), failed: bad, ms: performance.now() - started });
        void load();
      } catch (cause) {
        patch({ failed: true, answer: signal.aborted ? "Stopped" : cause instanceof Error ? cause.message : "It did not finish.", ms: performance.now() - started });
      }
    });
  };

  const shown = mine.filter((line) => (tab === "browser" ? line.kind === "open" : line.kind === "run"));
  return (
    <PlayFrame kind="computers" code={computerSamples(id ?? "AGENT_ID", command.trim() || [...mine].reverse().find((line) => line.kind === "run")?.asked || "python3 --version")}
      settings={<>
        <Field label="Agent" docs="computers" hint="Each agent has one computer of its own. Its files stay when it sleeps."><div className="flex gap-2">{agent ? <Pick label="Agent" className="min-w-0 flex-1" value={agent.agentId} onChange={(next) => setAsked(next)} options={(agents ?? []).map((item) => ({ id: item.agentId, label: item.name }))} /> : <span className="flex h-9 flex-1 items-center text-sm text-muted-foreground">No agents yet</span>}
          <Button variant="outline" size="icon" aria-label="New agent" title="New agent" disabled={!agents && !failed} className="h-9 w-9 shrink-0 rounded-lg bg-white" onClick={() => setCreating(true)}><Plus strokeWidth={1.75} /></Button></div></Field>
        {setup?.enabled && chosen && <dl className="space-y-3 text-sm">
          <div><dt className="text-xs text-muted-foreground">Size</dt><dd className="mt-1">{sizeName(chosen.id)}<span className="block text-xs leading-5 text-muted-foreground">{sizeText(chosen)}</span></dd></div>
          <div><dt className="text-xs text-muted-foreground">Price</dt><dd className="mt-1">{money(chosen.usdPerHour)} an hour while awake</dd></div>
          {machine && <div><dt className="text-xs text-muted-foreground">Computer</dt><dd className="mt-1"><Id value={machine.computerId} /></dd></div>}
        </dl>}
        <SideNote>You pay by the minute while a computer is awake, and nothing while it sleeps. Put it to sleep when you are done.</SideNote>
      </>}>
      {failed ? <div className="p-6"><Problem retry={reload}>{failed}</Problem></div> : !agents ? <div className="p-6"><Waiting rows={3} /></div>
        : !agent ? <div className="overflow-y-auto p-6"><Empty bare icon={Monitor} title="Start with an agent" docs="computers" action={<Button className="h-9 rounded-lg" onClick={() => setCreating(true)}><Plus strokeWidth={1.75} />New agent</Button>}>A computer belongs to an agent, so it can write code, open pages and keep files between runs.</Empty></div>
        : problem && !setup ? <div className="p-6"><Problem retry={() => void load()}>{problem.message}</Problem></div>
        : !setup ? <div className="p-6"><Waiting rows={3} /></div>
        : !setup.enabled ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-8"><div className="mx-auto max-w-xl">
            <h2 className="text-lg font-medium tracking-tight">Give {agent.name} a computer</h2>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">A private Linux machine with a terminal, a browser and a disk that keeps its files.</p>
            <fieldset className="mt-5 space-y-2"><legend className="sr-only">Size</legend>{catalog.computers.map((item) => (
              <label key={item.id} className={cn("flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", size === item.id ? "border-foreground bg-accent/60" : "border-border hover:bg-accent/40")}>
                <input type="radio" name="size" className="accent-stone-900 dark:accent-stone-200" checked={size === item.id} onChange={() => setSize(item.id)} /><span className="min-w-0 flex-1">{sizeName(item.id)}<span className="block text-xs leading-5 text-muted-foreground">{sizeText(item)}{item.id === "gpu" && ". Needs the Max plan"}</span></span><span className="shrink-0 tabular-nums">{money(item.usdPerHour)}<span className="text-muted-foreground"> / hour</span></span></label>
            ))}</fieldset>
            {power.error && <ErrorNote error={power.error} className="mt-4" />}
            <Button className="mt-5 h-9 rounded-lg" disabled={power.busy} onClick={() => void enable()}>{power.busy ? "Setting up" : "Set it up"}</Button>
            <p className="mt-3 text-xs text-muted-foreground">Setting it up is free. You pay once you wake it.</p>
          </div></div>
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-3 px-4 py-4 sm:px-8">
              <Segmented label="Tool" value={tab} onChange={setTab} options={[{ id: "terminal", label: "Terminal" }, { id: "browser", label: "Browser" }, { id: "files", label: "Files" }]} />
              <span className="ml-auto"><Status tone={power.busy ? "info" : state.tone}>{power.busy && !awake ? "Waking up" : power.busy ? "Going to sleep" : state.label}</Status></span>
              {awake ? <Button variant="outline" className="h-9 rounded-lg bg-white" disabled={changing} onClick={() => void sleep()}><Moon strokeWidth={1.75} />Sleep</Button>
                : <Button className="h-9 rounded-lg" disabled={changing} onClick={() => void wake()}><Power strokeWidth={1.75} />Wake</Button>}
            </div>
            {(power.error || machine?.errorMessage) && <div className="px-4 pb-4 sm:px-8">{power.error ? <ErrorNote error={power.error} /> : <Problem>{machine!.errorMessage}</Problem>}</div>}
            {tab === "files" ? <Files key={id} call={call} base={base} awake={awake} /> : (
              <>
                <div {...follow} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-8" aria-live="polite">
                  {!shown.length ? <Empty bare icon={tab === "terminal" ? SquareTerminal : Globe} title={tab === "terminal" ? "Run a command" : "Open a page"}
                    action={tab === "terminal" && awake ? <div className="flex flex-wrap justify-center gap-2">{["python3 --version", "ls -la /mnt/shared", "echo 'print(6 * 7)' > a.py && python3 a.py"].map((text) => <button key={text} type="button" className="rounded-lg border border-border bg-white px-3 py-1.5 font-mono text-xs text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => ask("run", text)}>{text}</button>)}</div> : undefined}>
                    {awake ? (tab === "terminal" ? "It runs in the agent's own workspace, /mnt/shared." : "The computer's browser opens it and reports what it sees.") : "Wake the computer first. The first time takes a minute or two."}</Empty>
                    : <ol className="space-y-4">{shown.map((line) => <li key={line.id} className="overflow-hidden rounded-xl bg-stone-950 text-stone-100 dark:border dark:border-border"><p className="flex items-center gap-2 border-b border-white/10 px-4 py-2 font-mono text-xs"><span className="text-[#a8a29e]">{line.kind === "run" ? "$" : "→"}</span><span className="min-w-0 flex-1 break-all">{line.asked}</span>{line.ms !== undefined && <span className="shrink-0 text-[#a8a29e]">{duration(line.ms)}</span>}</p>
                      <pre className={cn("max-h-96 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-xs leading-5", line.failed && "text-[#fca5a5]")}>{line.answer ?? <span className="animate-pulse text-[#a8a29e]">{line.kind === "run" ? "Running" : "Opening"}</span>}</pre></li>)}</ol>}
                </div>
                <form className={playComposer} onSubmit={(event) => { event.preventDefault(); ask(tab === "terminal" ? "run" : "open", tab === "terminal" ? command : address); }}>
                  <div className="flex items-center gap-2 rounded-2xl border border-border bg-white p-2 pl-4 shadow-composer focus-within:border-foreground/25">
                    {tab === "terminal" && <span aria-hidden className="font-mono text-sm text-muted-foreground">$</span>}
                    <input aria-label={tab === "terminal" ? "Command" : "Address"} type={tab === "terminal" ? "text" : "url"} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={!awake} className="h-8 min-w-0 flex-1 bg-transparent font-mono text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed sm:text-sm" placeholder={awake ? (tab === "terminal" ? "ls" : "https://example.com") : "Asleep"} value={tab === "terminal" ? command : address} onChange={(event) => (tab === "terminal" ? setCommand(event.target.value) : setAddress(event.target.value))} />
                    {work.busy ? <Button type="button" size="sm" variant="outline" className="h-8 rounded-lg" onClick={work.stop}>Stop waiting</Button> : <Button type="submit" size="sm" className="h-8 rounded-lg" disabled={!awake || !(tab === "terminal" ? command : address).trim()}>{tab === "terminal" ? "Run" : "Open"}</Button>}
                  </div>
                </form>
              </>
            )}
          </>
        )}
      <AgentForm agents={agents} open={creating} onOpenChange={setCreating} call={call} catalog={catalog} onSaved={(made) => { put(made); setAsked(made.agentId); }} />
    </PlayFrame>
  );
}

function Files({ call, base, awake }: { call: ReturnType<typeof usePlayCall>; base: string; awake: boolean }) {
  const [path, setPath] = useState("notes.txt");
  const [text, setText] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useRun();
  const area = useRef<HTMLTextAreaElement>(null);
  const read = () => run(async (signal) => { setDone(null); const { data } = await (await call(`${base}/files/read?path=${encodeURIComponent(path.trim())}`, { signal })).json(); setText(data.content); setDone(`Read ${data.path}`); area.current?.focus(); });
  const write = () => run(async (signal) => { setDone(null); await call(`${base}/files/write`, { method: "POST", signal, body: JSON.stringify({ files: [{ path: path.trim(), content: text }] }) }); setDone(`Saved ${path.trim()}`); });
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6 sm:px-8">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void read(); }}>
        <div className="relative min-w-0 flex-1"><FileText className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" strokeWidth={1.75} /><Input aria-label="File path" className="h-9 rounded-lg bg-white pl-9 font-mono text-xs" value={path} onChange={(event) => setPath(event.target.value)} /></div>
        <Button type="submit" variant="outline" className="h-9 rounded-lg bg-white" disabled={!awake || busy || !path.trim()}>Read</Button>
        <Button type="button" className="h-9 rounded-lg" disabled={!awake || busy || !path.trim()} onClick={() => void write()}>Save</Button>
      </form>
      <Textarea ref={area} aria-label="File contents" className="min-h-56 flex-1 resize-none rounded-xl bg-white font-mono text-xs leading-5" placeholder={awake ? "Read a file, or write one here and save it to the computer." : "Wake the computer to read and write its files."} disabled={!awake} value={text} onChange={(event) => setText(event.target.value)} />
      {error ? <ErrorNote error={error} /> : done && <p role="status" className="text-xs text-muted-foreground">{done}</p>}
    </div>
  );
}
