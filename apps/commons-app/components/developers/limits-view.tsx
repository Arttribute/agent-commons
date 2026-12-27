"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { AppCapacity, AppLimits, AppReport } from "@agent-commons/sdk";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InfoHint } from "@/components/ui/info-hint";
import type { DocsTopic } from "@/lib/docs";
import { ConsoleLink } from "@/components/console/context";
import { Loading, Panel, Problem, compact, money, send, useLoad } from "./kit";

const fields: { id: keyof AppLimits; label: string; hint: string }[] = [
  { id: "answersAtOnce", label: "Answers at once", hint: "How many model answers and agent runs your app may have in progress at the same moment. Someone who is reading or typing does not count. In a short burst, a new answer waits up to five seconds for a place." },
  { id: "requestsPerMinute", label: "Requests a minute", hint: "Every call your app makes to Agent Commons counts as one: an answer, a check, a picture, a file. One question can take more than one call." },
  { id: "userAnswersAtOnce", label: "Answers at once for one person", hint: "Keeps one person, or a script pretending to be one, from using up your app's share." },
  { id: "userRequestsPerMinute", label: "Requests a minute for one person", hint: "Stops one person from sending calls faster than anyone could need. It applies when your app sends an ID for each person." },
];

export function LimitsView({ projectId, readOnly = false }: { projectId: string; readOnly?: boolean }) {
  const url = `/api/developers/app?projectId=${encodeURIComponent(projectId)}`;
  // Kept fresh so the "right now" meters move while a launch is going on.
  const report = useLoad<AppReport>(url, 10_000);
  if (!report.data) return report.error ? <Problem retry={report.reload}>{report.error}</Problem> : <Loading rows={2} />;
  const { capacity, totals } = report.data;
  const stretched = (name: "answersAtOnce" | "requestsPerMinute", now: number) =>
    now > capacity.limits[name] ? `Past your limit, using spare room up to ${compact(capacity.burst?.[name] ?? now)}` : undefined;
  return (
    <>
      <Panel title="Right now" docs="limitMeaning" hint="How much of your limits this app is using. Refreshes every ten seconds.">
        <div className="grid gap-6 sm:grid-cols-2">
          <Meter label="Answers being written" value={capacity.now.answers} of={capacity.limits.answersAtOnce}
            note={capacity.now.waiting ? `${compact(capacity.now.waiting)} waiting their turn` : stretched("answersAtOnce", capacity.now.answers)} />
          <Meter label="Requests this minute" value={capacity.now.requestsThisMinute} of={capacity.limits.requestsPerMinute}
            note={stretched("requestsPerMinute", capacity.now.requestsThisMinute)} />
        </div>
      </Panel>
      <Growth capacity={capacity} />
      <LimitsForm projectId={projectId} capacity={capacity} readOnly={readOnly}
        dollars={totals.priceUsd > 0} onSaved={(next) => report.setData({ ...report.data!, capacity: next })} />
    </>
  );
}

/** How the limits go up by themselves once a balance pays. */
function Growth({ capacity }: { capacity: AppCapacity }) {
  const { grows, burst, limits } = capacity;
  const next = grows?.next;
  const whole = (value: number) => value.toLocaleString("en-US");
  return (
    <Panel title="Room to grow" docs="growth" hint="Limits rise by themselves with what you have paid in. They never fall while your balance pays.">
      <div className="space-y-3 text-sm leading-6">
        {next ? (
          <div>
            <p>Next: <span className="font-medium">{whole(next.answersAtOnce)} answers at once</span> and <span className="font-medium">{whole(next.requestsPerMinute)} requests a minute</span>, when you have paid in {money(next.paidUsd)}.</p>
            <div role="meter" aria-label="Paid in" aria-valuemin={0} aria-valuemax={next.paidUsd} aria-valuenow={grows.paidUsd} className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${Math.min(100, (grows.paidUsd / next.paidUsd) * 100)}%` }} /></div>
            <p className="mt-1.5 text-xs text-muted-foreground">{money(grows.paidUsd)} so far</p>
          </div>
        ) : grows ? <p>You have the highest limits that come by themselves. Contact us before a bigger launch.</p>
          : <p>Pay from a balance and your limits grow by themselves, without a bigger plan. <ConsoleLink href="/developers/billing" className="font-medium underline underline-offset-4">Add money</ConsoleLink></p>}
        {burst && burst.answersAtOnce > limits.answersAtOnce && <p className="text-muted-foreground">In a rush, your app may go up to {whole(burst.answersAtOnce)} answers at once for as long as our servers have room.</p>}
      </div>
    </Panel>
  );
}

function Meter({ label, value, of, note }: { label: string; value: number; of: number; note?: string }) {
  const share = Math.min(1, value / Math.max(1, of));
  const fill = share >= 0.95 ? "bg-red-600" : share >= 0.75 ? "bg-amber-500" : "bg-[#257de0] dark:bg-[#338ced]";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm"><span>{label}</span>
        <span className="tabular-nums text-muted-foreground"><span className="font-medium text-foreground">{compact(value)}</span> of {compact(of)}</span></div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={of} aria-valuenow={value} className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full transition-[width] duration-500 ${fill}`} style={{ width: `${share * 100}%` }} />
      </div>
      <p className="mt-1.5 min-h-4 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

function LimitsForm({ projectId, capacity, dollars, readOnly, onSaved }: {
  readOnly: boolean; projectId: string; capacity: AppCapacity; dollars: boolean; onSaved: (next: AppCapacity) => void;
}) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(({ id }) =>
    [id, capacity.limits[id] === capacity.allowed[id] ? "" : String(capacity.limits[id])])) as Record<keyof AppLimits, string>);
  const [budget, setBudget] = useState(capacity.monthlyBudget === null ? "" : String(capacity.monthlyBudget));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const body: Record<string, number | null> = {};
    for (const { id, label } of fields) {
      const text = values[id].trim();
      const value = text ? Number(text) : null;
      if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= capacity.allowed[id]))
        return setSaid({ ok: false, text: `${label} takes a whole number from 1 to ${capacity.allowed[id].toLocaleString("en-US")}.` });
      body[id] = value;
    }
    const most = budget.trim() ? Number(budget) : null;
    if (most !== null && !(Number.isFinite(most) && most >= 0))
      return setSaid({ ok: false, text: "The monthly budget takes a positive amount." });
    setBusy(true);
    setSaid(null);
    try {
      onSaved(await send(`/api/developers/app?projectId=${encodeURIComponent(projectId)}`, "PUT", { ...body, monthlyBudget: most }));
      setSaid({ ok: true, text: "Saved. It applies within a few seconds." });
    } catch (cause) {
      setSaid({ ok: false, text: cause instanceof Error ? cause.message : "That did not go through. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <Panel title="Limits" docs="limits" hint="Leave a field empty to keep your app's full allowance. Enter less to protect yourself from a bug or an attack.">
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
          {fields.map(({ id, label, hint }) => (
            <Field key={id} id={id} label={label} hint={hint} docs="limitMeaning"
              note={values[id].trim() ? `Up to ${capacity.allowed[id].toLocaleString("en-US")}` : `Now ${capacity.allowed[id].toLocaleString("en-US")}, your app's full allowance`}>
              <Input id={id} disabled={readOnly} inputMode="numeric" className="h-9 rounded-lg" value={values[id]} placeholder="Not set"
                onChange={(event) => setValues({ ...values, [id]: event.target.value })} />
            </Field>
          ))}
          <Field id="budget" label={dollars ? "Monthly budget in dollars" : "Monthly budget"} note={budget.trim() ? "Leave empty for no budget" : "No budget, so only your balance or plan limits it"} docs="budget"
            hint="When this app reaches it, new calls are refused until the first of next month (UTC). It counts dollars when your balance pays, and plan credits before that.">
            <Input id="budget" disabled={readOnly} inputMode="decimal" className="h-9 rounded-lg" value={budget} placeholder="Not set" onChange={(event) => setBudget(event.target.value)} />
          </Field>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {readOnly
            ? <p className="text-sm text-muted-foreground">Owners and admins can change these.</p>
            : <Button type="submit" size="sm" className="rounded-lg" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save limits</Button>}
          <p role="status" className={`text-sm ${said?.ok ? "text-muted-foreground" : "text-red-700 dark:text-red-300"}`}>{said?.text}</p>
        </div>
      </Panel>
    </form>
  );
}

function Field({ id, label, hint, docs, note, children }: { id: string; label: string; hint: string; docs: DocsTopic; note: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-sm"><label htmlFor={id}>{label}</label><InfoHint docs={docs}>{hint}</InfoHint></div>
      {children}
      <p className="mt-1.5 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
