"use client";

import { useMemo, useState } from "react";
import { BarChart3, RefreshCw, Table2 } from "lucide-react";
import type { AppReport } from "@agent-commons/sdk";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Loading, Nothing, Panel, Problem, Segmented, Stat, compact, money, useLoad } from "./kit";
import { LimitsView } from "./limits-view";
import { groupOf, groups, refusalName, serviceName } from "./services";
import { StackedColumns, fill } from "./usage-chart";

export const usageViews = [
  { id: "spending", label: "Spending" },
  { id: "people", label: "People" },
  { id: "requests", label: "Requests" },
  { id: "limits", label: "Limits" },
] as const;
export type UsageView = (typeof usageViews)[number]["id"];

const ranges = [
  { id: "1", label: "24 hours" },
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
];

export function UsageTab({ projectId, view, onView, requests }: {
  projectId: string; view: UsageView; onView: (view: UsageView) => void;
  /** The gateway's own request log, which existed before metering. */
  requests: React.ReactNode;
}) {
  const [days, setDays] = useState("30");
  const [turn, setTurn] = useState(0);
  const url = useMemo(() => {
    void turn;
    const to = new Date();
    const from = new Date(to.getTime() - Number(days) * 86_400_000);
    return `/api/developers/app?${new URLSearchParams({ projectId, from: from.toISOString(), to: to.toISOString() })}`;
  }, [projectId, days, turn]);
  const report = useLoad<AppReport>(url);
  const timed = view === "spending" || view === "people";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Usage view" value={view} onChange={onView} options={[...usageViews]} />
        {timed && (
          <div className="flex items-center gap-2">
            <Segmented label="Time range" value={days} onChange={setDays} options={ranges} />
            <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg bg-white" aria-label="Refresh" onClick={() => setTurn((n) => n + 1)}>
              <RefreshCw className={cn(report.loading && "animate-spin")} strokeWidth={1.75} />
            </Button>
          </div>
        )}
      </div>
      {view === "requests" ? requests
        : view === "limits" ? <LimitsView key={projectId} projectId={projectId} />
        : report.error ? <Problem retry={report.reload}>{report.error}</Problem>
        : !report.data ? <Loading />
        : view === "people" ? <People report={report.data} />
        : <Spending report={report.data} />}
    </div>
  );
}

/** Apps pay in dollars from a balance, or in the owner's plan credits before that. */
function spend(row: { priceUsd: number; credits: number }, dollars: boolean) {
  return dollars ? money(row.priceUsd) : `${compact(row.credits)} credits`;
}

function Spending({ report }: { report: AppReport }) {
  const [measure, setMeasure] = useState<"spend" | "calls">("spend");
  const [table, setTable] = useState(false);
  const { totals } = report;
  const dollars = totals.priceUsd > 0 || totals.credits === 0;
  const refused = report.refused.reduce((sum, row) => sum + row.calls, 0);
  const busiest = report.people.daily.reduce((most, row) => Math.max(most, row.people), 0);
  const value = (row: { priceUsd: number; credits: number; calls: number }) =>
    measure === "calls" ? row.calls : dollars ? row.priceUsd : row.credits;
  const format = (amount: number) =>
    measure === "calls" || !dollars ? compact(amount) : amount >= 1_000 ? `$${compact(amount)}` : money(amount);
  const tick = (amount: number) => format(amount).replace(/\.00$/, "");
  const columns = useMemo(
    () => fill(report.from, report.to, report.by, report.series.filter((row) => row.service !== "refused"), value, groupOf),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [report, measure, dollars],
  );
  const lines = useMemo(() => {
    const rows = new Map<string, { service: string; model: string; calls: number; tokens: number; priceUsd: number; credits: number }>();
    for (const row of report.breakdown) {
      const key = `${row.service}\n${row.model}`;
      const line = rows.get(key) ?? { service: row.service, model: row.model, calls: 0, tokens: 0, priceUsd: 0, credits: 0 };
      line.calls += row.calls;
      line.tokens += row.inputTokens + row.outputTokens;
      line.priceUsd += row.priceUsd;
      line.credits += row.credits;
      rows.set(key, line);
    }
    return [...rows.values()];
  }, [report]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Spent" value={spend(totals, dollars)}
          note={dollars && totals.credits > 0 ? `and ${compact(totals.credits)} plan credits` : dollars ? "from your balance" : "from your plan"} />
        <Stat label="Calls" value={compact(totals.calls)} note="answers, speech, pictures and more" />
        <Stat label="Busiest day" value={`${compact(busiest)} ${busiest === 1 ? "person" : "people"}`}
          hint={<>Counted from the ID your app sends for each person. Send it with <code>commons.forUser(id)</code>.</>} />
        <Stat label="Turned away" value={compact(refused)}
          note={report.refused[0] ? refusalName(report.refused[0].reason) : "nothing was refused"}
          hint="Calls refused by a limit, a budget or an empty balance. They cost nothing. The SDK waits and tries again for the short ones." />
      </div>
      <Panel
        title={measure === "spend" ? "Spending" : "Calls"}
        hint={`Shown by ${report.by}, in UTC.`}
        action={
          <div className="flex items-center gap-2">
            <Segmented label="Measure" value={measure} onChange={setMeasure} options={[{ id: "spend", label: "Spending" }, { id: "calls", label: "Calls" }]} />
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-pressed={table} aria-label={table ? "Show as a chart" : "Show as a table"} title={table ? "Show as a chart" : "Show as a table"} onClick={() => setTable(!table)}>
              {table ? <BarChart3 strokeWidth={1.75} /> : <Table2 strokeWidth={1.75} />}
            </Button>
          </div>
        }
      >
        {totals.calls === 0 ? <Nothing>No calls in this time. They show up here a few seconds after your app makes them.</Nothing>
          : table ? <Rows columns={columns} format={format} by={report.by} />
          : <StackedColumns columns={columns} by={report.by} format={format} tick={tick} label={measure === "spend" ? "Spending over time" : "Calls over time"} />}
      </Panel>
      {lines.length > 0 && (
        <Panel title="Where it went" className="pb-2">
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-5 pb-2 font-normal">Service</th>
                  <th scope="col" className="pb-2 pr-4 font-normal">Model</th>
                  <th scope="col" className="pb-2 pr-4 text-right font-normal">Calls</th>
                  <th scope="col" className="pb-2 pr-4 text-right font-normal">Tokens</th>
                  <th scope="col" className="px-5 pb-2 text-right font-normal">Spent</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {lines.map((line) => (
                  <tr key={line.service + line.model} className="border-t border-border">
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <span aria-hidden className={cn("h-2 w-2 rounded-full", groups.find((g) => g.id === groupOf(line.service))!.color)} />
                        {serviceName(line.service)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-muted-foreground">{line.model || "—"}</td>
                    <td className="py-2.5 pr-4 text-right">{compact(line.calls)}</td>
                    <td className="py-2.5 pr-4 text-right text-muted-foreground">{line.tokens ? compact(line.tokens) : "—"}</td>
                    <td className="px-5 py-2.5 text-right">{spend(line, dollars)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {report.refused.length > 0 && (
        <Panel title="Turned away" action={undefined}>
          <ul className="divide-y divide-border text-sm">
            {report.refused.map((row) => (
              <li key={row.reason} className="flex justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                <span>{refusalName(row.reason)}</span><span className="tabular-nums text-muted-foreground">{compact(row.calls)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function Rows({ columns, format, by }: { columns: ReturnType<typeof fill>; format: (n: number) => string; by: "hour" | "day" }) {
  const used = groups.filter((group) => columns.some((column) => column.parts[group.id]));
  const busy = columns.filter((column) => Object.keys(column.parts).length > 0).reverse();
  return (
    <div className="max-h-72 overflow-auto overscroll-contain">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="sticky top-0 bg-white text-xs text-muted-foreground">
          <tr><th scope="col" className="pb-2 font-normal">{by === "hour" ? "Hour" : "Day"}</th>
            {used.map((group) => <th key={group.id} scope="col" className="pb-2 pl-4 text-right font-normal">{group.label}</th>)}</tr>
        </thead>
        <tbody>
          {busy.map((column) => (
            <tr key={column.at} className="border-t border-border">
              <td className="whitespace-nowrap py-2">{new Date(column.at).toLocaleString(undefined, by === "hour"
                ? { weekday: "short", hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", timeZone: "UTC" })}</td>
              {used.map((group) => <td key={group.id} className="py-2 pl-4 text-right">{column.parts[group.id] ? format(column.parts[group.id]!) : "—"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function People({ report }: { report: AppReport }) {
  const { daily, top } = report.people;
  const dollars = report.totals.priceUsd > 0 || report.totals.credits === 0;
  const columns = useMemo(() => {
    const days = new Map(daily.map((row) => [row.day, row.people]));
    return fill(report.from, report.to, "day", [], () => 0, () => "answers").map((column) => {
      const people = days.get(column.at.slice(0, 10)) ?? 0;
      return { ...column, parts: people ? { answers: people } : {} };
    });
  }, [report, daily]);
  if (!top.length)
    return (
      <Panel title="See the people behind your traffic">
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Send an ID of your own with each call. Everyone then gets a fair share of your app&apos;s limits, and you can see how many people use it and who costs the most. Use a random ID. Never send a name or an email address.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-lg bg-stone-950 p-4 font-mono text-xs leading-6 text-stone-100">{`const person = commons.forUser(user.randomId);\n\nawait person.agents.stream({ agentId, messages });`}</pre>
      </Panel>
    );
  return (
    <>
      <Panel title="People each day" hint="Different people your app identified, by UTC day.">
        <StackedColumns columns={columns} by="day" format={compact} label="People each day" />
      </Panel>
      <Panel title="Most active" hint="The 25 people who used the most in this time." className="pb-2">
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[30rem] text-left text-sm tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-5 pb-2 font-normal">Person</th>
                <th scope="col" className="pb-2 pr-4 text-right font-normal">Days</th>
                <th scope="col" className="pb-2 pr-4 text-right font-normal">Calls</th>
                <th scope="col" className="px-5 pb-2 text-right font-normal">Spent</th>
              </tr>
            </thead>
            <tbody>
              {top.map((person) => (
                <tr key={person.id} className="border-t border-border">
                  <td className="max-w-60 truncate px-5 py-2.5 font-mono text-xs">{person.id}</td>
                  <td className="py-2.5 pr-4 text-right text-muted-foreground">{person.days}</td>
                  <td className="py-2.5 pr-4 text-right">{compact(person.calls)}</td>
                  <td className="px-5 py-2.5 text-right">{spend(person, dollars)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
