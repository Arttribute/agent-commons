"use client";

import Link from "next/link";
import { LandingNav } from "@/components/landing/landing-nav";
import { Button } from "@/components/ui/button";
import { volumeText, type Catalog } from "@/lib/catalog";
import { Empty } from "../ui";
import { ModelCatalog } from "./catalog";
import { ModelDetail } from "./detail";

/** The list comes from the API. When it cannot answer, the page still exists. */
export function ModelsUnavailable() {
  return (
    <div className="min-h-dvh bg-page">
      <LandingNav />
      <main className="mx-auto max-w-7xl px-5 pb-24 pt-10 lg:px-8">
        <h1 className="mb-8 text-2xl font-medium tracking-tight sm:text-3xl">Models</h1>
        <Empty title="The model list did not load" action={<Button asChild variant="outline" className="h-9 rounded-lg"><a href="">Try again</a></Button>}>
          This is usually brief. Your keys and running apps are not affected.
        </Empty>
      </main>
    </div>
  );
}

/** The catalog for people who have not signed in. "Try it" takes them through sign-in to the playground. */
export function PublicModels({ catalog, id }: { catalog: Catalog; id?: string }) {
  const model = id ? catalog.models.find((item) => item.id === id) : undefined;
  const link = (path: string) => `/models${path}`;
  return (
    <div className="min-h-dvh bg-page">
      <LandingNav />
      <main className="mx-auto max-w-7xl px-5 pb-24 pt-10 lg:px-8">
        {model ? <ModelDetail model={model} link={link} play={(path) => path} others={catalog.models.filter((item) => item.kind === model.kind && item.id !== model.id)} /> : <>
          <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
            <div><h1 className="text-2xl font-medium tracking-tight sm:text-3xl">Models</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">{catalog.models.length} models from {catalog.makers.length} makers behind one key. Chat, images, video, voice, music and live calls. Prices are what you pay, in US dollars. {volumeText(catalog.volume)}</p></div>
            <Button asChild className="h-9 rounded-lg"><Link href="/developers/start">Get an API key</Link></Button>
          </div>
          <ModelCatalog catalog={catalog} link={link} />
        </>}
      </main>
    </div>
  );
}
