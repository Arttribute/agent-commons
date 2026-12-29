"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pause, Play, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Problem, Segmented, compact, reason, useLoad } from "@/components/developers/kit";
import { DocsLink } from "@/components/ui/docs-link";
import { serviceName } from "@/components/developers/services";
import type { DocsTopic } from "@/lib/docs";
import { cn } from "@/lib/utils";
import { ConsoleLink, useConsole, useParam, type Project } from "./context";
import { Code, costOf, modelOf, shortPath, tokensOf, type LogRow } from "./log-row";
import { type ApiKey } from "./keys";
import { ActivityLogs } from "./activity-logs";
import { Pick } from "./pick";
import { CopyButton, Drawer, Empty, Gate, Id, Page, Tabs, Tag, Waiting, ago, bytes, duration, when } from "./ui";

const statuses = [{ id: "", label: "All" }, { id: "2xx", label: "Succeeded" }, { id: "error", label: "Failed" }] as const;
const times = [
  { id: "", label: "Any time" }, { id: "1h", label: "Last hour" }, { id: "24h", label: "Last 24 hours" }, { id: "7d", label: "Last 7 days" }, { id: "30d", label: "Last 30 days" },
];
const spans: Record<string, number> = { "1h": 3_600_000, "24h": 86_400_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000 };

export function Logs() {
  const { workspace, project, can } = useConsole();
  const [wantedWorkspace] = useParam("workspace");
  const [wantedProject] = useParam("project");
  const [view, setView] = useParam("view", "requests");
  const activity = view === "agents" || view === "workflows" ? view : null;
  const tabs = <Tabs label="Log views" value={activity ?? "requests"} onChange={setView} items={[
    { id: "requests", label: "API requests" },
    { id: "agents", label: "Agents" },
    { id: "workflows", label: "Workflows" },
  ]} />;

  // A stale link must never fall back to showing a different account's activity.
  const unavailable = (wantedWorkspace && (wantedWorkspace === "personal"
    ? workspace?.kind !== "personal" : wantedWorkspace !== workspace?.id))
    || (wantedProject && wantedProject !== project?.id);
  if (!workspace || unavailable || !can("logs.read") || (!activity && !project)) {
    return (
      <Page title="Logs" tabs={tabs} docs="logs" fill>
        <div className="overflow-auto px-4 py-5 sm:px-8">
          <Gate need="workspace">
            {!workspace || unavailable ? (
              <Empty bare title="These logs are unavailable">Choose an accessible workspace and project from the switcher.</Empty>
            ) : !can("logs.read") ? (
              <Empty bare title="Log access is restricted">Ask an admin of {workspace.name} for access to logs.</Empty>
            ) : <Gate>{null}</Gate>}
          </Gate>
        </div>
      </Page>
    );
  }
  if (activity) return <ActivityLogs key={`${workspace.id}/${activity}`} workspace={workspace} view={activity} tabs={tabs} />;
  return project && <Requests key={`${workspace.id}/${project.id}`} project={project} tabs={tabs} />;
}

function Requests({ project, tabs }: { project: Project; tabs: React.ReactNode }) {
  const { can, workspace } = useConsole();
  const [status, setStatus] = useParam("status");
  const [source, setSource] = useParam("source");
  const [keyId, setKeyId] = useParam("key");
  const [time, setTime] = useParam("time");
  const [words, setWords] = useParam("q");
  const [open, setOpen] = useParam("request");
  const [typed, setTyped] = useState(words);
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "first" | "more">("");
  const [live, setLive] = useState(false);
  const keys = useLoad<ApiKey[]>(can("keys.read") ? `/api/developers/platform/projects/${project.id}/api-keys` : null);
  const turn = useRef(0);

  useEffect(() => {
    if (typed === words) return;
    const timer = window.setTimeout(() => setWords(typed), 300);
    return () => window.clearTimeout(timer);
  }, [typed, words, setWords]);

  const filters = useMemo(() => {
    const query = new URLSearchParams({ projectId: project.id, workspaceId: project.workspaceId, limit: "50" });
    for (const [name, value] of Object.entries({ status, source, keyId, q: words })) if (value) query.set(name, value);
    return query;
  }, [project.id, project.workspaceId, status, source, keyId, words]);

  const load = useCallback(async (cursor?: string) => {
    const mine = ++turn.current;
    setBusy(cursor ? "more" : "first");
    const query = new URLSearchParams(filters);
    if (spans[time]) query.set("from", new Date(Date.now() - spans[time]).toISOString());
    if (cursor) query.set("cursor", cursor);
    try {
      const response = await fetch(`/api/developers/logs?${query}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (mine !== turn.current) return;
      if (response.status === 401 || response.status === 403) {
        setRows(null);
        setNext(null);
        setLive(false);
      }
      if (!response.ok) throw new Error(reason(body, "The logs could not be loaded."));
      setRows((now) => (cursor ? [...(now ?? []), ...body.data.requests] : body.data.requests));
      setNext(body.data.next);
      setError(null);
    } catch (cause) {
      if (mine === turn.current) setError(cause instanceof Error ? cause.message : "The logs could not be loaded.");
    } finally {
      if (mine === turn.current) setBusy("");
    }
  }, [filters, time]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 5_000);
    return () => window.clearInterval(timer);
  }, [live, load]);

  const filtered = Boolean(status || source || keyId || time || words);
  const selected = rows?.find((row) => row.requestId === open);
  return (
    <Page title="Logs" docs="logs" tabs={tabs} fill hint="Every request made with this project's keys, a few seconds after it happens. We keep what was called and what it cost, never the content of a message."
      actions={<>
        <Button variant="outline" className="h-9 rounded-lg bg-white" aria-pressed={live} onClick={() => setLive(!live)}>
          {live ? <Pause strokeWidth={1.75} /> : <Play strokeWidth={1.75} />}{live ? "Pause" : "Follow live"}
        </Button>
        <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg bg-white" aria-label="Refresh" onClick={() => void load()}><RefreshCw className={cn(busy === "first" && "animate-spin")} strokeWidth={1.75} /></Button>
      </>}>
      <p className="shrink-0 px-4 pt-4 text-sm text-muted-foreground [overflow-wrap:anywhere] sm:px-8">
        API requests for <strong className="font-medium text-foreground">{project.name}</strong> in <strong className="font-medium text-foreground">{workspace?.name}</strong>.
      </p>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-3 sm:px-8">
        <label className="relative w-full sm:w-64"><span className="sr-only">Search requests</span>
          <Search aria-hidden className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
          <Input className="h-9 rounded-lg bg-white pl-8" value={typed} placeholder="Path, error or request ID" onChange={(event) => setTyped(event.target.value)} /></label>
        <Segmented label="Result" value={status as (typeof statuses)[number]["id"]} onChange={setStatus} options={[...statuses]} />
        <Pick label="Time" value={time} onChange={setTime} options={times} />
        <Pick label="Made from" value={source} onChange={setSource} options={[{ id: "", label: "Any source" }, { id: "api", label: "Your app" }, { id: "playground", label: "Playground" }]} />
        {(keys.data?.length ?? 0) > 0 && <Pick label="API key" value={keyId} onChange={setKeyId} options={[{ id: "", label: "Any key" }, ...keys.data!.map((key) => ({ id: key.id, label: key.name }))]} />}
        {filtered && <Button variant="ghost" className="h-9 rounded-lg px-2.5 text-muted-foreground" onClick={() => { setTyped(""); for (const clear of [setStatus, setSource, setKeyId, setTime, setWords]) clear(null); }}><X strokeWidth={1.75} />Clear</Button>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain border-t border-border bg-white pb-20" aria-busy={busy === "first"}>
        {error && <div className="p-4 sm:px-8"><Problem retry={() => void load()}>{error}</Problem></div>}
        {!rows ? !error && <div className="p-4 sm:px-8"><Waiting rows={4} /></div> : !rows.length && !error ? (
          <Empty bare title={filtered ? "No request matches that" : "No requests yet"} action={!filtered && <Button asChild className="h-9 rounded-lg"><ConsoleLink href="/developers/start">Make a request</ConsoleLink></Button>}>
            {filtered ? "Try a wider time or fewer filters." : "Requests show up here a few seconds after your app or the playground makes them."}
          </Empty>
        ) : (
          <table className="w-full min-w-[56rem] text-left text-sm" aria-label="Requests">
            <thead className="sticky top-0 z-[1] bg-white text-xs text-muted-foreground shadow-[inset_0_-1px_0_hsl(var(--border))]">
              <tr>{["Time", "Status", "Request", "Model", "Tokens", "Took", "Cost", "Key"].map((name, i) => <th key={name} scope="col" className={cn("whitespace-nowrap px-3 py-2.5 font-normal first:pl-4 last:pr-4 sm:first:pl-8 sm:last:pr-8", i > 3 && i < 7 && "text-right")}>{name}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const tokens = tokensOf(row);
                return (
                  <tr key={row.id} tabIndex={0} aria-label={`${row.method} ${row.path}, ${row.statusCode}`} aria-selected={open === row.requestId}
                    onClick={() => setOpen(row.requestId)} onKeyDown={(event) => { if (event.key === "Enter") setOpen(row.requestId); }}
                    className={cn("cursor-pointer border-b border-border transition-colors hover:bg-accent/50 focus-visible:bg-accent/60 focus-visible:outline-none [&>td]:px-3 [&>td]:py-2.5 [&>td:first-child]:pl-4 [&>td:last-child]:pr-4 sm:[&>td:first-child]:pl-8 sm:[&>td:last-child]:pr-8", open === row.requestId && "bg-accent/60")}>
                    <td className="whitespace-nowrap text-xs text-muted-foreground"><time dateTime={row.createdAt} title={when(row.createdAt)}>{clock(row.createdAt)}</time></td>
                    <td><Code value={row.statusCode} /></td>
                    <td className="max-w-[22rem]"><span className="block truncate font-mono text-xs" title={row.path}><span className="text-muted-foreground">{row.method}</span> {shortPath(row.path)}</span>
                      {row.errorMessage && <span className="mt-0.5 block truncate text-xs text-muted-foreground" title={row.errorMessage}>{row.errorMessage}</span>}</td>
                    <td className="max-w-[12rem] truncate text-xs text-muted-foreground">{modelOf(row) || "–"}</td>
                    <td className="text-right text-xs tabular-nums text-muted-foreground">{tokens ? compact(tokens) : "–"}</td>
                    <td className="whitespace-nowrap text-right text-xs tabular-nums">{duration(row.durationMs)}</td>
                    <td className="whitespace-nowrap text-right text-xs tabular-nums">{costOf(row) || "–"}</td>
                    <td className="max-w-[10rem] truncate text-xs text-muted-foreground">{row.source === "playground" ? "Playground" : row.keyName ?? "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {next && <div className="flex justify-center p-4"><Button variant="outline" className="h-9 rounded-lg bg-white" disabled={busy === "more"} onClick={() => void load(next)}>{busy === "more" && <Loader2 className="animate-spin" />}Load older requests</Button></div>}
      </div>
      <Drawer wide open={Boolean(open)} onOpenChange={(value) => { if (!value) setOpen(null); }} title="Request">
        {open && <Detail key={open} project={project} requestId={open} known={selected} />}
      </Drawer>
    </Page>
  );
}

function clock(value: string) {
  const at = new Date(value);
  const today = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", ...(today ? {} : { day: "numeric", month: "short" }) });
}

/** What usually fixes each kind of failure, where to do it and what explains it. The first match wins. */
const help: { when: (row: LogRow) => boolean; text: string; href?: string; docs: DocsTopic }[] = [
  { when: (row) => row.errorType === "person_out_of_credits", text: "This person has none of your app's credits left. Give them more, or change what they start with and how it refills.", href: "/developers/credits", docs: "appCreditsOut" },
  { when: (row) => /budget/.test(row.errorType ?? ""), text: "The project reached its monthly budget. Raise it on the limits page.", href: "/developers/limits", docs: "budget" },
  { when: (row) => row.errorType === "insufficient_credits" || row.statusCode === 402, text: "The balance could not cover this request. Add money to carry on.", href: "/developers/billing", docs: "billing" },
  { when: (row) => row.statusCode === 429, text: "Too many requests at once. Wait for the time in the Retry-After header, then try again. The SDK does this for you.", href: "/developers/limits", docs: "refused" },
  { when: (row) => row.statusCode === 401, text: "The key was missing, revoked or expired. Check that your app sends it as a Bearer token.", href: "/developers/keys", docs: "keys" },
  { when: (row) => row.statusCode === 403, text: "The key does not have the permission this call needs. Create a key with that permission.", href: "/developers/keys", docs: "keyAccess" },
  { when: (row) => row.statusCode === 404, text: "Nothing exists at this address, or the ID belongs to another project.", docs: "errors" },
  { when: (row) => row.statusCode >= 500, text: "Something failed on our side or at the model provider. It is safe to try again.", docs: "retries" },
  { when: () => true, text: "The request was not in the shape the endpoint expects. The message above names the part to fix.", docs: "errors" },
];

const places: Record<string, string> = { "/developers/credits": "Open app credits", "/developers/limits": "Open limits", "/developers/billing": "Open billing", "/developers/keys": "Open API keys" };

function Detail({ project, requestId, known }: { project: Project; requestId: string; known?: LogRow }) {
  const found = useLoad<LogRow>(known ? null : `/api/developers/logs?projectId=${project.id}&workspaceId=${project.workspaceId}&requestId=${encodeURIComponent(requestId)}`);
  const row = known ?? found.data;
  if (!row) return found.error ? <Problem retry={found.reload}>{found.error}</Problem> : <Waiting rows={3} />;
  const advice = row.statusCode >= 400 ? help.find((item) => item.when(row)) : undefined;
  const first = row.firstByteMs ?? row.durationMs;
  return (
    <div className="space-y-6">
      <div>
        <p className="flex items-start gap-2"><span className="break-all font-mono text-sm"><span className="text-muted-foreground">{row.method}</span> {row.path}</span></p>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"><Code value={row.statusCode} /><time dateTime={row.createdAt}>{when(row.createdAt)}</time><span>{ago(row.createdAt)}</span></p>
      </div>
      {row.statusCode >= 400 && (
        <div className="rounded-xl border border-border bg-muted/50 p-4 text-sm leading-6">
          <p className="font-medium">{row.errorMessage ?? "This request failed."}</p>
          {row.errorType && <p className="mt-0.5 font-mono text-xs text-muted-foreground">{row.errorType}</p>}
          {advice && <>
            <p className="mt-2 text-muted-foreground">{advice.text}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-4">{advice.href && <ConsoleLink href={advice.href} className="font-medium underline underline-offset-4">{places[advice.href]}</ConsoleLink>}<DocsLink to={advice.docs} /></p>
          </>}
        </div>
      )}
      <Facts title="Timing">
        <div aria-hidden className="mb-2 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
          <span className="rounded-full bg-[#257de0] dark:bg-[#338ced]" style={{ flexGrow: Math.max(first, 1) }} />
          {row.durationMs > first && <span className="rounded-full bg-[#257de0]/35 dark:bg-[#338ced]/40" style={{ flexGrow: row.durationMs - first }} />}
        </div>
        <Fact name="Response started">{duration(first)}</Fact>
        <Fact name="Finished">{duration(row.durationMs)}</Fact>
        {row.responseBytes ? <Fact name="Size">{bytes(row.responseBytes)}</Fact> : null}
      </Facts>
      {row.calls.map((call, i) => (
        <Facts key={i} title={row.calls.length > 1 ? `${serviceName(call.service)}, step ${i + 1}` : serviceName(call.service)}>
          {call.model && <Fact name="Model">{call.model}</Fact>}
          {call.inputTokens > 0 && <Fact name="Input">{call.inputTokens.toLocaleString("en-US")} tokens{call.cachedTokens > 0 && <span className="text-muted-foreground">, {call.cachedTokens.toLocaleString("en-US")} cached</span>}</Fact>}
          {call.outputTokens > 0 && <Fact name="Output">{call.outputTokens.toLocaleString("en-US")} tokens</Fact>}
          <Fact name="Cost">{costOf({ ...row, calls: [call] }) || "Free"}</Fact>
          {call.agentId && <Fact name="Agent"><Id value={call.agentId} /></Fact>}
          {call.endUser && <Fact name="Person"><Id value={call.endUser} /></Fact>}
        </Facts>
      ))}
      <Facts title="Identity">
        <Fact name="Request ID"><Id value={row.requestId} /></Fact>
        <Fact name="Key">{row.source === "playground" ? <Tag>Playground</Tag> : <>{row.keyName ?? "Deleted key"} {row.keyPrefix && <code className="text-xs text-muted-foreground">{row.keyPrefix}…</code>}</>}</Fact>
      </Facts>
      <div className="flex justify-end"><CopyButton value={JSON.stringify(row, null, 2)} text="Copy as JSON" /></div>
    </div>
  );
}
const Facts = ({ title, children }: { title: string; children: React.ReactNode }) => <section><h3 className="mb-2 text-sm font-medium">{title}</h3><dl className="text-sm">{children}</dl></section>;
const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => <div className="flex items-center justify-between gap-6 border-t border-border py-2 first-of-type:border-0"><dt className="shrink-0 text-muted-foreground">{name}</dt><dd className="min-w-0 truncate text-right tabular-nums">{children}</dd></div>;
