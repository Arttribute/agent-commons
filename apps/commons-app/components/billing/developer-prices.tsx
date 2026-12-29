"use client";

import Link from "next/link";
import { priceLine } from "@/components/console/models/kinds";
import { rate } from "@/components/developers/kit";
import { Button } from "@/components/ui/button";
import { DocsLink } from "@/components/ui/docs-link";
import { volumeText, type Catalog } from "@/lib/catalog";

/** What an app pays: dollars for each use, from the live price list. */
export function DeveloperPrices({ catalog }: { catalog: Catalog | null }) {
  const models = catalog?.models.filter((model) => model.recommended && model.kind === "text" && model.prices.length).slice(0, 3);
  const call = catalog?.models.find((model) => model.kind === "live" && model.prices.length);
  return (
    <section id="apps" aria-labelledby="apps-title" className="mt-14 scroll-mt-20 rounded-2xl border p-6 sm:p-8">
      <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:gap-12">
        <div>
          <h2 id="apps-title" className="text-lg font-medium">Building your own app?</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Pay as you go in dollars. Add money, call every model with one key and pay the listed price for what you use. No subscription, and no fee for adding money.
          </p>
          {catalog && <p className="mt-3 text-sm leading-6 text-muted-foreground">{volumeText(catalog.volume)}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
            <Button asChild className="h-9 rounded-lg"><Link href="/models">See every price</Link></Button>
            <span className="text-sm"><DocsLink to="billing">How it works</DocsLink></span>
          </div>
        </div>
        {catalog && models && (
          <dl className="text-sm tabular-nums [&>div]:flex [&>div]:flex-wrap [&>div]:justify-between [&>div]:gap-x-4 [&>div]:border-t [&>div]:py-2.5 [&>div:first-child]:border-t-0 [&>div:first-child]:pt-0">
            {models.map((model) => (
              <div key={model.id}><dt>{model.name}</dt><dd className="text-muted-foreground">{priceLine(model)} per 1M tokens</dd></div>
            ))}
            {call && <div><dt>Live voice call</dt><dd className="text-muted-foreground">{priceLine(call)}</dd></div>}
            <div><dt>Computer for an agent</dt><dd className="text-muted-foreground">From {rate(Math.min(...catalog.computers.map((size) => size.usdPerHour)))} per hour awake</dd></div>
            <div><dt>Private storage</dt><dd className="text-muted-foreground">{catalog.storage.freeGb} GB free, then {rate(catalog.storage.perGbMonth)} per GB each month</dd></div>
          </dl>
        )}
      </div>
    </section>
  );
}
