"use client";

import { useEffect, useState } from "react";

export interface ModelCatalogEntry {
  provider: string;
  modelId: string;
  displayName?: string;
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
