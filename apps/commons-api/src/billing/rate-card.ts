import { MODEL_REGISTRY } from '~/modules/model-provider/model-registry';
import {
  MEDIA_MODEL_REGISTRY,
  isMediaModelPriceConfigured,
} from '~/media/media-model.registry';
import type { ComputeProfile } from './plan-catalog';

/**
 * Pay-as-you-go prices for apps, in dollars. Plan credits keep their own rates.
 *
 * Anything a provider bills us for is sold at the provider's list price plus a
 * margin that falls as an account grows. What we run ourselves has a fixed
 * price near the market rate. Customers see prices only, never the margin.
 */
export const UNITS_PER_USD = 10_000;

/** Applies to spending above each amount, per calendar month (UTC). */
export const marginTiers = [
  { fromUsd: 0, margin: 0.2 },
  { fromUsd: 1_000, margin: 0.15 },
  { fromUsd: 10_000, margin: 0.1 },
] as const;

export function marginFor(monthUsd: number) {
  let margin: number = marginTiers[0].margin;
  for (const tier of marginTiers) if (monthUsd >= tier.fromUsd) margin = tier.margin;
  return margin;
}

export const computePerHour: Record<ComputeProfile, number> = {
  starter: 0.09,
  standard: 0.18,
  performance: 0.36,
  gpu: 2.4,
};
export const storagePerGbMonth = 0.05;
export const freeStorageGb = 1;
/** What sending a gigabyte out of our region costs us. */
export const transferCostPerGb = 0.09;

const cents = (value: number) => Math.round(value * 1e6) / 1e6;

/** What a caller is shown for one job, before any volume discount. */
export const listPrice = (costUsd: number) =>
  Number((costUsd * (1 + marginTiers[0].margin)).toPrecision(4));

/** The published card, built from the rates that are actually charged. */
export function publishedRates() {
  const base = 1 + marginTiers[0].margin;
  const positive = (name: string, fallback: number) => {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return {
    currency: 'usd' as const,
    volume: marginTiers.slice(1).map((tier) => ({
      fromUsd: tier.fromUsd,
      discount: Math.round((1 - (1 + tier.margin) / base) * 1000) / 1000,
    })),
    models: MODEL_REGISTRY.filter(
      (model) => model.inputPricePer1kTokens > 0 || model.outputPricePer1kTokens > 0,
    ).map((model) => ({
      provider: model.provider,
      modelId: model.modelId,
      name: model.displayName,
      inputPerMillion: cents(model.inputPricePer1kTokens * 1000 * base),
      cachedInputPerMillion: cents(
        (model.cachedInputPricePer1kTokens ?? model.inputPricePer1kTokens) * 1000 * base,
      ),
      outputPerMillion: cents(model.outputPricePer1kTokens * 1000 * base),
    })),
    media: MEDIA_MODEL_REGISTRY.filter(
      (model) =>
        isMediaModelPriceConfigured(model) &&
        model.pricing.usd > 0 &&
        // Switched off by the provider.
        !model.modelId.startsWith('sora-'),
    ).map((model) => ({
      provider: model.provider,
      modelId: model.modelId,
      name: model.displayName,
      kind: model.kind,
      unit: model.pricing.unit,
      price: cents(model.pricing.usd * base),
      // Some notes quote the provider's own tariff, which is not our price.
      note: model.pricing.note.includes('$') ? '' : model.pricing.note,
    })),
    voice: {
      liveCallPerMinute: cents(positive('REALTIME_USD_PER_MINUTE', 0.05) * base),
      transcriptionPerMinute: cents(
        positive('OPENAI_TRANSCRIPTION_COST_USD_PER_MINUTE', 0.003) * base,
      ),
    },
    decisionsPerMillionTokens: cents(
      positive('OPENAI_DECISIONS_USD_PER_MILLION', 0.1) * base,
    ),
    computePerHour,
    storagePerGbMonth,
    freeStorageGb,
    transferPerGb: cents(transferCostPerGb * base),
  };
}
