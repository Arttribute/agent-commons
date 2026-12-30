"use client";

import { useEffect, useState } from "react";
import type { StudioCredits } from "@/lib/studio-pricing";

export interface ModelCatalogEntry {
  provider: string;
  modelId: string;
  displayName?: string;
  /** Who made it, which can differ from the provider that runs it. */
  owned_by?: string;
  access?: "ready" | "own_key" | "self_hosted" | "unavailable";
  tier?: string;
  /** Stopped models that now run on this one. */
  replaces?: string[];
  /** What an agent runs on when it names no model. */
  default?: boolean;
  contextWindow?: number;
  studioCredits?: StudioCredits;
  inputPricePer1kTokens?: number;
  outputPricePer1kTokens?: number;
}

export function useModelCatalog(enabled: boolean) {
  const [models, setModels] = useState<ModelCatalogEntry[]>([]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch("/api/models", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (controller.signal.aborted) return;
        const entries = Array.isArray(payload?.data) ? payload.data : [];
        setModels(entries.filter(
          (entry: ModelCatalogEntry) =>
            typeof entry?.provider === "string" && typeof entry.modelId === "string",
        ));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled]);

  return models;
}

const DEFAULTS = "agc:model-defaults";
export type ModelChoice = { provider: string; modelId: string };

/** The model this person starts new agents on, kept in this browser. */
export function savedModelDefault(): ModelChoice | null {
  try {
    const saved = JSON.parse(localStorage.getItem(DEFAULTS) ?? "null");
    return typeof saved?.provider === "string" && typeof saved.modelId === "string" && saved.modelId ? saved : null;
  } catch {
    return null;
  }
}

export const saveModelDefault = (choice: ModelChoice) => localStorage.setItem(DEFAULTS, JSON.stringify(choice));
