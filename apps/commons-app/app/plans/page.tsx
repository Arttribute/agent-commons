import type { Metadata } from "next";
import { DeveloperPrices } from "@/components/billing/developer-prices";
import { PlansGrid } from "@/components/billing/plans-grid";
import { CommonsLogo } from "@/components/layout/commons-logo";
import { getCatalog } from "@/lib/catalog";
import { BackButton } from "./back-button";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Plans with credits for your own agents, and pay-as-you-go prices for the apps you build.",
};

export default async function PlansPage() {
  const catalog = await getCatalog();
  return (
    <div className="min-h-screen bg-background">
      {/* Minimal top bar: back button left, brand top right */}
      <div className="sticky top-0 z-10 flex items-center justify-between bg-background/95 px-4 py-3 backdrop-blur">
        <BackButton />
        <CommonsLogo className="mr-2 h-8 w-auto shrink-0 rounded-md object-contain" />
      </div>

      <div className="mx-auto max-w-6xl px-6 pb-20">
        <div className="text-center">
          <h1 className="text-2xl font-semibold sm:text-3xl">
            Choose your plan
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Every plan includes unlimited agents. Credits cover their work;
            plans set persistent computer slots and parallel usage.
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Building your own app?{" "}
            <a href="#apps" className="font-medium text-foreground underline underline-offset-4">
              Pay as you go instead
            </a>
          </p>
        </div>

        <div className="mt-10">
          <PlansGrid showTopups />
        </div>
        <DeveloperPrices catalog={catalog} />
      </div>
    </div>
  );
}
