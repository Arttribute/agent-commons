"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, CircleAlert, Code2, SlidersHorizontal } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Segmented, compact, money } from "@/components/developers/kit";
import type { Catalog, CatalogModel, ModelKind } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { Code, Samples, type Sample } from "../code";
import { ConsoleLink } from "../context";
import { MakerIcon } from "../models/maker";
import { priceLine } from "../models/kinds";
import { Drawer, Page, Tabs, duration } from "../ui";
import type { PlayError, Receipt } from "./call";
import { playgrounds, type PlayId } from "./kinds";

// Leave room beside the send button for Copilot. On wide screens the
// launcher sits over the settings panel instead.
export const playComposer = "shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] pl-4 pr-[5.25rem] pt-2 sm:pl-8 lg:pr-8";

/**
 * Every playground has the same shape: work on the left, and on the right its
 * settings or the code that makes the same call. On a phone those two open over
 * the work instead.
 */
export function PlayFrame({ kind, settings, code, actions, children }: {
  kind: PlayId; settings?: React.ReactNode; code: Sample[]; actions?: React.ReactNode; children: React.ReactNode;
}) {
  const [side, setSide] = useState<"settings" | "code">(settings ? "settings" : "code");
  const [sheet, setSheet] = useState<"settings" | "code" | null>(null);
  const panel = (what: "settings" | "code") => what === "code"
    ? <div className="space-y-3"><Samples samples={code} className="max-h-[calc(100dvh-16rem)]" /><p className="text-xs leading-5 text-muted-foreground">{kind === "presence" ? "The Presence SDK runs in your browser. This example needs no API key." : <>This makes the same call as the playground. <ConsoleLink href="/developers/keys?new=1" className="underline underline-offset-4 hover:text-foreground">Create a key</ConsoleLink> to run it from your own code.</>}</p></div>
    : <div className="space-y-5">{settings}</div>;
  return (
    <Page fill title="Playground" docs={playgrounds.find((item) => item.id === kind)!.docs} hint={kind === "presence" ? "Preview SDK events locally. Open Live call to use a real microphone and voice." : "Runs on the same API your app calls, with the same prices. Everything you try shows up in this project's logs."}
      actions={<>{actions}
        {settings && <Button variant="outline" className="h-9 rounded-lg bg-white lg:hidden" onClick={() => setSheet("settings")}><SlidersHorizontal strokeWidth={1.75} />Settings</Button>}
        <Button variant="outline" className="h-9 rounded-lg bg-white lg:hidden" onClick={() => setSheet("code")}><Code2 strokeWidth={1.75} />Code</Button></>}
      tabs={<Tabs<PlayId> label="Playgrounds" value={kind} items={playgrounds.map(({ id, label, icon }) => ({ id, label, icon, href: `/developers/play/${id}` }))} />}>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
        <aside aria-label="Settings and code" className="hidden w-[340px] shrink-0 flex-col border-l border-border bg-sidebar lg:flex xl:w-[380px]">
          {settings && <div className="shrink-0 px-4 pt-4"><Segmented label="Panel" value={side} onChange={setSide} options={[{ id: "settings", label: "Settings" }, { id: "code", label: "Code" }]} className="flex w-full [&>button]:flex-1" /></div>}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-20">{panel(settings ? side : "code")}</div>
        </aside>
      </div>
      <Drawer wide={sheet === "code"} open={Boolean(sheet)} onOpenChange={(open) => { if (!open) setSheet(null); }} title={sheet === "code" ? "Code" : "Settings"}>{sheet && panel(sheet)}</Drawer>
    </Page>
  );
}

/** Picks one of the models that can be called right away. */
export function ModelPicker({ catalog, kinds, value, onChange, className, label = "Model" }: {
  catalog: Catalog; kinds: ModelKind[]; value: string; onChange: (model: CatalogModel) => void; className?: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const models = useMemo(() => catalog.models.filter((model) => kinds.includes(model.kind) && model.access === "ready"), [catalog.models, kinds]);
  const elsewhere = catalog.models.filter((model) => kinds.includes(model.kind) && model.access !== "ready").length;
  const chosen = models.find((model) => model.id === value);
  const makers = catalog.makers.filter((maker) => models.some((model) => model.maker === maker.id));
  return (
    // The menu is portalled outside the drawer. Give it its own scroll lock
    // so the drawer lets wheel and touch gestures reach the model list.
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${label}: ${chosen?.name ?? "choose"}`} className={cn("clay-control flex h-9 min-w-0 items-center gap-2 rounded-lg border border-input bg-white px-2.5 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
          {chosen && <MakerIcon maker={chosen.maker} size={16} />}<span className="min-w-0 flex-1 truncate text-left">{chosen?.name ?? "Choose a model"}</span><ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className="w-80 max-w-[calc(100vw-2rem)] rounded-xl p-0 shadow-floating">
        <Command className="max-h-[var(--radix-popover-content-available-height)] rounded-xl" filter={(text, search) => (text.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
          {models.length > 6 && <CommandInput placeholder="Find a model" />}
          <CommandList className="max-h-[min(24rem,55dvh)] overscroll-contain">
            <CommandEmpty>No model matches that.</CommandEmpty>
            {makers.map((maker) => (
              <CommandGroup key={maker.id} heading={maker.name}>
                {models.filter((model) => model.maker === maker.id).map((model) => (
                  <CommandItem key={model.id} value={`${model.name} ${model.id} ${maker.name}`} className="gap-2.5 rounded-md" onSelect={() => { onChange(model); setOpen(false); }}>
                    <MakerIcon maker={maker.id} size={16} /><span className="min-w-0 flex-1"><span className="block truncate">{model.name}</span><span className="block truncate text-xs text-muted-foreground">{priceLine(model)}</span></span>
                    {model.id === value && <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          {elsewhere > 0 && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground"><ConsoleLink href={`/developers/models?kind=${kinds[0]}`} className="underline underline-offset-4 hover:text-foreground">{elsewhere} more</ConsoleLink> run on your own key or computer.</p>}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** The model named in the address, or the first one we suggest. */
export function startModel(catalog: Catalog, kinds: ModelKind[], asked?: string) {
  const models = catalog.models.filter((model) => kinds.includes(model.kind) && model.access === "ready");
  return models.find((model) => model.id === asked) ?? models.find((model) => model.id === "gpt-5.4-mini") ?? models.find((model) => model.recommended) ?? models[0];
}

/** What a text answer cost, from the prices on the model's page. */
export function textCost(model: CatalogModel | undefined, usage?: { input: number; output: number; cached: number }) {
  if (!model || !usage) return undefined;
  const price = (label: string) => (model.prices.find((item) => item.label === label)?.usd ?? 0) / 1e6;
  const cached = price("Cached input") || price("Input");
  return (usage.input - usage.cached) * price("Input") + usage.cached * cached + usage.output * price("Output");
}

export function ReceiptLine({ receipt, from, className }: { receipt: Receipt; from?: string; className?: string }) {
  const parts = [
    from && `From ${from}`,
    receipt.firstMs !== undefined && `First words in ${duration(receipt.firstMs)}`,
    receipt.ms > 0 && (receipt.firstMs !== undefined ? `${duration(receipt.ms)} in all` : duration(receipt.ms)),
    receipt.inputTokens !== undefined && `${compact(receipt.inputTokens)} in, ${compact(receipt.outputTokens ?? 0)} out`,
    receipt.usd !== undefined && receipt.usd > 0 && money(receipt.usd),
  ].filter(Boolean);
  return (
    <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground", className)}>
      {parts.map((part) => <span key={String(part)}>{part}</span>)}
      {receipt.requestId && <ConsoleLink href="/developers/logs" extra={{ request: receipt.requestId }} className="underline underline-offset-4 hover:text-foreground">See the log</ConsoleLink>}
    </p>
  );
}

/** What went wrong, and the page that fixes it. */
export function ErrorNote({ error, className }: { error: PlayError; className?: string }) {
  const money = error.status === 402 || error.code === "insufficient_credits";
  const limit = /budget|limit/.test(error.code ?? "") || error.status === 429;
  return (
    <div role="alert" className={cn("flex gap-3 rounded-xl border border-border bg-white p-4 text-sm shadow-card", className)}>
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
      <div className="min-w-0"><p className="leading-6">{money ? "There is not enough balance to run this." : error.message}</p>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {money && <ConsoleLink href="/developers/billing" className="font-medium text-foreground underline underline-offset-4">Add money</ConsoleLink>}
          {limit && <ConsoleLink href="/developers/limits" className="font-medium text-foreground underline underline-offset-4">See limits</ConsoleLink>}
          {error.requestId && <ConsoleLink href="/developers/logs" extra={{ request: error.requestId }} className="underline underline-offset-4 hover:text-foreground">See the log</ConsoleLink>}
        </p></div>
    </div>
  );
}

/** Model output, drawn as text. Raw HTML in an answer is never run. */
export const Answer = memo(function Answer({ children }: { children: string }) {
  return (
    <div className="prose-sm max-w-none break-words text-sm leading-7 [&_a]:underline [&_a]:underline-offset-4 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_h1]:mb-2 [&_h1]:mt-5 [&_h1]:text-base [&_h1]:font-medium [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-base [&_h2]:font-medium [&_h3]:mb-1 [&_h3]:mt-4 [&_h3]:font-medium [&_hr]:my-4 [&_hr]:border-border [&_li]:my-1 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_strong]:font-medium [&_table]:my-3 [&_table]:w-full [&_td]:border-t [&_td]:border-border [&_td]:py-1.5 [&_td]:pr-4 [&_th]:py-1.5 [&_th]:pr-4 [&_th]:text-left [&_th]:font-medium [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&>:first-child]:mt-0 [&>:last-child]:mb-0">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
        a: ({ href, children: inner }) => <a href={href} target="_blank" rel="noreferrer nofollow">{inner}</a>,
        // A picture address in an answer could tell its owner who is reading.
        img: ({ alt }) => <span className="text-muted-foreground">[{alt || "image"}]</span>,
        pre: ({ children: inner }) => <>{inner}</>,
        code: ({ className, children: inner }) => {
          const text = String(inner).replace(/\n$/, "");
          const language = /language-(\w+)/.exec(className ?? "")?.[1];
          if (!language && !text.includes("\n")) return <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{text}</code>;
          const known = language === "json" ? "json" : language === "python" || language === "py" ? "python" : /^(bash|sh|shell|zsh)$/.test(language ?? "") ? "bash" : "typescript";
          return <div className="my-3 overflow-x-auto rounded-xl bg-stone-950 dark:bg-background text-stone-100"><Code code={text} language={known} /></div>;
        },
      }}>{children}</ReactMarkdown>
    </div>
  );
});

/** Keeps the newest words in view, until the reader scrolls up to look back. */
export function useFollow(value: unknown) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    if (box.current && pinned.current) box.current.scrollTop = box.current.scrollHeight;
  }, [value]);
  return {
    ref: box,
    onScroll: () => { const node = box.current; if (node) pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 60; },
  };
}

/** The start of an empty playground: one line, and a few things to try. */
export function Starters({ title, text, items, onPick }: { title: string; text: string; items: string[]; onPick: (item: string) => void }) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 py-10 text-center">
      <h2 className="text-lg font-medium tracking-tight">{title}</h2><p className="mt-1.5 text-sm leading-6 text-muted-foreground">{text}</p>
      <div className="mt-6 flex w-full flex-col gap-2">{items.map((item) => (
        <button key={item} type="button" onClick={() => onPick(item)} className="rounded-lg border border-border bg-white px-3.5 py-2.5 text-left text-sm text-stone-600 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{item}</button>
      ))}</div>
    </div>
  );
}

export const SideNote = ({ children }: { children: React.ReactNode }) => <p className="rounded-lg bg-muted px-3 py-2.5 text-xs leading-5 text-muted-foreground">{children}</p>;
