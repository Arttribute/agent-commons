"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CourseCohort } from "@/lib/course-cohorts";
import { CohortShowcaseEditor } from "./cohort-showcase-editor";

export function CohortManager({
  slug,
  cohorts,
  activeId,
  currency,
}: {
  slug: string;
  cohorts: CourseCohort[];
  activeId?: string;
  currency: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<CourseCohort | null>(null);
  const [adding, setAdding] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [showcase, setShowcase] = useState<CourseCohort["showcase"]>();
  async function save(body: unknown) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/educator/courses/${slug}/cohorts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setAdding(false);
      setEditing(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }
  const input = "w-full rounded-lg border bg-background px-3 py-2";
  return (
    <div className="space-y-5">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Share one curriculum and brand. Keep dates, prices, places, discount
        codes, bookings and receipts separate for each cohort. The featured
        cohort opens from your main registration link.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="space-y-3">
        {cohorts.map((c) => (
          <section key={c.id} className="rounded-xl border p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-medium">
                  {c.title}
                  {activeId === c.id && (
                    <span className="ml-3 text-xs text-muted-foreground">
                      Featured
                    </span>
                  )}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {c.when} · {c.status}
                </p>
                <p className="mt-1 text-sm">
                  {c.currency} {c.price.toLocaleString()} ·{" "}
                  {c.capacity ?? "Unlimited"} places
                </p>
              </div>
              <div className="flex gap-4 text-sm">
                <button
                  disabled={busy}
                  onClick={() => {
                    setEditing(c);
                    setShowcase(c.showcase);
                    setAdding(false);
                  }}
                >
                  Edit
                </button>
                {activeId !== c.id && (
                  <button
                    disabled={busy}
                    onClick={() => save({ action: "activate", id: c.id })}
                  >
                    Feature
                  </button>
                )}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-4 text-sm underline">
              <Link href={`/register/${slug}?cohort=${c.id}`}>
                Registration
              </Link>
              <Link href={`/educator/courses/${slug}/students?cohort=${c.id}`}>
                Participants
              </Link>
              <Link href={`/educator/courses/${slug}/payments?cohort=${c.id}`}>
                Payments & receipts
              </Link>
              {c.showcase?.published && (
                <Link href={`/showcase/${slug}?cohort=${c.id}`}>Showcase</Link>
              )}
            </div>
          </section>
        ))}
      </div>
      {!editing && !adding && (
        <button
          className="rounded-lg bg-foreground px-4 py-2 text-sm text-background"
          onClick={() => {
            setShowcase(undefined);
            setAdding(true);
          }}
        >
          Add cohort
        </button>
      )}
      {(editing || adding) && (
        <form
          key={editing?.id || "new"}
          className="space-y-4 rounded-xl border p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const text = (key: string) => String(data.get(key) || "");
            let accessProgram = editing?.accessProgram || {};
            const code = text("code").trim().toUpperCase();
            if (
              code &&
              (!Number.isFinite(Number(text("percent"))) ||
                Number(text("percent")) <= 0 ||
                Number(text("percent")) > 100)
            ) {
              setError("Enter a discount between 1 and 100 percent.");
              return;
            }
            if (code)
              accessProgram = {
                ...accessProgram,
                discounts: [
                  ...(accessProgram.discounts || []).filter(
                    (c: any) => c.code !== code,
                  ),
                  {
                    id: crypto.randomUUID(),
                    code,
                    label: text("codeLabel"),
                    active: true,
                    amountType: "percent",
                    amount: Number(text("percent")),
                    maxRedemptions: Number(text("uses")) || undefined,
                  },
                ],
              };
            save({
              action: editing ? "update" : "create",
              cohort: {
                ...editing,
                id: text("id"),
                title: text("title"),
                status: text("status"),
                startDate: new Date(text("start")).toISOString(),
                endDate: new Date(text("end")).toISOString(),
                timezone: text("timezone"),
                when: text("when"),
                location: text("location"),
                price: Number(text("price")),
                currency: text("currency"),
                capacity: text("capacity") ? Number(text("capacity")) : null,
                summary: text("summary"),
                terms: text("terms"),
              },
              accessProgram,
              showcase,
            });
          }}
        >
          <h2 className="font-medium">
            {editing ? "Edit cohort" : "New cohort"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              ["id", "Cohort ID", editing?.id, "text"],
              ["title", "Name", editing?.title, "text"],
              [
                "start",
                "Starts (your local time)",
                editing?.startDate ? localTime(editing.startDate) : "",
                "datetime-local",
              ],
              [
                "end",
                "Ends (your local time)",
                editing?.endDate ? localTime(editing.endDate) : "",
                "datetime-local",
              ],
              [
                "timezone",
                "Programme timezone",
                editing?.timezone ||
                  Intl.DateTimeFormat().resolvedOptions().timeZone,
                "text",
              ],
              ["when", "Public dates and times", editing?.when, "text"],
              ["location", "Venue", editing?.location, "text"],
              ["price", "Fee per participant", editing?.price ?? 0, "number"],
              ["currency", "Course currency", currency, "text"],
              [
                "capacity",
                "Places (blank for unlimited)",
                editing?.capacity,
                "number",
              ],
            ].map(([name, label, value, type]) => (
              <label key={String(name)} className="space-y-1 text-sm">
                <span>{label}</span>
                <input
                  className={input}
                  name={String(name)}
                  type={String(type)}
                  step={name === "price" ? "0.01" : undefined}
                  min={
                    type === "number"
                      ? name === "capacity"
                        ? 1
                        : 0
                      : undefined
                  }
                  pattern={
                    name === "id"
                      ? "[a-z0-9][a-z0-9-]{1,62}[a-z0-9]"
                      : undefined
                  }
                  readOnly={name === "currency" || (name === "id" && !!editing)}
                  required={name !== "location" && name !== "capacity"}
                  defaultValue={value ?? ""}
                />
              </label>
            ))}
          </div>
          <label className="block space-y-1 text-sm">
            <span>Status</span>
            <select
              className={input}
              name="status"
              defaultValue={editing?.status || "draft"}
            >
              {["draft", "open", "closed", "completed"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span>Short description</span>
            <textarea
              className={input}
              name="summary"
              defaultValue={editing?.summary}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Booking notes and terms</span>
            <textarea
              className={input}
              name="terms"
              defaultValue={editing?.terms}
            />
          </label>
          <details className="rounded-lg border p-3 text-sm">
            <summary>Add a discount code for this cohort</summary>
            <p className="my-3 text-muted-foreground">
              Leave blank to keep existing codes. A matching code updates its
              rule. Redemption counts are preserved.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                className={input}
                name="code"
                placeholder="Code"
                maxLength={32}
                pattern="[A-Za-z0-9_-]+"
              />
              <input className={input} name="codeLabel" placeholder="Label" />
              <input
                className={input}
                name="percent"
                placeholder="Percent off"
                type="number"
                min="1"
                max="100"
              />
              <input
                className={input}
                name="uses"
                placeholder="Maximum bookings"
                type="number"
                min="1"
              />
            </div>
            <div className="mt-3 space-y-2">
              {(editing?.accessProgram?.discounts || []).map((c: any) => (
                <label key={c.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={c.active !== false}
                    onChange={(e) => {
                      if (editing)
                        setEditing({
                          ...editing,
                          accessProgram: {
                            ...editing.accessProgram,
                            discounts: editing.accessProgram?.discounts.map(
                              (rule: any) =>
                                rule.id === c.id
                                  ? { ...rule, active: e.target.checked }
                                  : rule,
                            ),
                          },
                        });
                    }}
                  />
                  {c.code} · {c.amount}
                  {c.amountType === "fixed" ? ` ${editing?.currency}` : "%"} off
                  · {c.redeemedCount || 0} used
                </label>
              ))}
            </div>
          </details>
          <CohortShowcaseEditor value={showcase} onChange={setShowcase} />
          <div className="flex gap-4">
            <button
              disabled={busy}
              className="rounded-lg bg-foreground px-4 py-2 text-sm text-background"
            >
              {busy ? "Saving…" : "Save cohort"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setAdding(false);
                setEditing(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
function localTime(value: string) {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}
