"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Check, Circle } from "lucide-react";
import type { AppReport, DeveloperBalance } from "@agent-commons/sdk";
import { Nothing, Panel, Problem, Segmented, Stat, compact, money, useLoad } from "@/components/developers/kit";
import { StackedColumns } from "@/components/developers/usage-chart";
import { cn } from "@/lib/utils";
import { bucketName, outcomes } from "./charts";
import { ConsoleLink, useConsole, type Project } from "./context";
import { type LogRow, LogLine } from "./log-row";
import { playgrounds } from "./play/kinds";
import { type Range, type Stats, change, errorRate, failed, percent, ranges } from "./stats";
import { Gate, Page, Waiting, duration } from "./ui";

export function Home() {
  const { project } = useConsole();
  const [range, setRange] = useState<Range>("7d");
  return (
    <Page title="Home" docs="quickstart" actions={project && <Segmented label="Time range" value={range} onChange={setRange} options={ranges.filter((item) => item.id !== "1h" && item.id !== "90d")} />}>
      <Gate>{project && <Overview key={project.id} project={project} range={range} />}</Gate>
    </Page>
  );
}

const monthStart = () => `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;

function Overview({ project, range }: { project: Project; range: Range }) {
  const { can, workspace } = useConsole();
  const id = encodeURIComponent(project.id);
  const stats = useLoad<Stats>(`/api/developers/platform/projects/${id}/stats?range=${range}`, 60_000);
  const month = useMemo(monthStart, []);
  const spent = useLoad<AppReport>(`/api/developers/app?projectId=${id}&from=${month}`);
  const logs = useLoad<{ requests: LogRow[] }>(can("logs.read") ? `/api/developers/logs?projectId=${id}&limit=6` : null, 30_000);
  const keys = useLoad<{ status: string }[]>(can("keys.read") ? `/api/developers/platform/projects/${id}/api-keys` : null);
  const balance = useLoad<DeveloperBalance>(can("billing.read") && workspace ? `/api/developers/balance?workspaceId=${workspace.id}` : null);

  if (stats.error && !stats.data) return <Problem retry={stats.reload}>{stats.error}</Problem>;
  if (!stats.data) return <Waiting rows={4} />;
  const { totals, previous, series } = stats.data;
  const period = ranges.find((item) => item.id === range)!.before;
  const by = bucketName(stats.data.bucketSeconds);
  const columns = series.map((point) => ({
    at: point.at,
    parts: { ok: point.requests - point.clientErrors - point.serverErrors, client: point.clientErrors, server: point.serverErrors },
  }));
  const credits = spent.data && spent.data.totals.priceUsd === 0 && spent.data.totals.credits > 0;
  const hasKey = (keys.data ?? []).some((key) => key.status === "active");
  const steps = [
    { done: hasKey, label: "Create an API key", text: "Your app uses it to reach every model and service.", href: "/developers/keys?new=1", show: can("keys.create") },
    { done: totals.requests > 0 || Boolean(logs.data?.requests.length), label: "Make your first request", text: "Copy a working example, or have your coding agent do it.", href: "/developers/start", show: true },
    { done: Boolean(balance.data?.active), label: "Add money to your balance", text: "Pay only for what you use. Until then your plan credits cover it.", href: "/developers/billing", show: can("billing.manage") && (Boolean(balance.data?.active) || Boolean(balance.data)) },
    { done: (workspace?.members ?? 1) > 1, label: workspace?.kind === "personal" ? "Start a team workspace" : "Invite your team", text: "Give each person the role that fits their work.", href: workspace?.kind === "personal" ? "/developers/team" : "/developers/team?invite=1", show: can("members.manage") },
  ].filter((step) => step.show);
  const open = steps.filter((step) => !step.done).length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Requests" value={compact(totals.requests)} note={change(totals.requests, previous.requests, period)} />
        <Stat label="Failed" value={percent(errorRate(totals))} note={totals.requests ? `${compact(failed(totals))} of ${compact(totals.requests)}` : "No requests yet"} docs="errors" hint="Requests that ended with a 4xx or 5xx status." />
        <Stat label="Median response" value={totals.requests ? duration(totals.p50) : "–"} note={totals.requests ? `95% within ${duration(totals.p95)}` : ""} docs="trends" hint="Until the response starts. Long answers keep streaming after that." />
        <Stat label="Spent this month" value={!spent.data ? "–" : credits ? `${compact(spent.data.totals.credits)}` : money(spent.data.totals.priceUsd)}
          note={credits ? "plan credits" : balance.data?.active ? `${money(balance.data.balanceUsd)} left in balance` : ""} />
      </div>
      <div className={cn("grid items-start gap-5", open > 0 && "lg:grid-cols-[minmax(0,1fr)_20rem]")}>
        <Panel title="Requests" action={<More href="/developers/usage">Usage</More>}>
          {totals.requests ? <StackedColumns columns={columns} by={by} series={outcomes} whole format={compact} label="Requests over time" />
            : <Nothing>No requests in this time. They show up here a few seconds after your app makes them.</Nothing>}
        </Panel>
        {open > 0 && (
          <Panel title="Finish setting up" className="pb-2">
            <ol className="-mx-2">
              {steps.map((step) => (
                <li key={step.label}>
                  <ConsoleLink href={step.href} className="flex gap-2.5 rounded-lg px-2 py-2.5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {step.done ? <Check aria-label="Done" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={2} /> : <Circle aria-label="To do" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/60" strokeWidth={1.75} />}
                    <span className="min-w-0"><span className={cn("block text-sm", step.done ? "text-muted-foreground" : "font-medium")}>{step.label}</span>
                      {!step.done && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{step.text}</span>}</span>
                  </ConsoleLink>
                </li>
              ))}
            </ol>
          </Panel>
        )}
      </div>
      {can("logs.read") && (logs.data?.requests.length ?? 0) > 0 && (
        <Panel title="Latest requests" action={<More href="/developers/logs">All logs</More>} className="pb-2">
          <ul className="-mx-5">{logs.data!.requests.map((row) => <li key={row.id} className="border-t border-border"><LogLine row={row} /></li>)}</ul>
        </Panel>
      )}
      {can("playground.run") && (
        <section aria-labelledby="try">
          <h2 id="try" className="mb-3 text-sm font-medium">Try something in the playground</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {playgrounds.map(({ id: kind, title, text, icon: Icon }) => (
              <ConsoleLink key={kind} href={`/developers/play/${kind}`} className="flex gap-3 rounded-xl border border-border bg-white p-4 shadow-card transition-shadow hover:shadow-floating focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-muted-foreground" strokeWidth={1.75} />
                <span className="min-w-0"><span className="block text-sm font-medium">{title}</span><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{text}</span></span>
              </ConsoleLink>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

export const More = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <ConsoleLink href={href} className="inline-flex items-center gap-1 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground">{children}<ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} /></ConsoleLink>
);
