import type { StudioCredits } from "./studio-pricing";

/** What the public catalog lists. The API decides it; this only names the fields. */
export type ModelKind = "text" | "image" | "video" | "speech" | "music" | "transcription" | "live" | "decisions";
export type Setting = {
  key: string; label: string; type: "select" | "number" | "boolean" | "text" | "textarea" | string;
  default?: unknown; options?: { label: string; value: string }[];
  min?: number; max?: number; step?: number; help?: string;
};
export type CatalogModel = {
  id: string; name: string; kind: ModelKind; maker: string; makerName: string; host?: string;
  description: string; tier: "frontier" | "standard" | "fast" | "free" | "local";
  access: "ready" | "own_key" | "self_hosted" | "unavailable";
  recommended?: boolean; contextWindow?: number;
  studioCredits?: StudioCredits;
  inputs: string[]; outputs: string[]; features: string[];
  prices: { label: string; usd: number; unit: string }[];
  settings?: Setting[]; maxInputs?: number; voices?: string[];
  endpoint: { method: "POST"; path: string; scope: string };
};
export type Computer = { id: string; vcpu: number; memoryGb: number; storageGb: number; gpu?: string; usdPerHour: number };
export type Catalog = {
  currency: string; defaultModel: string; makers: { id: string; name: string }[]; models: CatalogModel[];
  computers: Computer[]; storage: { perGbMonth: number; freeGb: number; transferPerGb: number };
  /** How much lower model and media prices are above each monthly amount. */
  volume: { fromUsd: number; discount: number }[];
};

/** One sentence about how prices drop as an account spends more in a month. */
export const volumeText = (volume: Catalog["volume"]) =>
  volume.length ? `Model and media prices drop by ${volume.map(({ fromUsd, discount }, index) =>
    `${Number((discount * 100).toFixed(1))}% ${index ? "after" : "once you spend"} $${fromUsd.toLocaleString("en-US")}${index ? "" : " in a month"}`).join(", and by ")}.` : "";

/** The catalog changes with a release, so a few minutes of reuse costs nothing. */
export async function getCatalog(): Promise<Catalog | null> {
  const base = process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
  if (!base) return null;
  const response = await fetch(`${base}/v1/catalog`, { next: { revalidate: 300 } }).catch(() => null);
  return response?.ok ? ((await response.json()).data as Catalog) : null;
}

export const API_URL = "https://api.agentcommons.io";
