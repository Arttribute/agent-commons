// These two cohorts used the original CommonLab merchant. Match immutable
// identifiers, never a title, a slug that can be reused, or an educator.
const originalCamp = "6af5af81657155841efd3bd9";
const originalCohorts = new Set(["dec-09-11-2026", "dec-17-18-2026"]);

export type PaystackMerchant = "legacy" | "vokali";

export function checkoutMerchant(
  currency: string,
  courseId: string,
  cohortId?: string,
): PaystackMerchant {
  if (currency.toUpperCase() !== "KES") return "legacy";
  if (courseId === originalCamp && cohortId && originalCohorts.has(cohortId))
    return "legacy";
  return "vokali";
}

// Rows written before the migration have no merchant. Never try the other
// account after a failed verification, even if its reference happens to match.
export function storedMerchant(value: unknown): PaystackMerchant {
  if (value === undefined || value === "legacy") return "legacy";
  if (value === "vokali") return value;
  throw new Error("Unknown Paystack merchant");
}

export function paystackKey(merchant: PaystackMerchant) {
  const key =
    merchant === "vokali"
      ? process.env.PAYSTACK_VOKALI_SECRET_KEY
      : process.env.PAYSTACK_SECRET_KEY;
  if (
    !key ||
    !/^sk_(live|test)_\S+$/.test(key) ||
    (process.env.VERCEL_ENV === "production" && !key.startsWith("sk_live_")) ||
    (merchant === "vokali" && key === process.env.PAYSTACK_SECRET_KEY)
  )
    throw new Error(`Paystack is not configured for ${merchant}`);
  return key;
}

export function paystackMode(merchant: PaystackMerchant) {
  return paystackKey(merchant).startsWith("sk_live_") ? "live" : "test";
}
