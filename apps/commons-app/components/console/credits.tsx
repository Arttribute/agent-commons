"use client";

import { useEffect, useState } from "react";
import { Coins, Loader2, Minus, Plus, Search } from "lucide-react";
import type { AppCreditKind, AppCreditPlan, AppPeople, AppPerson, AppPersonDetail } from "@agent-commons/sdk";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Nothing, Problem, Segmented, Stat, send, useLoad } from "@/components/developers/kit";
import { useConsole, useParam } from "./context";
import { Pick } from "./pick";
import { Drawer, Empty, Field, Gate, Id, Page, Status, Table, Waiting, ago, useAction } from "./ui";

const kinds: { id: AppCreditKind; label: string; unit: string }[] = [
  { id: "answer", label: "Answer", unit: "each" },
  { id: "image", label: "Picture", unit: "each" },
  { id: "video", label: "Video", unit: "each" },
  { id: "music", label: "Music", unit: "each" },
  { id: "speech", label: "Reading aloud", unit: "each" },
  { id: "transcription", label: "Listening to a recording", unit: "each" },
  { id: "live", label: "Live call", unit: "a minute" },
  { id: "search", label: "Web search", unit: "each" },
  { id: "decisions", label: "Check", unit: "each" },
];
const every = [
  { id: "", label: "Never" },
  { id: "day", label: "Every day" },
  { id: "week", label: "Every week" },
  { id: "month", label: "Every month" },
] as const;
const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** "1 star", but "20 stars". */
const count = (value: number, name: string) => `${number(value)} ${value === 1 && /[^s]s$/.test(name) ? name.slice(0, -1) : name}`;
const soon = (value: string) => new Date(value).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const kindName: Record<string, string> = { start: "To start with", refill: "Refill", expired: "Unused, not carried over", given: "Given", taken: "Taken back" };

export function AppCredits() {
  const { project } = useConsole();
  return project
    ? <Credits key={project.id} projectId={project.id} />
    : <Page title="App credits" docs="appCredits"><Gate>{null}</Gate></Page>;
}

function Credits({ projectId }: { projectId: string }) {
  const { can } = useConsole();
  const manage = can("limits.manage");
  const base = `projectId=${encodeURIComponent(projectId)}`;
  const { data: plan, setData, error, loading, reload } = useLoad<AppCreditPlan>(`/api/developers/credits?${base}`);
  const [editing, setEditing] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { if (loading) setReady(true); }, [loading]);
  const waiting = !plan && !error && (loading || !ready);

  return (
    <Page title="App credits" docs="appCredits" hint="Credits you give the people who use this app. You decide what they are called, what they buy and when they refill. What you pay Agent Commons does not change."
      actions={manage && plan && <Button className="h-9 rounded-lg" onClick={() => setEditing(true)}>Change credits</Button>}>
      <Gate>
        {error ? <Problem retry={reload}>{error}</Problem> : waiting ? <Waiting /> : plan ? (
          <>
            <Summary plan={plan} />
            <People base={base} plan={plan} manage={manage} />
          </>
        ) : (
          <Empty icon={Coins} title="Give people their own credits" docs="appCredits"
            action={manage && <Button className="h-9 rounded-lg" onClick={() => setEditing(true)}>Set up credits</Button>}>
            Decide what everyone starts with, how it refills and what each thing costs. When someone runs out, their calls stop until they have more. Nothing changes for your app until you set this up.
          </Empty>
        )}
      </Gate>
      {editing && <PlanForm base={base} plan={plan} onClose={() => setEditing(false)} onSaved={setData} />}
    </Page>
  );
}

function Summary({ plan }: { plan: AppCreditPlan }) {
  const own = kinds.filter((kind) => plan.prices[kind.id] !== undefined);
  const { refill } = plan;
  return (
    <>
      {!plan.active && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Credits are off. Nothing is counted and no call is stopped.</div>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Everyone starts with" value={count(plan.start, plan.name)} note="once, and they never expire" />
        <Stat label="Refill" value={refill ? `${number(refill.amount)} every ${refill.every}` : "None"}
          note={refill ? (refill.carry ? `up to ${number(refill.carry)} unused carry over` : "unused ones do not carry over") : "people keep what they have"} />
        <Stat label={own[0] ? `${own[0].label} costs` : "Price"}
          value={own[0] ? `${count(plan.prices[own[0].id]!, plan.name)}${own[0].unit === "each" ? "" : ` ${own[0].unit}`}` : "By use"}
          note={own.length > 1 ? own.slice(1, 4).map((kind) => `${kind.label} ${number(plan.prices[kind.id]!)}`).join(" · ") : `${count(plan.perDollar, plan.name)} for a dollar of use`} />
      </div>
    </>
  );
}

// ── People ───────────────────────────────────────────────────────────────────

function People({ base, plan, manage }: { base: string; plan: AppCreditPlan; manage: boolean }) {
  const [open, setOpen] = useParam("person");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [more, setMore] = useState<{ people: AppPerson[]; next: string | null } | null>(null);
  const { data, error, reload } = useLoad<AppPeople>(`/api/developers/people?${base}&search=${encodeURIComponent(search)}`);
  const { busy, problem, run } = useAction();
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(typed.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [typed]);
  useEffect(() => setMore(null), [data]);

  const people = [...(data?.people ?? []), ...(more?.people ?? [])];
  const next = more ? more.next : data?.next;
  return (
    <section aria-label="People" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium">People</h2>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            <Input aria-label="Find a person by ID" placeholder="Find an ID" value={typed} onChange={(event) => setTyped(event.target.value)} className="h-9 w-48 rounded-lg bg-white pl-8 text-sm shadow-none" />
          </div>
        </div>
      </div>
      {error ? <Problem retry={reload}>{error}</Problem> : !data ? <Waiting rows={2} /> : !people.length ? (
        <div className="rounded-xl border border-border bg-white shadow-card">
          <Nothing>{search ? "Nobody has an ID that starts like this." : <>Nobody yet. People show up the first time your app calls with <code>commons.forUser(id)</code>.</>}</Nothing>
        </div>
      ) : (
        <Table label="People" min="34rem" head={["Person", { label: "Left", right: true }, { label: "Used in all", right: true }, "Last change", { label: "Open", hide: true }]}>
          {people.map((person) => (
            <tr key={person.id} className="cursor-pointer transition-colors hover:bg-muted/50" onClick={() => setOpen(person.id)}>
              <td><span className="block max-w-64 truncate font-mono text-xs">{person.id}</span></td>
              <td className="text-right tabular-nums">{person.balance > 0 ? number(person.balance) : <Status tone="warn">None left</Status>}</td>
              <td className="text-right tabular-nums text-muted-foreground">{number(person.used)}</td>
              <td className="whitespace-nowrap text-muted-foreground">{ago(person.seenAt)}</td>
              <td className="text-right"><button type="button" className="rounded-md px-2 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={(event) => { event.stopPropagation(); setOpen(person.id); }}>Open<span className="sr-only"> {person.id}</span></button></td>
            </tr>
          ))}
        </Table>
      )}
      {next && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="outline" className="h-9 rounded-lg" disabled={busy} onClick={() => void run(async () => {
            const response = await fetch(`/api/developers/people?${base}&search=${encodeURIComponent(search)}&after=${encodeURIComponent(next)}`, { cache: "no-store" });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error("The next page could not be loaded. Try again.");
            setMore({ people: [...(more?.people ?? []), ...body.data.people], next: body.data.next });
          })}>{busy && <Loader2 className="animate-spin" />}Show more</Button>
          {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
        </div>
      )}
      {open && <PersonDrawer key={open} base={base} id={open} plan={plan} manage={manage} onClose={() => setOpen(null)} onChanged={reload} />}
    </section>
  );
}

function PersonDrawer({ base, id, plan, manage, onClose, onChanged }: {
  base: string; id: string; plan: AppCreditPlan; manage: boolean; onClose: () => void; onChanged: () => void;
}) {
  const url = `/api/developers/people?${base}&person=${encodeURIComponent(id)}`;
  const { data, error, reload } = useLoad<AppPersonDetail>(url);
  return (
    <Drawer open onOpenChange={(next) => !next && onClose()} title="Person" description="Known to Agent Commons only by the ID your app sends." docs="appCreditsUse">
      <Id value={id} className="-mt-1 mb-4" />
      {error ? <Problem retry={reload}>{error}</Problem> : !data ? <Waiting rows={2} /> : (
        <div className="space-y-6">
          <div>
            <p className="text-2xl font-medium tracking-tight tabular-nums">{number(data.balance)} <span className="text-base font-normal text-muted-foreground">{plan.name} left</span></p>
            <p className="mt-1 text-sm text-muted-foreground">
              {data.refillAt && plan.refill ? <>{number(data.refill)} from the refill, {number(data.kept)} to keep. Next refill {soon(data.refillAt)}.</> : <>{number(data.used)} used so far.</>}
            </p>
          </div>
          {manage && <GiveForm url={url} name={plan.name} most={data.balance} onDone={() => { void reload(); onChanged(); }} />}
          {data.days.length > 0 && (
            <History title="Used" rows={data.days.map((row) => ({ key: row.day, label: new Date(`${row.day}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" }), note: `${number(row.calls)} ${row.calls === 1 ? "call" : "calls"}`, amount: -row.used }))} />
          )}
          {data.history.length > 0 && (
            <History title="Added and taken" rows={data.history.map((row, index) => ({ key: String(index), label: row.note || kindName[row.kind], note: ago(row.at), amount: row.amount }))} />
          )}
        </div>
      )}
    </Drawer>
  );
}

function History({ title, rows }: { title: string; rows: { key: string; label: string; note: string; amount: number }[] }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-medium">{title}</h3>
      <ul className="divide-y divide-border text-sm">
        {rows.map((row) => (
          <li key={row.key} className="flex items-baseline justify-between gap-4 py-2">
            <span className="min-w-0"><span className="block truncate">{row.label}</span><span className="text-xs text-muted-foreground">{row.note}</span></span>
            <span className="shrink-0 tabular-nums">{row.amount > 0 ? "+" : row.amount < 0 ? "−" : ""}{number(Math.abs(row.amount))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GiveForm({ url, name, most, onDone }: { url: string; name: string; most: number; onDone: () => void }) {
  const [way, setWay] = useState<"give" | "take">("give");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [said, setSaid] = useState("");
  // One key for each change, so pressing again after a lost answer is safe.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const { busy, problem, run, setProblem } = useAction();
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = Number(amount);
    if (!(value > 0)) return setProblem("Enter how many.");
    setSaid("");
    void run(async () => {
      const result = await send(url, "POST", { amount: way === "give" ? value : -value, ...(note.trim() ? { note: note.trim() } : {}), key });
      setSaid(`${way === "give" ? "Gave" : "Took back"} ${number(Math.abs(result.changed))}.`);
      setAmount("");
      setNote("");
      setKey(crypto.randomUUID());
      onDone();
    });
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
      <Segmented label="Give or take" value={way} onChange={(next) => { setWay(next); setSaid(""); }} options={[{ id: "give", label: "Give" }, { id: "take", label: "Take back" }]} />
      <div className="flex gap-2">
        <Input aria-label={`How many ${name}`} placeholder="50" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className="h-9 w-24 rounded-lg bg-white text-sm shadow-none" />
        <Input aria-label="Note" placeholder="Note, such as Holiday pack" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} className="h-9 min-w-0 flex-1 rounded-lg bg-white text-sm shadow-none" />
      </div>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <p role={problem ? "alert" : "status"} className={problem ? "text-sm text-red-700 dark:text-red-300" : "text-sm text-muted-foreground"}>
          {problem ?? (said || (way === "take" ? `They have ${number(most)}.` : ""))}
        </p>
        <Button type="submit" className="h-9 shrink-0 rounded-lg" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : way === "give" ? <Plus strokeWidth={1.75} /> : <Minus strokeWidth={1.75} />}{way === "give" ? "Give" : "Take back"}
        </Button>
      </div>
    </form>
  );
}

// ── The plan ─────────────────────────────────────────────────────────────────

const zones = () => {
  try {
    return (Intl as unknown as { supportedValuesOf: (key: string) => string[] }).supportedValuesOf("timeZone");
  } catch {
    return ["UTC"];
  }
};

function PlanForm({ base, plan, onClose, onSaved }: { base: string; plan: AppCreditPlan | null; onClose: () => void; onSaved: (plan: AppCreditPlan) => void }) {
  const [active, setActive] = useState(plan?.active ?? true);
  const [name, setName] = useState(plan?.name ?? "credits");
  const [start, setStart] = useState(String(plan?.start ?? 20));
  const [period, setPeriod] = useState<"" | "day" | "week" | "month">(plan ? plan.refill?.every ?? "" : "day");
  const [refill, setRefill] = useState(String(plan?.refill?.amount ?? 10));
  const [carry, setCarry] = useState(String(plan?.refill?.carry ?? 0));
  const [zone, setZone] = useState(plan?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC");
  const [perDollar, setPerDollar] = useState(String(plan?.perDollar ?? 100));
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(kinds.map((kind) => [kind.id, plan ? (plan.prices[kind.id] ?? "").toString() : kind.id === "answer" ? "1" : ""])));
  const { busy, problem, run, setProblem } = useAction();
  const unit = name.trim() || "credits";
  const field = "h-9 rounded-lg bg-white text-sm shadow-none";

  function save(event: React.FormEvent) {
    event.preventDefault();
    const bad = (value: string) => value.trim() !== "" && !(Number(value) >= 0);
    const wrong = [["What everyone starts with", start], ["The refill", period ? refill : "0"], ["What carries over", period ? carry : "0"], ["The rate for a dollar", perDollar],
      ...kinds.map((kind) => [kind.label, prices[kind.id]])].find(([, value]) => bad(value!));
    if (wrong) return setProblem(`${wrong[0]} takes a number, 0 or more.`);
    if (period && !(Number(refill) > 0)) return setProblem("Enter how many a refill gives.");
    void run(async () => {
      onSaved(await send(`/api/developers/credits?${base}`, "PUT", {
        active, name: unit, start: Number(start || 0), perDollar: Number(perDollar || 0), timezone: zone,
        refill: period ? { amount: Number(refill), every: period, carry: Number(carry || 0) } : null,
        prices: Object.fromEntries(kinds.filter((kind) => prices[kind.id].trim() !== "").map((kind) => [kind.id, Number(prices[kind.id])])),
      }));
      onClose();
    });
  }

  return (
    <Drawer open wide onOpenChange={(next) => !next && !busy && onClose()} title={plan ? "Change credits" : "Set up credits"} docs="appCreditsSetup"
      footer={<>
        {problem && <p role="alert" className="mr-auto text-sm text-red-700 dark:text-red-300">{problem}</p>}
        <Button type="button" variant="ghost" className="h-9 rounded-lg" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" form="app-credits" className="h-9 rounded-lg" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{plan ? "Save" : "Turn on"}</Button>
      </>}>
      <form id="app-credits" onSubmit={save} className="space-y-6">
        {plan && (
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>Credits are on<span className="block text-xs text-muted-foreground">When off, nothing is counted and no call is stopped.</span></span>
            <Switch checked={active} onCheckedChange={setActive} />
          </label>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="credit-name" hint="What your app calls them, such as stars or coins."><Input id="credit-name" maxLength={24} value={name} onChange={(event) => setName(event.target.value)} className={field} /></Field>
          <Field label="Everyone starts with" htmlFor="credit-start" hint="Given once, the first time your app names someone. They never expire."><Input id="credit-start" inputMode="decimal" value={start} onChange={(event) => setStart(event.target.value)} className={field} /></Field>
        </div>
        <fieldset className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Refill" hint="A refill is used before anything someone was given or bought."><Pick label="Refill" value={period} options={every} onChange={setPeriod} className="w-full justify-between" /></Field>
            {period && <Field label={`How many ${unit}`} htmlFor="credit-refill"><Input id="credit-refill" inputMode="decimal" value={refill} onChange={(event) => setRefill(event.target.value)} className={field} /></Field>}
          </div>
          {period && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Unused that carry over" htmlFor="credit-carry" hint="The most that is kept from one refill to the next. 0 starts fresh each time."><Input id="credit-carry" inputMode="decimal" value={carry} onChange={(event) => setCarry(event.target.value)} className={field} /></Field>
              <Field label="Time zone" htmlFor="credit-zone" hint="Refills arrive at midnight here."><Input id="credit-zone" list="credit-zones" value={zone} onChange={(event) => setZone(event.target.value)} className={field} /><datalist id="credit-zones">{zones().map((item) => <option key={item} value={item} />)}</datalist></Field>
            </div>
          )}
        </fieldset>
        <section>
          <h3 className="text-sm font-medium">Prices in {unit}</h3>
          <p className="mb-2 mt-1 text-xs leading-5 text-muted-foreground">Leave one empty to charge it by use. 0 makes it free.</p>
          <ul className="divide-y divide-border">
            {kinds.map((kind) => (
              <li key={kind.id} className="flex items-center justify-between gap-4 py-1.5">
                <label htmlFor={`price-${kind.id}`} className="text-sm">{kind.label}{kind.unit !== "each" && <span className="text-muted-foreground">, {kind.unit}</span>}</label>
                <Input id={`price-${kind.id}`} inputMode="decimal" placeholder="By use" value={prices[kind.id]} onChange={(event) => setPrices({ ...prices, [kind.id]: event.target.value })} className={`${field} w-28 text-right tabular-nums`} />
              </li>
            ))}
          </ul>
        </section>
        <Field label={`${unit[0]!.toUpperCase()}${unit.slice(1)} for a dollar of use`} htmlFor="credit-rate" hint="For everything without a price of its own. With 100, something that costs your app 2 cents takes 2 from the person.">
          <Input id="credit-rate" inputMode="decimal" value={perDollar} onChange={(event) => setPerDollar(event.target.value)} className={`${field} w-28`} />
        </Field>
      </form>
    </Drawer>
  );
}
