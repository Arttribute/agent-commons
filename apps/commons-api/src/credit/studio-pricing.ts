/** Studio rates use the plan credit meter. App developers have a separate
 * dollar price list. Keep fractional rates until the whole call is priced. */
export function studioRate(costUsd: number): number | null {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return 0;
  const units = Number(process.env.CREDIT_UNITS_PER_USD || 1000);
  const markup = Number(process.env.MODEL_COST_MARKUP || 2);
  if (!Number.isFinite(units) || units <= 0 || !Number.isFinite(markup) || markup <= 0)
    return null;
  return costUsd * units * markup;
}

export function studioCredits(costUsd: number): number | null {
  const amount = studioRate(costUsd);
  if (amount === null) return null;
  return amount > 0 ? Math.max(1, Math.ceil(amount)) : 0;
}
