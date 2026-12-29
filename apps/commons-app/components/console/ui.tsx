"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Check, Copy, Loader2, type LucideIcon } from "lucide-react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DocsButton, DocsLink } from "@/components/ui/docs-link";
import { InfoHint } from "@/components/ui/info-hint";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { PageTitle } from "@/components/layout/page-header";
import { Problem, reason } from "@/components/developers/kit";
import type { DocsTopic } from "@/lib/docs";
import { cn } from "@/lib/utils";
import { ConsoleLink, useConsole } from "./context";

// ── Pages ────────────────────────────────────────────────────────────────────

/**
 * Every console page: a title, its actions, and one area that scrolls.
 * `fill` hands the scrolling to the page, for logs and playgrounds. `docs` puts
 * a link to the page's guide beside its actions.
 */
export function Page({ title, hint, docs, actions, tabs, fill, width = "max-w-6xl", children }: {
  title: string; hint?: React.ReactNode; docs?: DocsTopic; actions?: React.ReactNode; tabs?: React.ReactNode;
  fill?: boolean; width?: string; children: React.ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 px-4 pt-4 sm:px-8 sm:pt-5">
        <div className={cn("mx-auto flex min-h-9 w-full flex-wrap items-center gap-2", !fill && width)}>
          <div className="flex min-w-0 flex-auto items-center gap-2"><PageTitle title={title} />{hint && <InfoHint docs={docs}>{hint}</InfoHint>}</div>
          {docs && <DocsButton to={docs} about={title} />}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {tabs && <div className={cn("mx-auto mt-3 w-full border-b border-border", !fill && width)}>{tabs}</div>}
      </header>
      {fill ? <div className="flex min-h-0 flex-1 flex-col">{children}</div> : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-20 pt-5 sm:px-8">
          <div className={cn("mx-auto w-full space-y-5", width)}>{children}</div>
        </div>
      )}
    </div>
  );
}

/** The row of views under a page title. Items with an href are real pages. */
export function Tabs<T extends string>({ value, items, onChange, label }: {
  value: T; label: string; onChange?: (value: T) => void;
  items: { id: T; label: string; icon?: LucideIcon; href?: string }[];
}) {
  return (
    <nav aria-label={label} className="-mb-px flex gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
      {items.map(({ id, label: text, icon: Icon, href }) => {
        const on = id === value;
        const props = {
          ref: on ? intoView : undefined,
          "aria-current": on ? ("page" as const) : undefined,
          className: cn("flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            on ? "border-foreground font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"),
        };
        const inner = <>{Icon && <Icon className="h-4 w-4" strokeWidth={1.75} />}{text}</>;
        return href
          ? <ConsoleLink key={id} href={href} {...props}>{inner}</ConsoleLink>
          : <button key={id} type="button" onClick={() => onChange?.(id)} {...props}>{inner}</button>;
      })}
    </nav>
  );
}
function intoView(node: HTMLElement | null) {
  node?.scrollIntoView({ inline: "center", block: "nearest" });
}

/** Shown instead of a page until there is a project to show. */
export function Gate({ children, need = "project" }: { children: React.ReactNode; need?: "project" | "workspace" }) {
  const { loading, error, project, workspace, reload, can } = useConsole();
  const pathname = usePathname(), query = useSearchParams().toString();
  if (error && !workspace)
    return error.signedOut
      ? <Problem>{error.text} <a className="font-medium underline" href={`/api/auth/native/start?direct=1&callbackUrl=${encodeURIComponent(pathname + (query && `?${query}`))}`}>Sign in again</a></Problem>
      : <Problem retry={() => void reload()}>{error.text}</Problem>;
  if (loading && !workspace) return <Waiting />;
  if (need === "project" && !project)
    return (
      <Empty title="Start with a project" action={can("projects.create")
        ? <Button asChild className="h-9 rounded-lg"><ConsoleLink href="/developers/projects?new=1">Create project</ConsoleLink></Button> : undefined}>
        {can("projects.create")
          ? "A project holds the keys, limits and logs of one app. Create one for each app or environment."
          : "This workspace has no projects yet. Ask an owner or admin to create one."}
      </Empty>
    );
  return <>{children}</>;
}

export function Waiting({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />)}
    </div>
  );
}

export function Empty({ title, children, action, icon: Icon, bare, docs }: {
  title: string; children?: React.ReactNode; action?: React.ReactNode; icon?: LucideIcon; bare?: boolean; docs?: DocsTopic;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-14 text-center", !bare && "rounded-xl border border-dashed border-border bg-white")}>
      {Icon && <Icon className="mb-3 h-5 w-5 text-muted-foreground" strokeWidth={1.75} />}
      <h2 className="text-sm font-medium">{title}</h2>
      {children && <div className="mt-1.5 max-w-md text-sm leading-6 text-muted-foreground">{children}{docs && <> <DocsLink to={docs} /></>}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

// ── Tables ───────────────────────────────────────────────────────────────────

export function Table({ head, children, min = "40rem", label }: {
  head: (string | { label: string; right?: boolean; hide?: boolean })[]; children: React.ReactNode; min?: string; label: string;
}) {
  return (
    <div className="clay-panel relative overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-white shadow-card">
      <table aria-label={label} className="w-full text-left text-sm" style={{ minWidth: min }}>
        <thead className="text-xs text-muted-foreground">
          <tr>{head.map((cell, i) => {
            const { label: text, right, hide } = typeof cell === "string" ? { label: cell } as { label: string; right?: boolean; hide?: boolean } : cell;
            return <th key={i} scope="col" className={cn("whitespace-nowrap px-4 py-2.5 font-normal", right && "text-right")}>{hide ? <span className="sr-only">{text}</span> : text}</th>;
          })}</tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-border [&_td]:px-4 [&_td]:py-3">{children}</tbody>
      </table>
    </div>
  );
}

const tones = {
  good: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-red-600", info: "bg-sky-500", off: "bg-stone-300 dark:bg-stone-600",
} as const;
export type Tone = keyof typeof tones;
/** A status is always a mark and a word, never a color alone. */
export function Status({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs"><span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", tones[tone])} />{children}</span>;
}
export function Tag({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cn("inline-flex h-5 items-center whitespace-nowrap rounded-md bg-muted px-1.5 text-xs text-muted-foreground", className)}>{children}</span>;
}
const environments = { production: "Production", staging: "Staging", development: "Development" } as const;
export const Environment = ({ value }: { value: string }) => <Tag>{environments[value as keyof typeof environments] ?? value}</Tag>;

// ── Text to take away ────────────────────────────────────────────────────────

export function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    copied,
    copy: async (value: string) => {
      await navigator.clipboard.writeText(value).catch(() => undefined);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1_600);
    },
  };
}

export function CopyButton({ value, label = "Copy", text, className }: { value: string; label?: string; text?: string; className?: string }) {
  const { copied, copy } = useCopy();
  const Icon = copied ? Check : Copy;
  return (
    <button type="button" aria-label={copied ? "Copied" : label} title={copied ? "Copied" : label}
      onClick={(event) => { event.stopPropagation(); void copy(value); }}
      className={cn("inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        text ? "px-2" : "w-7", className)}>
      <Icon className={cn("h-3.5 w-3.5", copied && "text-emerald-600")} strokeWidth={1.75} />{text && (copied ? "Copied" : text)}
    </button>
  );
}

/** An identifier people paste elsewhere. */
export function Id({ value, className }: { value: string; className?: string }) {
  return <span className={cn("inline-flex min-w-0 items-center gap-0.5", className)}><span className="truncate font-mono text-xs text-muted-foreground">{value}</span><CopyButton value={value} label="Copy ID" /></span>;
}

// ── Forms and dialogs ────────────────────────────────────────────────────────

export function Field({ label, hint, docs, note, htmlFor, children }: {
  label: string; hint?: React.ReactNode; docs?: DocsTopic; note?: React.ReactNode; htmlFor?: string; children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-sm">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}{hint && <InfoHint docs={docs}>{hint}</InfoHint>}
      </div>
      {children}
      {note && <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{note}</p>}
    </div>
  );
}

export function Drawer({ open, onOpenChange, title, description, docs, children, footer, wide }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; docs?: DocsTopic;
  children: React.ReactNode; footer?: React.ReactNode; wide?: boolean;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className={cn("flex w-full flex-col gap-0 p-0 duration-200 data-[state=closed]:duration-150 data-[state=open]:duration-200", wide ? "sm:max-w-xl" : "sm:max-w-md")}>
        <div className="shrink-0 px-5 pb-3 pr-12 pt-5">
          <SheetTitle className="text-base font-medium">{title}</SheetTitle>
          <div className="mt-1 text-sm text-muted-foreground">
            <SheetDescription className={description ? "mr-2 inline" : "sr-only"}>{description ?? title}</SheetDescription>
            {docs && <DocsLink to={docs} className="font-normal" />}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-2">{children}</div>
        {footer && <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </SheetContent>
    </Sheet>
  );
}

/** A change that cannot be undone asks first, and says what will happen. */
export function Confirm({ open, onOpenChange, title, children, action, onConfirm, danger = true }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; children: React.ReactNode;
  action: string; onConfirm: () => Promise<void>; danger?: boolean;
}) {
  const { busy, problem, run, clear } = useAction();
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!busy) { clear(); onOpenChange(next); } }}>
      <AlertDialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl shadow-floating">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base font-medium">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="text-sm leading-6 text-muted-foreground">{children}</div></AlertDialogDescription>
        </AlertDialogHeader>
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel className="h-9 rounded-lg" disabled={busy}>Cancel</AlertDialogCancel>
          <Button className={cn("h-9 rounded-lg", danger && "bg-red-600 text-white hover:bg-red-700")} disabled={busy}
            onClick={() => void run(async () => { await onConfirm(); onOpenChange(false); })}>
            {busy && <Loader2 className="animate-spin" />}{action}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** One button press at a time, with what went wrong in plain words. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "That did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, run, setProblem, clear: () => setProblem(null) };
}

/** Teams, projects and keys. */
export async function platform<T = unknown>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/developers/platform/${path}`, {
    method,
    cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (response.status === 204) return undefined as T;
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(reason(answer, "That did not go through. Try again."));
  return answer.data as T;
}

// ── Time ─────────────────────────────────────────────────────────────────────

export const when = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
export const day = (value: string) => new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });

export function ago(value: string | null | undefined, none = "Never") {
  if (!value) return none;
  const seconds = Math.round((Date.now() - Date.parse(value)) / 1000);
  if (seconds < 45) return "Just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days} ${days === 1 ? "day" : "days"} ago` : day(value);
}

export const duration = (ms: number | null | undefined) =>
  ms === null || ms === undefined ? "–" : ms < 1_000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1_000).toFixed(ms < 10_000 ? 2 : 1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1_000)} s`;

export const bytes = (value: number) =>
  value < 1_024 ? `${value} B` : value < 1_048_576 ? `${(value / 1_024).toFixed(value < 10_240 ? 1 : 0)} KB` : value < 1_073_741_824 ? `${(value / 1_048_576).toFixed(1)} MB` : `${Number((value / 1_073_741_824).toFixed(2))} GB`;
