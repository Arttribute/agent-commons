"use client";

import { ConsoleLink } from "@/components/console/context";
import { Confirm, Drawer, Field, useAction } from "@/components/console/ui";
import { kindOf, priceLine } from "@/components/console/models/kinds";
import { Pick } from "@/components/console/pick";
import { useEffect, useMemo, useState } from "react";
import { CreditCard, Download, Loader2, Plus, Search } from "lucide-react";
import type { AppUsageReport, AppUsageTotals, AutoTopup, BillingCatalog, DeveloperBalance } from "@agent-commons/sdk";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { volumeText, type Catalog, type CatalogModel } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { Loading, Nothing, Panel, Problem, Segmented, compact, money, rate, send, useLoad } from "./kit";

type Spend = AppUsageReport & { projects: ({ projectId: string } & AppUsageTotals)[] };

type App = { id: string; name: string; environment: string };

const amounts = [10, 25, 50, 100, 500];

/** A workspace's money. Everything here is asked for that workspace by ID. */
export function Balance({ projects, topup, workspaceId, team = false, readOnly = false }: {
  projects: App[]; topup: string | null; workspaceId: string; readOnly?: boolean;
  /** A team has no personal plan to fall back on. */
  team?: boolean;
}) {
  const account = `workspaceId=${encodeURIComponent(workspaceId)}`;
  // Right after a payment, look again until Stripe's message has arrived.
  const [until] = useState(() => (topup === "success" ? Date.now() + 60_000 : 0));
  const balance = useLoad<DeveloperBalance>(`/api/developers/balance?${account}`, until > Date.now() ? 3_000 : 60_000);
  const from = useMemo(() => `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`, []);
  const spend = useLoad<Spend>(`/api/developers/spend?${new URLSearchParams({ from, workspaceId })}`);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<"card" | "receipts" | null>(null);

  if (!balance.data) return balance.error ? <Problem retry={balance.reload}>{balance.error}</Problem> : <Loading rows={2} />;
  const { data } = balance;
  const name = (id: string) => {
    const app = projects.find((project) => project.id === id);
    return app ? `${app.name} · ${app.environment}` : id;
  };
  const apps = spend.data?.projects.filter((app) => app.priceUsd > 0 || app.credits > 0) ?? [];
  const most = Math.max(0.000001, ...apps.map((app) => app.priceUsd));

  return (
    <>
      {topup === "success" && <Note>Thank you. Your payment went through and the money shows up here within a minute.</Note>}
      {topup === "cancelled" && <Note>The payment was cancelled and nothing was charged.</Note>}
      {data.autoTopup.stopped && (
        <Problem>{data.autoTopup.stopped}, so automatic top-ups are paused. Add money with automatic top-up on to save a card that works.</Problem>
      )}
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">Developer balance
            <InfoHint docs="whoPays">Pays for everything {team ? "this team's projects" : "your projects"} use, at the prices listed here.{!team && " It is separate from your plan credits, which stay for you and your own agents."}</InfoHint></p>
          <p className="mt-2 text-5xl font-medium tracking-tight">{money(data.balanceUsd)}</p>
          <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
            {data.active
              ? `${money(data.monthUsd)} spent this month.${data.balanceUsd - data.availableUsd >= 0.01 ? ` ${money(data.balanceUsd - data.availableUsd)} is set aside for calls in progress, and what they do not use comes back.` : ""}`
              : team ? "Add money so this team's projects can run. You pay only for what you use. There is no subscription."
              : "Your projects use your plan credits for now. Add money and they pay from this balance instead, at pay-as-you-go prices. There is no subscription."}
          </p>
          <Button className="mt-5 h-9 rounded-lg" disabled={readOnly} onClick={() => setAdding(true)}><Plus strokeWidth={1.75} />Add money</Button>
        </Panel>
        <Panel title="Automatic top-up" docs="topup" hint="Adds money when your balance runs low, so your projects never stop. It is off until you switch it on."
          action={data.card && !readOnly ? <Button variant="ghost" size="sm" className="h-8 rounded-lg" onClick={() => setEditing(true)}>Change</Button> : undefined}>
          {data.autoTopup.enabled ? (
            <dl className="space-y-2.5 text-sm">
              <Line name="Adds">{money(data.autoTopup.amountUsd)}</Line>
              <Line name="When below">{money(data.autoTopup.belowUsd)}</Line>
              <Line name="Used this month">{money(data.autoTopup.usedThisMonthUsd)} of {money(data.autoTopup.monthlyUsd)}</Line>
            </dl>
          ) : (
            <p className="text-sm leading-6 text-muted-foreground">{data.card
              ? "Off. Your card is saved, so you can switch it on at any time."
              : "Off. Switch it on when you add money, and set the most it may charge in a month."}</p>
          )}
          {(data.card || data.receiptsTo) && (
            <dl className="mt-4 space-y-1 border-t border-border pt-3 text-sm">
              {data.card && <Line name="Card"><span className="capitalize">{data.card.brand ?? "Card"}</span> ending {data.card.last4}{!readOnly && <Small onClick={() => setAsking("card")} label="Remove card">Remove</Small>}</Line>}
              {data.receiptsTo && <Line name="Receipts"><span className="break-all">{data.receiptsTo}</span>{!readOnly && <Small onClick={() => setAsking("receipts")} label="Change who gets receipts">Change</Small>}</Line>}
            </dl>
          )}
        </Panel>
      </div>

      <Panel title="This month by project" action={<Statement account={account} />}>
        {spend.error ? <Problem retry={spend.reload}>{spend.error}</Problem>
          : !spend.data ? <div className="h-16 animate-pulse rounded-lg bg-muted" />
          : !apps.length ? <Nothing>Nothing spent yet this month.</Nothing>
          : <ul className="space-y-3.5">
              {apps.map((app) => (
                <li key={app.projectId} className="grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-4 text-sm">
                  <span className="truncate" title={app.projectId}>{name(app.projectId)}</span>
                  <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${(app.priceUsd / most) * 100}%` }} /></span>
                  <span className="text-right tabular-nums">{app.priceUsd > 0 ? money(app.priceUsd) : `${compact(app.credits)} credits`}</span>
                </li>
              ))}
            </ul>}
      </Panel>

      <Panel title="Payments" className={data.charges.length ? "pb-2" : undefined}>
        {!data.charges.length ? <Nothing>No payments yet.</Nothing> : (
          <ul className="divide-y divide-border text-sm">
            {data.charges.map((charge) => (
              <li key={charge.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2.5">
                <span>{charge.kind === "auto" ? "Automatic top-up" : "Added money"}
                  <span className="ml-2 text-xs text-muted-foreground">{new Date(charge.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</span></span>
                <span className="tabular-nums">{charge.status === "failed"
                  ? <span className="text-red-700 dark:text-red-300">Not charged. {charge.error}</span> : money(charge.amountUsd)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <AddMoney account={account} open={adding} onOpenChange={setAdding} balance={data} />
      <AutoSettings account={account} key={String(editing)} open={editing} onOpenChange={setEditing} balance={data} onSaved={balance.setData} />
      <Confirm open={asking === "card"} onOpenChange={(open) => { if (!open) setAsking(null); }} title={`Remove the card ending ${data.card?.last4 ?? ""}?`} action="Remove card"
        onConfirm={async () => balance.setData(await send(`/api/developers/balance?${account}`, "DELETE"))}>
        {data.autoTopup.enabled ? "Automatic top-ups stop. " : ""}It can no longer be charged for this workspace. Your balance stays as it is, and you can add a card again when you add money.
      </Confirm>
      <Receipts account={account} open={asking === "receipts"} onOpenChange={(open) => { if (!open) setAsking(null); }} email={data.receiptsTo ?? ""} onSaved={balance.setData} />
    </>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p role="status" className="clay-panel rounded-xl border border-border bg-white px-4 py-3 text-sm shadow-card">{children}</p>
);
const Line = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{name}</dt><dd className="text-right tabular-nums">{children}</dd></div>
);

const Small = ({ children, label, onClick }: { children: React.ReactNode; label: string; onClick: () => void }) => (
  <button type="button" aria-label={label} onClick={onClick} className="ml-2.5 rounded text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{children}</button>
);

function Receipts({ account, open, onOpenChange, email, onSaved }: { account: string; open: boolean; onOpenChange: (open: boolean) => void; email: string; onSaved: (next: DeveloperBalance) => void }) {
  const { busy, problem, run, clear } = useAction();
  const [value, setValue] = useState(email);
  useEffect(() => { if (open) { setValue(email); clear(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Receipts" description="Stripe sends a receipt for each payment."
      footer={<><Button variant="ghost" className="h-9 rounded-lg" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button form="receipts" type="submit" className="h-9 rounded-lg" disabled={busy || !value.trim()}>{busy && <Loader2 className="animate-spin" />}Save</Button></>}>
      <form id="receipts" onSubmit={(event) => { event.preventDefault(); void run(async () => { onSaved(await send(`/api/developers/balance?${account}`, "PATCH", { email: value.trim() })); onOpenChange(false); }); }}>
        <Field label="Send them to" htmlFor="receipts-email"><Input id="receipts-email" type="email" autoFocus autoComplete="email" className="h-9 rounded-lg" value={value} onChange={(event) => setValue(event.target.value)} /></Field>
        {problem && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{problem}</p>}
      </form>
    </Drawer>
  );
}

function Statement({ account }: { account: string }) {
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => {
    const day = new Date();
    day.setUTCDate(1);
    day.setUTCMonth(day.getUTCMonth() - i);
    return { id: day.toISOString().slice(0, 7), label: day.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }) };
  }), []);
  const [month, setMonth] = useState(months[0].id);
  return (
    <div className="flex items-center gap-2">
      <Pick label="Statement month" value={month} onChange={setMonth} options={months} className="h-8 text-xs" />
      <a href={`/api/developers/statement?month=${month}&${account}`} download
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input px-2.5 text-xs font-medium hover:bg-accent">
        <Download className="h-3.5 w-3.5" strokeWidth={1.75} />Statement</a>
    </div>
  );
}

// ── Adding money ─────────────────────────────────────────────────────────────

type Draft = { belowUsd: string; amountUsd: string; monthlyUsd: string };
const draftOf = (auto: AutoTopup): Draft => ({
  belowUsd: String(auto.belowUsd), amountUsd: String(auto.amountUsd), monthlyUsd: String(auto.monthlyUsd),
});

function read(draft: Draft, limits: DeveloperBalance["limits"]): { value: Omit<AutoTopup, "enabled"> } | { problem: string } {
  const value = { belowUsd: Number(draft.belowUsd), amountUsd: Number(draft.amountUsd), monthlyUsd: Number(draft.monthlyUsd) };
  const whole = (n: number, low: number, high: number) => Number.isInteger(n) && n >= low && n <= high;
  if (!whole(value.belowUsd, 1, 10_000)) return { problem: "Choose when to top up, from $1 to $10,000." };
  if (!whole(value.amountUsd, limits.minUsd, limits.maxUsd)) return { problem: `Choose an amount from $${limits.minUsd} to $${limits.maxUsd.toLocaleString("en-US")}.` };
  if (!whole(value.monthlyUsd, value.amountUsd, 50_000)) return { problem: "The monthly limit must cover at least one top-up, up to $50,000." };
  return { value };
}

function AutoFields({ draft, onChange }: { draft: Draft; onChange: (draft: Draft) => void }) {
  const field = (id: keyof Draft, label: string) => (
    <label className="block text-sm">{label}
      <span className="relative mt-1.5 block"><span aria-hidden className="absolute left-3 top-2 text-sm text-muted-foreground">$</span>
        <Input inputMode="numeric" className="h-9 rounded-lg pl-6" value={draft[id]} onChange={(event) => onChange({ ...draft, [id]: event.target.value })} /></span>
    </label>
  );
  return <div className="grid gap-4 sm:grid-cols-3">{field("belowUsd", "When below")}{field("amountUsd", "Add")}{field("monthlyUsd", "At most a month")}</div>;
}

function Consent({ draft }: { draft: Draft }) {
  return (
    <p className="text-xs leading-5 text-muted-foreground">
      You allow Agent Commons to charge your saved card ${draft.amountUsd || "…"} whenever your balance falls below ${draft.belowUsd || "…"}, up to ${draft.monthlyUsd || "…"} in a calendar month. You can change this or switch it off at any time.
    </p>
  );
}

function AddMoney({ account, open, onOpenChange, balance }: { account: string; open: boolean; onOpenChange: (open: boolean) => void; balance: DeveloperBalance }) {
  const [picked, setPicked] = useState("50");
  const [custom, setCustom] = useState("");
  const [auto, setAuto] = useState(false);
  const [draft, setDraft] = useState(() => draftOf(balance.autoTopup));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const amountUsd = Number(picked === "other" ? custom : picked);
  const { minUsd, maxUsd } = balance.limits;

  async function pay(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!Number.isInteger(amountUsd) || amountUsd < minUsd || amountUsd > maxUsd)
      return setProblem(`Choose a whole amount from $${minUsd} to $${maxUsd.toLocaleString("en-US")}.`);
    const settings = auto ? read(draft, balance.limits) : null;
    if (settings && "problem" in settings) return setProblem(settings.problem);
    setBusy(true);
    setProblem(null);
    try {
      const { url } = await send(`/api/developers/balance?${account}`, "POST", { amountUsd, ...(settings ? { autoTopup: { enabled: true, ...settings.value } } : {}) });
      window.location.assign(url);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "That did not go through. Try again.");
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-xl shadow-floating">
        <DialogHeader>
          <DialogTitle className="text-lg font-medium">Add money</DialogTitle>
          <DialogDescription>You pay on Stripe&apos;s page and come straight back here.</DialogDescription>
        </DialogHeader>
        <form onSubmit={pay} className="space-y-5">
          <div role="radiogroup" aria-label="Amount" className="grid grid-cols-3 gap-2">
            {[...amounts.map(String), "other"].map((id) => (
              <button key={id} type="button" role="radio" aria-checked={picked === id} onClick={() => setPicked(id)}
                className={cn("h-11 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  picked === id ? "border-foreground bg-accent" : "border-input hover:bg-accent")}>{id === "other" ? "Other" : `$${id}`}</button>
            ))}
          </div>
          {picked === "other" && (
            <label className="block text-sm">Amount in dollars
              <Input autoFocus inputMode="numeric" className="mt-1.5 h-9 rounded-lg" value={custom} placeholder={`${minUsd} to ${maxUsd.toLocaleString("en-US")}`} onChange={(event) => setCustom(event.target.value)} />
            </label>
          )}
          <div className="space-y-4 rounded-xl border border-border p-4">
            <label className="flex items-center justify-between gap-4 text-sm font-medium">Top up automatically
              <Switch checked={auto} onCheckedChange={setAuto} aria-label="Top up automatically" /></label>
            {auto && <><AutoFields draft={draft} onChange={setDraft} /><Consent draft={draft} /></>}
          </div>
          {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
          <Button type="submit" className="h-10 w-full rounded-lg" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <CreditCard strokeWidth={1.75} />}
            {amountUsd >= minUsd ? `Pay $${amountUsd.toLocaleString("en-US")}` : "Continue to payment"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AutoSettings({ account, open, onOpenChange, balance, onSaved }: {
  account: string; open: boolean; onOpenChange: (open: boolean) => void; balance: DeveloperBalance; onSaved: (next: DeveloperBalance) => void;
}) {
  const [enabled, setEnabled] = useState(balance.autoTopup.enabled);
  const [draft, setDraft] = useState(() => draftOf(balance.autoTopup));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const settings = read(draft, balance.limits);
    if ("problem" in settings) return setProblem(settings.problem);
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await send(`/api/developers/balance?${account}`, "PUT", { enabled, ...settings.value }));
      onOpenChange(false);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "That did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] rounded-xl shadow-floating">
        <DialogHeader>
          <DialogTitle className="text-lg font-medium">Automatic top-up</DialogTitle>
          <DialogDescription>{balance.card ? `Uses your card ending ${balance.card.last4}. Add money again to change the card.` : "Uses your saved card."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-5">
          <label className="flex items-center justify-between gap-4 text-sm font-medium">Top up automatically
            <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Top up automatically" /></label>
          {enabled && <><AutoFields draft={draft} onChange={setDraft} /><Consent draft={draft} /></>}
          {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
          <Button type="submit" className="h-9 rounded-lg" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Prices ───────────────────────────────────────────────────────────────────

const kinds = [
  { id: "models", label: "Language models" },
  { id: "media", label: "Images, video and audio" },
  { id: "rest", label: "Calls, computers and storage" },
] as const;
const media = ["image", "video", "music", "speech", "transcription"];

export function Prices() {
  const billing = useLoad<BillingCatalog>("/api/billing/catalog");
  const catalog = useLoad<Catalog>("/api/developers/catalog");
  const [kind, setKind] = useState<(typeof kinds)[number]["id"]>("models");
  const [query, setQuery] = useState("");
  const failed = billing.error ?? catalog.error;
  if (failed) return <Problem retry={() => { billing.reload(); catalog.reload(); }}>{failed}</Problem>;
  if (!billing.data || !catalog.data) return <Loading rows={2} />;
  const card = billing.data.developer;
  if (!card) return <Panel><Nothing>Prices are not available here yet.</Nothing></Panel>;
  const words = query.trim().toLowerCase();
  // A model on your own key is billed by its maker, so it has no price here.
  const rows = catalog.data.models.filter((model) => model.access === "ready" && (kind === "models" ? model.kind === "text" : media.includes(model.kind)) &&
    `${model.name} ${model.makerName} ${model.id} ${model.kind}`.toLowerCase().includes(words));
  const head = "sticky top-0 bg-white pb-2 text-xs font-normal text-muted-foreground";
  const name = (model: CatalogModel) => (
    <td className="py-2.5 pr-4"><ConsoleLink href={`/developers/models/${model.id}`} className="underline-offset-4 hover:underline">{model.name}</ConsoleLink>
      <span className="ml-2 text-xs text-muted-foreground max-sm:ml-0 max-sm:block">{model.makerName}{kind === "media" && ` · ${kindOf(model.kind).label}`}</span></td>
  );
  const price = (model: CatalogModel, label: string) => { const found = model.prices.find((item) => item.label === label); return found ? rate(found.usd) : "–"; };
  return (
    <Panel className="flex max-h-[34rem] flex-col">
      <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
        <Segmented label="Price list" value={kind} onChange={setKind} options={[...kinds]} />
        {kind !== "rest" && (
          <label className="relative"><span className="sr-only">Find a model</span>
            <Search aria-hidden className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            <Input className="h-9 w-52 rounded-lg pl-8" value={query} placeholder="Find a model" onChange={(event) => setQuery(event.target.value)} /></label>
        )}
      </div>
      <div className="min-h-0 overflow-auto overscroll-contain">
        {kind === "models" ? (
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Dollars per 1M tokens</caption>
            <thead><tr><th scope="col" className={head}>Per 1M tokens</th>{["Input", "Cached input", "Output"].map((label) => <th key={label} scope="col" className={cn(head, "pl-3 text-right", label === "Cached input" && "max-sm:hidden")}>{label}</th>)}</tr></thead>
            <tbody className="tabular-nums">{rows.map((model) => (
              <tr key={model.id} className="border-t border-border">{name(model)}
                <td className="py-2.5 text-right">{price(model, "Input")}</td><td className="py-2.5 text-right text-muted-foreground max-sm:hidden">{price(model, "Cached input")}</td><td className="py-2.5 text-right">{price(model, "Output")}</td>
              </tr>))}</tbody>
          </table>
        ) : kind === "media" ? (
          <table className="w-full text-left text-sm">
            <thead><tr><th scope="col" className={head}>Model</th><th scope="col" className={cn(head, "text-right")}>Price</th></tr></thead>
            <tbody className="tabular-nums">{rows.map((model) => (
              <tr key={`${model.kind}/${model.id}`} className="border-t border-border">{name(model)}<td className="py-2.5 text-right">{priceLine(model)}</td></tr>))}</tbody>
          </table>
        ) : (
          <dl className="text-sm tabular-nums [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:border-t [&>div]:border-border [&>div]:py-2.5 [&>div:first-child]:border-0">
            <div><dt>Live call</dt><dd>{rate(card.voice.liveCallPerMinute)} per minute</dd></div>
            <div><dt>Transcription</dt><dd>{rate(card.voice.transcriptionPerMinute)} per minute</dd></div>
            <div><dt>Checks and decisions</dt><dd>{rate(card.decisionsPerMillionTokens)} per 1M tokens</dd></div>
            {(["starter", "standard", "performance", "gpu"] as const).map((size) => (
              <div key={size}><dt>{size === "gpu" ? "GPU" : size[0].toUpperCase() + size.slice(1)} computer</dt><dd>{rate(card.computePerHour[size])} per hour</dd></div>
            ))}
            <div><dt>Storage</dt><dd>{rate(card.storagePerGbMonth)} per GB each month, first {card.freeStorageGb} GB free</dd></div>
            <div><dt>Downloads from storage</dt><dd>{rate(card.transferPerGb)} per GB</dd></div>
          </dl>
        )}
        {kind !== "rest" && !rows.length && <Nothing>No model matches that.</Nothing>}
      </div>
      {kind !== "rest" && <p className="shrink-0 border-t border-border pt-3 text-xs leading-5 text-muted-foreground">{volumeText(card.volume)}</p>}
    </Panel>
  );
}

