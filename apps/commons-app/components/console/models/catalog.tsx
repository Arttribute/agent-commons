"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { Catalog, CatalogModel, ModelKind } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { useParam } from "../context";
import { Empty, Tag } from "../ui";
import { accessNote, kinds, priceLine, tiers, tokens } from "./kinds";
import { MakerIcon } from "./maker";

/**
 * Every model we offer. Grouped by what it makes, then by who made it, with the
 * ones we suggest first. The console and the public page share this view.
 */
export function ModelCatalog({ catalog, link }: { catalog: Catalog; link: (path: string) => string }) {
  const [kind, setKind] = useParam("kind");
  const [maker, setMaker] = useParam("maker");
  const [query, setQuery] = useParam("q");
  const words = query.trim().toLowerCase();
  const shown = useMemo(() => catalog.models.filter((model) =>
    (!kind || model.kind === kind) && (!maker || model.maker === maker) &&
    (!words || `${model.name} ${model.id} ${model.makerName} ${model.description} ${model.features.join(" ")}`.toLowerCase().includes(words))),
  [catalog.models, kind, maker, words]);
  const present = kinds.filter((item) => catalog.models.some((model) => model.kind === item.id));
  const makers = catalog.makers.filter((item) => catalog.models.some((model) => model.maker === item.id && (!kind || model.kind === kind)));
  const suggested = catalog.models.filter((model) => model.recommended);
  const plain = !kind && !maker && !words;

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-0 flex-1 sm:max-w-xs"><span className="sr-only">Find a model</span>
            <Search aria-hidden className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
            <Input className="h-9 rounded-lg bg-white pl-8" value={query} placeholder="Find a model" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <span className="text-xs text-muted-foreground" aria-live="polite">{shown.length} {shown.length === 1 ? "model" : "models"}</span>
        </div>
        <Chips label="Kind" value={kind} onChange={(next) => { setKind(next); if (maker && next && !catalog.models.some((model) => model.maker === maker && model.kind === next)) setMaker(null); }}
          items={[{ id: "", label: "All" }, ...present.map(({ id, label }) => ({ id, label }))]} />
        <Chips label="Maker" value={maker} onChange={setMaker} quiet
          items={[{ id: "", label: "All makers" }, ...makers.map(({ id, name }) => ({ id, label: name, icon: <MakerIcon maker={id} size={14} /> }))]} />
      </div>

      {plain && (
        <section aria-labelledby="suggested">
          <Heading id="suggested" title="Good places to start" text="One pick for each kind of work." />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-3">
            {picks(suggested).map((model) => <Card key={model.id} model={model} href={link(`/${model.id}`)} feature />)}
          </div>
        </section>
      )}

      {present.map((group) => {
        const models = shown.filter((model) => model.kind === group.id);
        if (!models.length) return null;
        const byMaker = catalog.makers.map((item) => ({ ...item, models: models.filter((model) => model.maker === item.id) })).filter((item) => item.models.length);
        return (
          <section key={group.id} aria-labelledby={`kind-${group.id}`}>
            <Heading id={`kind-${group.id}`} title={group.title} text={group.text} icon={<group.icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />} />
            <div className="overflow-hidden rounded-xl border border-border bg-white shadow-card">
              {byMaker.map((item) => (
                <div key={item.id} className="border-t border-border first:border-0 lg:grid lg:grid-cols-[11rem_1fr]">
                  <div className="flex items-center gap-2 px-4 pb-1 pt-3.5 text-sm lg:items-start lg:pb-3.5">
                    <MakerIcon maker={item.id} size={18} className="lg:mt-px" /><h3 className="font-medium">{item.name}</h3>
                  </div>
                  <ul className="min-w-0 divide-y divide-border">
                    {item.models.map((model) => <Row key={model.id} model={model} href={link(`/${model.id}`)} />)}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {!shown.length && <Empty title="No model matches that" action={<button type="button" className="text-sm font-medium underline underline-offset-4" onClick={() => { setKind(null); setMaker(null); setQuery(null); }}>Clear the filters</button>} />}
    </div>
  );
}

/** At most one or two suggestions from each kind, so no kind crowds out the rest. */
function picks(models: CatalogModel[]) {
  const seen: Partial<Record<ModelKind, number>> = {};
  return kinds.flatMap((kind) => models.filter((model) => model.kind === kind.id))
    .filter((model) => (seen[model.kind] = (seen[model.kind] ?? 0) + 1) <= (model.kind === "text" ? 3 : 1)).slice(0, 9);
}

function Heading({ id, title, text, icon }: { id: string; title: string; text: string; icon?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
      <h2 id={id} className="flex items-center gap-2 text-base font-medium tracking-tight">{icon}{title}</h2>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function Chips({ label, value, items, onChange, quiet }: {
  label: string; value: string; quiet?: boolean; onChange: (value: string | null) => void; items: { id: string; label: string; icon?: React.ReactNode }[];
}) {
  return (
    <div role="radiogroup" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
      {items.map((item) => (
        <button key={item.id} type="button" role="radio" aria-checked={value === item.id} onClick={() => onChange(item.id || null)}
          className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === item.id ? (quiet ? "bg-accent font-medium text-foreground" : "bg-primary font-medium text-primary-foreground")
              : quiet ? "text-muted-foreground hover:bg-accent hover:text-foreground" : "border border-border bg-white text-stone-600 hover:bg-accent hover:text-foreground")}>
          {item.icon}{item.label}
        </button>
      ))}
    </div>
  );
}

function Card({ model, href, feature }: { model: CatalogModel; href: string; feature?: boolean }) {
  const kind = kinds.find((item) => item.id === model.kind);
  return (
    <Link href={href} className="group flex min-w-0 flex-col rounded-xl border border-border bg-white p-4 shadow-card transition-shadow hover:shadow-floating focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted"><MakerIcon maker={model.maker} size={18} /></span>
        <span className="min-w-0"><span className="block truncate text-sm font-medium">{model.name}</span><span className="block truncate text-xs text-muted-foreground">{model.makerName}</span></span>
        {feature && kind && <Tag className="ml-auto">{kind.label}</Tag>}
      </span>
      <span className="mt-3 flex-1 text-sm leading-6 text-stone-600"><span className="line-clamp-2">{model.description}</span></span>
      <span className="mt-3 text-xs tabular-nums text-muted-foreground">{priceLine(model)}{model.kind === "text" && model.prices.length > 0 && " per 1M tokens"}</span>
    </Link>
  );
}

function Row({ model, href }: { model: CatalogModel; href: string }) {
  const note = accessNote[model.access];
  return (
    <li>
      <Link href={href} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:flex-nowrap">
        <span className="min-w-0 basis-full sm:basis-0 sm:grow">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-medium">{model.name}</span>
            <span className="text-xs text-muted-foreground">{tiers[model.tier]}</span>
            {note && <Tag>{note.label}</Tag>}
          </span>
          <span className="mt-0.5 block text-sm text-muted-foreground sm:truncate">{model.description}</span>
        </span>
        {model.contextWindow ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground sm:w-24 sm:text-right">{tokens(model.contextWindow)} context</span> : null}
        <span className="shrink-0 text-xs tabular-nums sm:w-48 sm:text-right">{priceLine(model)}</span>
      </Link>
    </li>
  );
}
