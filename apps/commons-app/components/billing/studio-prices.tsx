import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Catalog } from "@/lib/catalog";
import { byPageCost, creditLabel, pricingGuide } from "@/lib/studio-pricing";

export function StudioPrices({ catalog }: { catalog: Catalog | null }) {
  const models = catalog?.models.filter((model) => model.kind === "text" && model.studioCredits).sort(byPageCost) ?? [];
  const primary = models.find((model) => model.id === catalog?.defaultModel) ?? models[0];
  const examples = [...new Set([models[0], primary, models.at(-1)])];

  return (
    <section className="mt-14 rounded-2xl border p-6 sm:p-8">
      {primary && (
        <div className="mb-6 grid gap-5 border-b pb-6 lg:grid-cols-2 lg:gap-12">
          <div>
            <h2 className="text-lg font-medium">What can you do with credits?</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Compare the estimated cost of reading one page and writing a short summary.
              Longer chats and extra tools can use more credits.{" "}
              <Link href={pricingGuide(primary.id)} className="inline-flex items-center gap-0.5 font-medium text-foreground underline underline-offset-2">
                Learn more<ArrowUpRight className="size-3" aria-hidden />
              </Link>
            </p>
          </div>
          <dl className="divide-y text-sm tabular-nums">
            {examples.map((model) => model && (
              <div key={model.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2.5">
                <dt>{model.name}{model.id === catalog?.defaultModel && <span className="ml-2 text-xs text-muted-foreground">Default</span>}</dt>
                <dd>{creditLabel(model.studioCredits?.credits)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div id="apps" className="flex scroll-mt-20 flex-wrap items-center justify-between gap-3 text-sm">
        <p>Building your own app? Developer API usage is billed separately.</p>
        <Link href="/models" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
          View developer pricing<ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
