/** The same example is metered on the server for every hosted model. */
export type StudioCredits = {
  inputTokens: number;
  outputTokens: number;
  inputPerMillion: number;
  outputPerMillion: number;
  credits: number;
};

type Option = {
  access?: string;
  tier?: string;
  studioCredits?: StudioCredits;
};

export function creditLabel(amount?: number | null) {
  if (amount == null || !Number.isFinite(amount)) return "—";
  return `${amount.toLocaleString("en-US")} ${amount === 1 ? "credit" : "credits"}`;
}

export function pageEstimate(model: Option) {
  if (model.access && model.access !== "ready") return undefined;
  if (model.tier === "free") return 0;
  return model.studioCredits?.credits;
}

export function modelCost(model: Option, compact = false) {
  if (model.access === "own_key") return compact ? "Own key" : "Uses your own key";
  if (model.access === "self_hosted") return compact ? "On device" : "Runs on your computer";
  if (model.access === "unavailable") return "Unavailable";
  if (model.tier === "free") return compact ? "Free" : "Free, with daily limits";
  const amount = pageEstimate(model);
  if (amount == null) return compact ? "—" : "Estimate unavailable";
  return compact ? creditLabel(amount) : `About ${creditLabel(amount)} to summarize a page`;
}

export function byPageCost(a: Option, b: Option) {
  return (pageEstimate(a) ?? Number.MAX_VALUE) - (pageEstimate(b) ?? Number.MAX_VALUE);
}

export const pricingGuide = (modelId: string) =>
  `/models/${modelId.split("/").map(encodeURIComponent).join("/")}#studio-credits`;
