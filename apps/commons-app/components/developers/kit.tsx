"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert } from "lucide-react";
import { InfoHint } from "@/components/ui/info-hint";
import type { DocsTopic } from "@/lib/docs";
import { cn } from "@/lib/utils";

export function money(value: number) {
  const size = Math.abs(value);
  // Small calls cost fractions of a cent, so show enough to be useful.
  const digits = size === 0 || size >= 0.1 ? 2 : size >= 0.001 ? 4 : 6;
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  });
}

/** A price for one unit, never rounded away. */
export const rate = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6 });

export const compact = (value: number) =>
  value.toLocaleString("en-US", value < 10_000
    ? { maximumFractionDigits: 0 }
    : { notation: "compact", maximumFractionDigits: 1 });

/** Loads JSON and keeps the last answer on screen while a new one arrives. */
export function useLoad<T>(url: string | null, every?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const turn = useRef(0);

  const load = useCallback(async () => {
    if (!url) return;
    const mine = ++turn.current;
    setLoading(true);
    try {
      const response = await fetch(url, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (mine !== turn.current) return;
      if (!response.ok) throw new Error(reason(body, "This could not be loaded."));
      setData(body.data ?? null);
      setError(null);
    } catch (cause) {
      if (mine === turn.current) setError(cause instanceof Error ? cause.message : "This could not be loaded.");
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    setData(null);
    setError(null);
    void load();
    return () => { turn.current += 1; };
  }, [load]);
  useEffect(() => {
    if (!every) return;
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, every);
    return () => window.clearInterval(timer);
  }, [every, load]);

  return { data, error, loading, reload: load, setData };
}

export function reason(body: unknown, fallback: string) {
  const value = body as { message?: unknown; error?: unknown } | null;
  for (const item of [value?.message, (value?.error as { message?: unknown })?.message, value?.error])
    if (typeof item === "string") return item;
  return fallback;
}

export async function send(url: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown) {
  const response = await fetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(reason(answer, "That did not go through. Try again."));
  return answer.data;
}

export function Panel({ title, hint, docs, action, children, className }: {
  title?: string; hint?: React.ReactNode; docs?: DocsTopic; action?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={cn("clay-panel rounded-xl border border-border bg-white p-5 shadow-card", className)}>
      {(title || action) && (
        <div className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-sm font-medium">{title}{hint && <InfoHint docs={docs}>{hint}</InfoHint>}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, note, hint, docs }: { label: string; value: string; note?: string; hint?: React.ReactNode; docs?: DocsTopic }) {
  return (
    <div className="min-w-0 clay-panel rounded-xl border border-border bg-white p-4 shadow-card">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">{label}{hint && <InfoHint docs={docs}>{hint}</InfoHint>}</p>
      <p className="mt-1.5 truncate text-2xl font-medium tracking-tight">{value}</p>
      <p className="mt-1 min-h-4 truncate text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, className }: {
  value: T; options: { id: T; label: string }[]; onChange: (value: T) => void; label: string; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex max-w-full overflow-x-auto rounded-lg bg-muted p-0.5 shadow-field", className)}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={value === option.id} onClick={() => onChange(option.id)}
          className={cn("h-8 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === option.id ? "clay-control bg-white text-foreground" : "text-muted-foreground hover:text-foreground")}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Problem({ children, retry }: { children: React.ReactNode; retry?: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
      <CircleAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} />
      <span className="flex-1">{children}</span>
      {retry && <button type="button" onClick={retry} className="font-medium underline">Try again</button>}
    </div>
  );
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[98px] animate-pulse rounded-xl bg-muted" />)}
      </div>
      {Array.from({ length: rows - 1 }, (_, i) => <div key={i} className="h-56 animate-pulse rounded-xl bg-muted" />)}
    </div>
  );
}

export function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;
}
