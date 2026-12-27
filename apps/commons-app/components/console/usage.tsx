"use client";

import { useMemo, useState } from "react";
import { BarChart3, Download, RefreshCw, Table2 } from "lucide-react";
import type { AppReport } from "@agent-commons/sdk";
import { Button } from "@/components/ui/button";
import { Loading, Nothing, Panel, Problem, Segmented, Stat, compact, useLoad } from "@/components/developers/kit";
import { StackedColumns, timeName } from "@/components/developers/usage-chart";
import { People, Spending } from "@/components/developers/usage-report";
import { cn } from "@/lib/utils";
import { Lines, bucketName, latencies, outcomes } from "./charts";
import { ConsoleLink, useConsole, useParam } from "./context";
import { Pick } from "./pick";
import { type Range, type Stats, change, errorRate, failed, percent, ranges } from "./stats";
import { Gate, Page, Tabs, ago, duration } from "./ui";

const views = [{ id: "traffic", label: "Traffic" }, { id: "spending", label: "Spending" }, { id: "people", label: "People" }] as const;
type View = (typeof views)[number]["id"];
const days: Record<Exclude<Range, "1h">, number> = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 };

export function Usage() {
  const { project } = useConsole();
  const [asked, setView] = useParam("view", "traffic");
  const view = views.find((item) => item.id === asked)?.id ?? "traffic";
  const [picked, setRange] = useParam("range", view === "traffic" ? "24h" : "30d");
  const [turn, setTurn] = useState(0);
  const choices = view === "traffic" ? ranges : ranges.filter((item) => item.id !== "1h");
  const range = choices.find((item) => item.id === picked)?.id ?? "24h";
  return (
    <Page title="Usage" docs="trends" tabs={<Tabs<View> label="Usage" value={view} items={[...views]} onChange={setView} />}
      actions={project && <>
        <Segmented label="Time range" value={range} onChange={setRange} options={choices} className="hidden md:inline-flex" />
        <Pick label="Time range" value={range} onChange={setRange} options={choices} className="md:hidden" />
        <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg bg-white" aria-label="Refresh" onClick={() => setTurn((n) => n + 1)}><RefreshCw strokeWidth={1.75} /></Button>
      </>}>
      <Gate>
        {project && (view === "traffic"
          ? <Traffic key={project.id} projectId={project.id} range={range} turn={turn} />
          : <Report key={project.id} projectId={project.id} days={days[range as keyof typeof days] ?? 30} view={view} turn={turn} />)}
      </Gate>
    </Page>
  );
}

function Report({ projectId, days: length, view, turn }: { projectId: string; days: number; view: View; turn: number }) {
  const url = useMemo(() => {
    void turn;
    const to = new Date();
    return `/api/developers/app?${new URLSearchParams({ projectId, from: new Date(to.getTime() - length * 86_400_000).toISOString(), to: to.toISOString() })}`;
  }, [projectId, length, turn]);
  const report = useLoad<AppReport>(url);
  if (report.error) return <Problem retry={report.reload}>{report.error}</Problem>;
  if (!report.data) return <Loading />;
  return view === "people" ? <People report={report.data} /> : <Spending report={report.data} />;
}

function Traffic({ projectId, range, turn }: { projectId: string; range: Range; turn: number }) {
  const { can } = useConsole();
  const stats = useLoad<Stats>(`/api/developers/platform/projects/${projectId}/stats?range=${range}&turn=${turn}`, range === "1h" ? 15_000 : 60_000);
  const [table, setTable] = useState(false);
  if (stats.error && !stats.data) return <Problem retry={stats.reload}>{stats.error}</Problem>;
  if (!stats.data) return <Loading />;
  const { totals, previous, series, endpoints, keys, errors, bucketSeconds } = stats.data;
  const by = bucketName(bucketSeconds);
  const period = ranges.find((item) => item.id === range)!.before;
  const minutes = Math.max(1, (Date.now() - Date.parse(stats.data.from)) / 60_000);
  const busiest = Math.max(0, ...series.map((point) => point.requests));
  const columns = series.map((point) => ({ at: point.at, parts: { ok: point.requests - point.clientErrors - point.serverErrors, client: point.clientErrors, server: point.serverErrors } }));
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Requests" value={compact(totals.requests)} note={change(totals.requests, previous.requests, period)} />
        <Stat label="Failed" value={percent(errorRate(totals))} note={failed(totals) ? `${compact(totals.clientErrors)} client, ${compact(totals.serverErrors)} server` : "Nothing failed"}
          docs="errors" hint="Client errors (4xx) are requests your app needs to change. Server errors (5xx) are ours or a model provider's, and are safe to try again." />
        <Stat label="Median response" value={totals.requests ? duration(totals.p50) : "–"} note={totals.requests ? `95% within ${duration(totals.p95)}` : ""} docs="trends" hint="Until the response starts. A streamed answer keeps going after that." />
        <Stat label="Busiest" value={compact(busiest)} note={by === "minute" ? "requests in a minute" : by === "day" ? "requests in a day" : by === "hour" ? "requests in an hour" : "requests in 6 hours"} hint={`On average ${(totals.requests / minutes).toFixed(totals.requests / minutes < 10 ? 2 : 0)} requests a minute.`} />
      </div>
      <Panel title="Requests" hint={by === "day" ? "Shown by day, in UTC." : "Shown in your local time."} action={
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-pressed={table} aria-label={table ? "Show as a chart" : "Show as a table"} title={table ? "Show as a chart" : "Show as a table"} onClick={() => setTable(!table)}>{table ? <BarChart3 strokeWidth={1.75} /> : <Table2 strokeWidth={1.75} />}</Button>}>
        {!totals.requests ? <Nothing>No requests in this time.</Nothing> : table ? (
          <div className="max-h-72 overflow-auto overscroll-contain"><table className="w-full text-left text-sm tabular-nums">
            <thead className="sticky top-0 bg-white text-xs text-muted-foreground"><tr>{["Time", "Requests", "Client errors", "Server errors", "Median", "95th percentile"].map((name, i) => <th key={name} scope="col" className={cn("whitespace-nowrap pb-2 pr-4 font-normal", i && "text-right")}>{name}</th>)}</tr></thead>
            <tbody>{series.filter((point) => point.requests).reverse().map((point) => (
              <tr key={point.at} className="border-t border-border [&>td]:py-2 [&>td]:pr-4"><td className="whitespace-nowrap">{timeName(point.at, by, true)}</td><td className="text-right">{compact(point.requests)}</td><td className="text-right">{point.clientErrors || "–"}</td><td className="text-right">{point.serverErrors || "–"}</td><td className="text-right">{duration(point.p50)}</td><td className="text-right">{duration(point.p95)}</td></tr>
            ))}</tbody></table></div>
        ) : <StackedColumns columns={columns} by={by} series={outcomes} whole format={compact} label="Requests over time" />}
      </Panel>
      {totals.requests > 0 && (
        <Panel title="Response time" docs="trends" hint="Until the response starts. The 95th percentile shows what your slowest requests feel like.">
          <Lines points={series} lines={latencies} by={by} format={duration} label="Response time" />
        </Panel>
      )}
      <Endpoints rows={endpoints} projectId={projectId} range={range} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {errors.length > 0 && (
          <Panel title="Errors" className="pb-2">
            <ul className="-mx-5">{errors.slice(0, 8).map((row) => {
              const inner = <><span className="mt-0.5 font-mono text-xs">{row.statusCode}</span><span className="min-w-0 flex-1"><span className="block truncate">{row.message ?? row.type ?? "No details"}</span><span className="block text-xs text-muted-foreground">Last {ago(row.lastAt).toLowerCase()}</span></span><span className="tabular-nums">{compact(row.requests)}</span></>;
              const look = "flex items-start gap-3 px-5 py-2.5 text-sm";
              return <li key={`${row.statusCode}-${row.type}`} className="border-t border-border">{can("logs.read") ? <ConsoleLink href="/developers/logs" extra={{ status: String(row.statusCode) }} className={cn(look, "hover:bg-accent/50")}>{inner}</ConsoleLink> : <div className={look}>{inner}</div>}</li>;
            })}</ul>
          </Panel>
        )}
        {keys.length > 0 && (
          <Panel title="By key" className="pb-2">
            <ul className="-mx-5">{keys.slice(0, 8).map((row) => (
              <li key={row.keyId ?? "none"} className="flex items-center gap-3 border-t border-border px-5 py-2.5 text-sm">
                <span className="min-w-0 flex-1"><span className="block truncate">{row.kind === "playground" ? "Playground" : row.name ?? "Deleted key"}</span><span className="block text-xs text-muted-foreground">Last used {ago(row.lastAt).toLowerCase()}</span></span>
                {failed(row) > 0 && <span className="text-xs text-muted-foreground">{percent(errorRate(row))} failed</span>}
                <span className="tabular-nums">{compact(row.requests)}</span>
              </li>
            ))}</ul>
          </Panel>
        )}
      </div>
    </>
  );
}

function serviceOf(path: string) {
  if (/\/computer(\/|$)|^\/v1\/compute/.test(path)) return "Computers";
  if (path.startsWith("/v1/agents")) return "Agents";
  if (path.startsWith("/v1/chat")) return "Language models";
  if (path.startsWith("/v1/runtime/media")) return "Images and video";
  if (/^\/v1\/(audio|runtime\/speech)/.test(path)) return "Voice";
  if (path.startsWith("/v1/realtime")) return "Live calls";
  if (path.startsWith("/v1/runtime/decisions")) return "Checks";
  if (path.startsWith("/v1/storage")) return "Storage";
  if (path.startsWith("/v1/distribution")) return "Distribution";
  return "Other";
}

function Endpoints({ rows, projectId, range }: { rows: Stats["endpoints"]; projectId: string; range: Range }) {
  const [service, setService] = useState("");
  const services: string[] = Array.from(new Set(rows.map((row) => serviceOf(row.path)))).sort();
  const shown = rows.filter((row) => !service || serviceOf(row.path) === service);
  if (!rows.length) return null;
  function save() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), projectId, range, endpoints: shown }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "project-endpoints.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  return (
    <Panel title="By endpoint" className="pb-2" action={<div className="flex items-center gap-2">
      {services.length > 1 && <Pick label="Service" value={services.includes(service) ? service : ""} onChange={setService} options={[{ id: "", label: "All services" }, ...services.map((name) => ({ id: name, label: name }))]} className="h-8 text-xs" />}
      <Button variant="outline" size="sm" className="h-8 rounded-lg bg-white text-xs" onClick={save}><Download strokeWidth={1.75} />Save JSON</Button>
    </div>}>
      <div className="-mx-5 overflow-x-auto"><table className="w-full min-w-[38rem] text-left text-sm tabular-nums">
        <thead className="text-xs text-muted-foreground"><tr>{["Endpoint", "Requests", "Failed", "Median", "95th percentile"].map((name, i) => <th key={name} scope="col" className={cn("whitespace-nowrap px-5 pb-2 font-normal", i && "text-right")}>{name}</th>)}</tr></thead>
        <tbody>{shown.map((row) => (
          <tr key={`${row.method} ${row.path}`} className="border-t border-border [&>td]:px-5 [&>td]:py-2.5">
            <td className="max-w-[24rem] truncate font-mono text-xs" title={row.path}><span className="text-muted-foreground">{row.method}</span> {row.path}</td>
            <td className="text-right">{compact(row.requests)}</td><td className="text-right">{failed(row) ? percent(errorRate(row)) : <span className="text-muted-foreground">0%</span>}</td>
            <td className="text-right">{duration(row.p50)}</td><td className="text-right">{duration(row.p95)}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </Panel>
  );
}
