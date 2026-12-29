"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { WorkflowExecution } from "@agent-commons/sdk";
import { ChevronRight, RefreshCw, Search } from "lucide-react";
import { Problem } from "@/components/developers/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { cn } from "@/lib/utils";
import { useParam } from "./context";
import { Pick } from "./pick";
import { CopyButton, Empty, Page, Waiting, duration, when } from "./ui";

const WorkflowResult = dynamic(() => import("@/components/workflows/result/workflow-result").then((mod) => mod.WorkflowResult));
const ranges = [
  { id: "", label: "Any time", hours: 0 },
  { id: "1h", label: "Last hour", hours: 1 },
  { id: "12h", label: "Last 12 hours", hours: 12 },
  { id: "24h", label: "Last 24 hours", hours: 24 },
  { id: "7d", label: "Last 7 days", hours: 7 * 24 },
  { id: "30d", label: "Last 30 days", hours: 30 * 24 },
];

type View = "agents" | "workflows";
type Source = { id: string; label: string };
type Step = { name: string; status: string; summary?: string; duration?: number };
type Entry = {
  id: string;
  action: string;
  status: string;
  message: string;
  timestamp: string;
  responseTime?: number;
  sessionId?: string;
  tools?: Step[];
  run?: Run;
};
type Run = WorkflowExecution & { createdAt: string; sessionId?: string; agentId?: string; error?: string; inputData?: unknown };

function workflowEntry(run: Run): Entry {
  const { startedAt, completedAt } = run;
  return {
    run,
    id: run.executionId,
    sessionId: run.sessionId,
    action: "Workflow run",
    status: run.status,
    message: run.errorMessage || run.error || run.pausedAtNode || run.currentNode || "",
    timestamp: startedAt || run.createdAt,
    responseTime: startedAt ? Math.max(0, (completedAt ? Date.parse(completedAt) : Date.now()) - Date.parse(startedAt)) : undefined,
    tools: Object.entries(run.nodeResults ?? run.stepResults ?? {}).map(([name, step]) => ({
      name, status: step?.status || "pending", summary: step?.error, duration: step?.duration,
    })),
  };
}

async function list<T>(url: string, signal: AbortSignal): Promise<T[]> {
  const response = await desktopApiFetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Could not load logs");
  const body = await response.json();
  const rows = Array.isArray(body) ? body : body?.data;
  if (!Array.isArray(rows)) throw new Error("Invalid log response");
  return rows;
}

async function sourcesFor(view: View, signal: AbortSignal): Promise<Source[]> {
  if (view === "agents") {
    const agents = await list<{ agentId: string; name: string }>("/api/agents", signal);
    return agents.map(({ agentId, name }) => ({ id: agentId, label: name || agentId }));
  }
  const workflows = await list<{ workflowId: string; name: string }>("/api/workflows", signal);
  return workflows.map(({ workflowId, name }) => ({ id: workflowId, label: name || workflowId }));
}

async function entriesFor(view: View, source: Source, signal: AbortSignal, from: number) {
  const id = encodeURIComponent(source.id);
  let rows: Entry[];
  if (view === "workflows") {
    rows = (await list<Run>(`/api/workflows/${id}/executions?limit=75`, signal)).map(workflowEntry);
  } else if (from) {
    // Match the time range and event count shown on the agent's Activity page.
    const params = new URLSearchParams({ from: new Date(from).toISOString(), to: new Date().toISOString(), limit: "300" });
    const response = await desktopApiFetch(`/api/agents/${id}/observability?${params}`, { cache: "no-store", signal });
    if (!response.ok) throw new Error("Could not load activity");
    const body = await response.json();
    const logs: (Entry & { responseTimeMs: number })[] = (body.data ?? body).logs;
    rows = logs.map((log) => ({ ...log, responseTime: log.responseTimeMs }));
  } else {
    rows = await list<Entry>(`/api/logs/agents/${id}?limit=100`, signal);
  }
  return rows.map((row) => ({ ...row, source }));
}

function Result({ status = "info" }: { status?: string }) {
  return <span className={cn("text-xs capitalize text-muted-foreground",
    ["success", "completed"].includes(status) && "text-emerald-700",
    ["error", "failed", "cancelled"].includes(status) && "text-red-700",
    ["warning", "awaiting_approval"].includes(status) && "text-amber-700"
  )}>{status.replaceAll("_", " ")}</span>;
}

function ActivityRow({ row, view }: { row: Entry & { source: Source }; view: View }) {
  const [opened, setOpened] = useState(false);
  const { run } = row;
  const steps = run?.nodeResults ?? run?.stepResults;
  return (
    <details onToggle={(event) => setOpened(event.currentTarget.open)} className="group border-b border-border px-4 text-sm open:bg-accent/30 sm:px-8">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground group-open:rotate-90" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3">
            <span className="truncate font-medium">{row.source.label}</span>
            <Result status={row.status} />
          </div>
          <p className="truncate text-xs text-muted-foreground">{[row.action, row.message].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="max-w-[45%] shrink-0 text-right text-xs tabular-nums text-muted-foreground">
          {row.timestamp && <time className="block" dateTime={row.timestamp}>{when(row.timestamp)}</time>}
          {!!row.tools?.length && <span>{row.tools.length} {view === "agents" ? "tool" : "step"}{row.tools.length === 1 ? "" : "s"} · </span>}
          {duration(row.responseTime)}
        </div>
      </summary>
      {opened && <div className="space-y-2 pb-4 pl-7 text-xs [overflow-wrap:anywhere]">
        {row.message && <p className="whitespace-pre-wrap">{row.message}</p>}
        <p className="flex flex-wrap items-center gap-1 text-muted-foreground">{view === "agents" ? "Log" : "Run"} <code>{row.id}</code><CopyButton value={row.id} label="Copy ID" /></p>
        {run && <p className="text-muted-foreground">{run.agentId ? `Agent ${run.agentId}` : "Manual run"}{run.completedAt && ` · Ended ${when(run.completedAt)}`}</p>}
        {row.sessionId && <p className="text-muted-foreground">Session <code>{row.sessionId}</code></p>}
        {row.tools?.map((step, i) => (
          <div key={i} className="flex flex-wrap items-baseline gap-x-3 border-t border-border pt-2">
            <span className="font-medium">{step.name}</span>
            <Result status={step.status} />
            {step.duration != null && <span className="ml-auto text-muted-foreground">{duration(step.duration)}</span>}
            {step.summary ? <p className="w-full text-muted-foreground">{step.summary}</p> : run && (
              <WorkflowResult value={steps?.[step.name]?.value} raw={steps?.[step.name]?.output} label={step.name} className="w-full" compact />
            )}
          </div>
        ))}
        {run ? (
          <>
            <p className="font-medium">Input</p>
            <pre className="max-h-44 overflow-auto rounded-lg bg-muted/50 p-2">{JSON.stringify(run.inputData, null, 2) ?? "–"}</pre>
            <p className="font-medium">Output</p>
            <WorkflowResult raw={run.outputData ?? run.result} compact />
          </>
        ) : (
          <details><summary className="cursor-pointer text-muted-foreground">Raw event</summary>
            <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-muted/50 p-2">{JSON.stringify(row, null, 2)}</pre>
          </details>
        )}
      </div>}
    </details>
  );
}

const results = {
  agents: ["success", "error", "warning", "info", "pending", "failed", "running"],
  workflows: ["completed", "failed", "pending", "running", "awaiting_approval", "cancelled"],
};

export function ActivityLogs({ view, tabs }: { view: View; tabs: React.ReactNode }) {
  const kind = view === "agents" ? "Agent" : "Workflow";
  const [selected, setSelected] = useParam(kind.toLowerCase());
  const [range, setRange] = useParam("range");
  const period = ranges.find((item) => item.id === range) ?? ranges[0];
  const agentHours = view === "agents" && selected ? period.hours : 0;
  const [sources, setSources] = useState<Source[]>([]);
  const [entries, setEntries] = useState<(Entry & { source: Source })[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = () => setRevision((n) => n + 1);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    setEntries([]);
    async function load() {
      // The signed-in account determines the available sources. A URL filter
      // can only narrow that list, never supply an arbitrary resource to fetch.
      const all = await sourcesFor(view, signal);
      if (signal.aborted) return;
      setSources(all);
      const chosen = selected ? all.filter((source) => source.id === selected) : all;
      if (selected && !chosen.length) {
        setError(`This ${kind.toLowerCase()} is unavailable. Select All ${view} to see your activity.`);
        return;
      }
      // Bound simultaneous requests, show results as they arrive and keep
      // successful rows if one of the sources fails.
      const from = agentHours ? Date.now() - agentHours * 3_600_000 : 0;
      for (let i = 0; i < chosen.length; i += 4) {
        const batch = await Promise.allSettled(chosen.slice(i, i + 4).map((source) => entriesFor(view, source, signal, from)));
        if (signal.aborted) return;
        if (batch.some((result) => result.status === "rejected")) setError("Some logs could not be loaded.");
        const rows = batch.flatMap((result) => result.status === "fulfilled" ? result.value : []);
        setEntries((previous) => [...previous, ...rows].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)));
      }
    }
    load().catch(() => {
      if (!signal.aborted) setError(`Could not load your ${view}.`);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [view, selected, revision, kind, agentHours]);

  const query = search.trim().toLowerCase();
  const since = period.hours ? Date.now() - period.hours * 3_600_000 : 0;
  const rows = entries.filter((row) => (!since || Date.parse(row.timestamp) >= since) &&
    (!status || row.status === status) && (!query || [
      row.source.label, row.action, row.message, row.id, row.sessionId, row.status,
      ...(row.tools?.flatMap((tool) => [tool.name, tool.summary]) ?? []),
      row.run && JSON.stringify([row.run.inputData, row.run.outputData ?? row.run.result]),
    ].join(" ").toLowerCase().includes(query))
  );
  return (
    <Page title="Logs" docs="logs" tabs={tabs} fill actions={
      <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg bg-white" aria-label="Refresh" disabled={loading} onClick={refresh}>
        <RefreshCw className={cn(loading && "animate-spin")} strokeWidth={1.75} />
      </Button>
    }>
      <div className="shrink-0 px-4 pb-3 pt-4 sm:px-8">
        <p className="mb-3 text-sm text-muted-foreground">Your {kind.toLowerCase()} runs across all projects.</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative w-full sm:w-64"><span className="sr-only">Search {view}</span>
            <Search aria-hidden className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            <Input className="h-9 rounded-lg bg-white pl-8" value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder={view === "agents" ? "Agent, session or tool" : "Workflow, run or step"} />
          </label>
          <Pick label={kind} className="max-w-full sm:max-w-64" value={selected} onChange={setSelected}
            options={[{ id: "", label: `All ${view}` }, ...sources]} />
          <Pick label="Time" value={period.id} onChange={setRange} options={ranges} />
          <Pick label="Status" value={status} onChange={setStatus} options={[{ id: "", label: "All statuses" },
            ...results[view].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1).replaceAll("_", " ") }))]} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border bg-white pb-20" aria-busy={loading}>
        {error && <div className="p-4 sm:px-8"><Problem retry={refresh}>{error}</Problem></div>}
        {rows.map((row) => <ActivityRow key={`${row.source.id}:${row.id}`} row={row} view={view} />)}
        {loading && <div className="p-4 sm:px-8"><Waiting rows={3} /></div>}
        {!loading && (!error || entries.length > 0) && !rows.length && <Empty bare title={entries.length ? "No matching activity" : `No ${kind.toLowerCase()} activity yet`}>
          {entries.length ? "Try a wider time range or fewer filters." : `Your recent ${kind.toLowerCase()} runs will appear here.`}
        </Empty>}
      </div>
    </Page>
  );
}
