"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, BookOpen, Bot, Check, Clapperboard, Image, KeyRound, ListChecks, MessageSquareText, Volume2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented, useLoad } from "@/components/developers/kit";
import { DOCS_URL } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { Samples, type Sample } from "./code";
import { ConsoleLink, useConsole, useParam, type Project } from "./context";
import { CreateKey, Secret, type ApiKey, type NewKey } from "./keys";
import { type LogRow } from "./log-row";
import { agentSamples, chatSamples, checkSamples, liveSamples, mediaSamples, speechSamples } from "./models/samples";
import { CopyButton, Gate, Page, duration } from "./ui";

export function Start() {
  const { project } = useConsole();
  const [by, setBy] = useParam("by", "hand");
  return (
    <Page title="Get started" width="max-w-3xl" actions={<Button asChild variant="outline" className="h-9 rounded-lg bg-white"><a href={`${DOCS_URL}/quickstart`} target="_blank" rel="noreferrer"><BookOpen strokeWidth={1.75} />Read the guide</a></Button>}>
      <Gate>{project && <>
        <Segmented label="How to set up" value={by === "agent" ? "agent" : "hand"} onChange={(next) => setBy(next === "hand" ? null : next)} options={[{ id: "hand", label: "Write the code" }, { id: "agent", label: "Use a coding agent" }]} />
        {by === "agent" ? <WithAgent key={project.id} project={project} /> : <ByHand key={project.id} project={project} />}
      </>}</Gate>
    </Page>
  );
}

type Goal = { id: string; label: string; icon: LucideIcon; samples: Sample[] };
const openai = { js: "npm install openai", python: "pip install openai" };
const ours = { js: "npm install @agent-commons/sdk", python: "pip install requests" };
const goals: (Goal & { install: typeof ours; play: string })[] = [
  { id: "chat", label: "Chat", icon: MessageSquareText, play: "chat", install: openai, samples: chatSamples({ model: "gpt-5.4-mini", messages: [{ role: "user", content: "Say hello in Swahili, and tell me what it means." }] }) },
  { id: "agent", label: "Agents", icon: Bot, play: "agents", install: ours, samples: agentSamples("AGENT_ID", "What can you help me with?") },
  { id: "image", label: "Images", icon: Image, play: "images", install: ours, samples: mediaSamples({ model: "gemini-3.1-flash-image", prompt: "A lighthouse at dawn, painted in soft watercolor", maxCostUsd: 1 }) },
  { id: "video", label: "Video", icon: Clapperboard, play: "video", install: ours, samples: mediaSamples({ model: "gemini-omni-1.2-flash", prompt: "Waves roll past a lighthouse at dawn, slow aerial shot", maxCostUsd: 2 }) },
  { id: "voice", label: "Voice", icon: Volume2, play: "speech", install: ours, samples: speechSamples({ voice: "fast-marin", text: "Welcome back. You have three new messages." }) },
  { id: "live", label: "Live calls", icon: AudioLines, play: "live", install: ours, samples: liveSamples({ model: "live-fast", instructions: "You are a friendly receptionist. Keep replies short." }) },
  { id: "checks", label: "Checks", icon: ListChecks, play: "checks", install: ours, samples: checkSamples({ input: "My card was charged twice, please fix this today.", questions: [{ name: "billing", instructions: "Is this about a payment?" }, { name: "urgent", instructions: "Does the person need help soon?" }] }) },
];

function Step({ number, title, done, children }: { number: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative pb-9 pl-11 last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:bottom-1 [&:not(:last-child)]:before:left-[13px] [&:not(:last-child)]:before:top-9 [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-border">
      <span className={cn("absolute left-0 top-0 flex h-7 w-7 items-center justify-center rounded-full border text-xs tabular-nums", done ? "border-emerald-600 bg-emerald-600 text-white" : "border-border bg-white")}>{done ? <Check aria-label="Done" className="h-3.5 w-3.5" strokeWidth={2.25} /> : number}</span>
      <h2 className="pt-0.5 text-base font-medium">{title}</h2>
      <div className="mt-3 space-y-3">{children}</div>
    </li>
  );
}
const Line = ({ children }: { children: string }) => (
  <div className="flex items-center gap-2 rounded-xl bg-stone-950 py-1.5 pl-4 pr-1.5 text-stone-100 dark:border dark:border-border"><code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs leading-7">{children}</code><CopyButton value={children} label="Copy command" className="text-[#a8a29e] hover:bg-white/10 hover:text-[#fafaf9]" /></div>
);
const Text = ({ children }: { children: React.ReactNode }) => <p className="text-sm leading-6 text-muted-foreground">{children}</p>;

function ByHand({ project }: { project: Project }) {
  const { can } = useConsole();
  const keys = useLoad<ApiKey[]>(can("keys.read") ? `/api/developers/platform/projects/${project.id}/api-keys` : null);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<NewKey | null>(null);
  const [picked, setPicked] = useParam("goal", "chat");
  const goal = goals.find((item) => item.id === picked) ?? goals[0];
  const active = keys.data?.filter((key) => key.status === "active").length ?? 0;
  const first = useFirstRequest(project, can("logs.read"));
  return (
    <ol>
      <Step number={1} title="Create an API key" done={Boolean(made) || active > 0}>
        {made ? <Secret made={made} /> : <>
          <Text>{active ? `This project has ${active} active ${active === 1 ? "key" : "keys"}. Use one you saved, or create another.` : "Your server sends it with each request. Keep it out of browsers and public code."}</Text>
          {can("keys.create") ? <Button variant={active ? "outline" : "default"} className={cn("h-9 rounded-lg", active && "bg-white")} onClick={() => setCreating(true)}><KeyRound strokeWidth={1.75} />Create key</Button> : <Text>Your role cannot create keys. Ask an admin of this workspace for one.</Text>}
        </>}
      </Step>
      <Step number={2} title="Pick what to build">
        <div className="flex flex-wrap gap-2" role="group" aria-label="What to build">{goals.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={goal.id === id} onClick={() => setPicked(id)} className={cn("inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", goal.id === id ? "border-foreground" : "border-border text-muted-foreground hover:bg-accent hover:text-foreground")}><Icon className="h-4 w-4" strokeWidth={1.75} />{label}</button>)}</div>
        <Line>{goal.install.js}</Line>
        {goal.id !== "live" && <Text>For Python, run <code className="rounded bg-muted px-1 py-0.5 text-xs">{goal.install.python}</code>. cURL needs nothing installed.</Text>}
      </Step>
      <Step number={3} title="Make a request" done={Boolean(first && first.statusCode < 400)}>
        <Samples samples={goal.samples} />
        {goal.id === "agent" && <Text>Get an agent ID from the <ConsoleLink href="/developers/play/agents" className="underline underline-offset-4 hover:text-foreground">agent playground</ConsoleLink>, where you can create one in a few seconds.</Text>}
        {first ? <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-white px-3.5 py-2.5 text-sm shadow-card"><span className={cn("h-2 w-2 rounded-full", first.statusCode < 400 ? "bg-emerald-500" : "bg-amber-500")} />{first.statusCode < 400 ? "It worked" : `The request came back with ${first.statusCode}`}<span className="text-xs text-muted-foreground"><code>{first.path}</code> in {duration(first.durationMs)}</span><ConsoleLink href="/developers/logs" extra={{ request: first.requestId }} className="ml-auto text-xs underline underline-offset-4">See the log</ConsoleLink></p>
          : <p className="flex items-center gap-2 text-sm text-muted-foreground"><span className="h-2 w-2 animate-pulse rounded-full bg-sky-500" />Waiting for your first request. It shows up here by itself.</p>}
      </Step>
      <Step number={4} title="Keep going">
        <div className="grid gap-2 sm:grid-cols-2">
          <Next href={`/developers/play/${goal.play}`} title="Tune it in the playground" text="Change settings, then copy the code." />
          <Next href="/developers/models" title="Compare models" text="Prices and abilities from every provider." />
          <Next href="/developers/limits" title="Set a budget" text="Cap what this project can spend." />
          <Next href="/developers/logs" title="Watch the logs" text="Every request, with its time and cost." />
        </div>
      </Step>
      <CreateKey project={project} open={creating} onOpenChange={setCreating} onMade={(key) => { setCreating(false); setMade(key); void keys.reload(); }} />
    </ol>
  );
}
const Next = ({ href, title, text }: { href: string; title: string; text: string }) => <ConsoleLink href={href} className="rounded-xl border border-border bg-white p-4 shadow-card transition-shadow hover:shadow-floating focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span className="block text-sm font-medium">{title}</span><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{text}</span></ConsoleLink>;

/** The first request made with a key since this page opened. */
function useFirstRequest(project: Project, allowed: boolean) {
  const opened = useRef(Date.now());
  const [first, setFirst] = useState<LogRow | null>(null);
  useEffect(() => {
    if (!allowed || first?.statusCode === 200) return;
    let current = true;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const body = await fetch(`/api/developers/logs?projectId=${project.id}&limit=5`, { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
      const row = (body?.data?.requests as LogRow[] | undefined)?.find((item) => item.source !== "playground" && Date.parse(item.createdAt) > opened.current - 5_000);
      if (current && row) setFirst(row);
    };
    const timer = setInterval(() => void look(), 5_000);
    // A page left open all day should stop asking.
    const end = setTimeout(() => clearInterval(timer), 20 * 60_000);
    return () => { current = false; clearInterval(timer); clearTimeout(end); };
  }, [project.id, allowed, first?.statusCode]);
  return first;
}

const serve = ["-y", "@agent-commons/cli", "mcp", "serve"];
const editors: Sample[] = [
  { id: "claude", label: "Claude Code", language: "bash", code: `claude mcp add agent-commons -- npx ${serve.join(" ")}` },
  { id: "codex", label: "Codex", language: "bash", code: `codex mcp add agent-commons -- npx ${serve.join(" ")}` },
  { id: "cursor", label: "Cursor", language: "json", code: `// .cursor/mcp.json\n${JSON.stringify({ mcpServers: { "agent-commons": { command: "npx", args: serve } } }, null, 2)}` },
  { id: "vscode", label: "VS Code", language: "json", code: `// .vscode/mcp.json\n${JSON.stringify({ servers: { "agent-commons": { type: "stdio", command: "npx", args: serve } } }, null, 2)}` },
];

function WithAgent({ project }: { project: Project }) {
  const command = `npx -y @agent-commons/cli init --project ${project.id}`;
  const prompt = useMemo(() => `Set up Agent Commons in this project.

1. Read https://docs.agentcommons.io/llms.txt to see what it offers and where each guide is.
2. Run \`${command} --yes\`. It opens a page in my browser where I approve access, then saves an API key to this project's env file and adds that file to .gitignore. Never print the key or ask me to paste it.
3. Ask me what I want to build. Read the matching guide, write the smallest version that works, and keep the key on the server.
4. Run it, then check the result with \`npx -y @agent-commons/cli requests\`.`, [command]);
  return (
    <ol>
      <Step number={1} title="Give your agent this prompt">
        <Text>Works with Claude Code, Codex, Cursor and any agent that can run a command. You approve access once in your browser, and the key goes straight into your project without passing through the chat.</Text>
        <div className="relative rounded-xl border border-border bg-white p-4 pr-24 shadow-card"><pre className="whitespace-pre-wrap text-sm leading-6" style={{ fontFamily: "inherit" }}>{prompt}</pre><CopyButton value={prompt} label="Copy prompt" text="Copy" className="absolute right-3 top-3 border border-border bg-white" /></div>
      </Step>
      <Step number={2} title="Or run it yourself">
        <Text>The same setup in one command. It signs you in, creates a key for {project.name}, and makes a test request.</Text>
        <Line>{command}</Line>
      </Step>
      <Step number={3} title="Connect it for good">
        <Text>Add our MCP server, and your agent can look up models and docs, create keys, read logs and test calls while it works. It acts as you, with the role you have here.</Text>
        <Samples samples={editors} />
      </Step>
      <Step number={4} title="Point it at docs made for agents">
        <ul className="divide-y divide-border rounded-xl border border-border bg-white shadow-card">
          {[["https://docs.agentcommons.io/llms.txt", "A short map of every page"], ["https://docs.agentcommons.io/llms-full.txt", "All of the docs in one file"], ["https://docs.agentcommons.io/openapi.json", "The API as an OpenAPI file"], ["https://docs.agentcommons.io/mcp", "Search the docs over MCP, no sign-in"]].map(([url, text]) => (
            <li key={url} className="flex items-center gap-3 px-4 py-2.5"><span className="min-w-0 flex-1"><code className="block truncate text-xs">{url}</code><span className="mt-0.5 block text-xs text-muted-foreground">{text}</span></span><CopyButton value={url} label={`Copy ${url}`} /></li>
          ))}
        </ul>
        <Text>Add <code className="rounded bg-muted px-1 py-0.5 text-xs">.md</code> to the address of any docs page to get it as plain Markdown.</Text>
      </Step>
    </ol>
  );
}
