"use client";

import { Problem } from "@/components/developers/kit";
import type { Catalog } from "@/lib/catalog";
import { useConsole } from "../context";
import { Page } from "../ui";
import { ModelCatalog } from "./catalog";
import { ModelDetail } from "./detail";

const Missing = () => <Problem retry={() => window.location.reload()}>The model catalog is not available right now.</Problem>;

export function ConsoleModels({ catalog }: { catalog: Catalog | null }) {
  const { href } = useConsole();
  return (
    <Page title="Models" docs="models" hint="One key reaches every model here. Prices are what you pay, in US dollars.">
      {catalog ? <ModelCatalog catalog={catalog} link={(path) => href(`/developers/models${path}`)} /> : <Missing />}
    </Page>
  );
}

export function ConsoleModel({ catalog, id }: { catalog: Catalog | null; id: string }) {
  const { href } = useConsole();
  const model = catalog?.models.find((item) => item.id === id);
  return (
    <Page title="Models">
      {model ? <ModelDetail model={model} link={(path) => href(`/developers/models${path}`)} play={(path) => href(path)}
        others={catalog!.models.filter((item) => item.kind === model.kind && item.id !== model.id)} /> : <Missing />}
    </Page>
  );
}
