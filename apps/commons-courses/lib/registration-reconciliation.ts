import { verifyRegistrationPayment } from "@/lib/course-registration";
import { connectDB } from "@/lib/db";
import Payment from "@/models/Payment";

const minute = 60_000;
const day = 24 * 60 * minute;
const due = "metadata.registration.nextVerificationAt";

// Check frequently during the seat hold, then taper off for abandoned carts.
// A late success still goes through the normal capacity and discount checks.
function retryAfter(age: number) {
  if (age < 20 * minute) return 2 * minute;
  if (age < 2 * 60 * minute) return 15 * minute;
  if (age < day) return 60 * minute;
  return 6 * 60 * minute;
}

export async function reconcileRegistrationPayments() {
  const now = Date.now();
  await connectDB();
  const pending = {
    provider: "paystack",
    amount: { $gt: 0 },
    status: "pending",
    "metadata.registration.status": "pending",
    [due]: { $lte: new Date(now).toISOString() },
  };
  const payments = await Payment.find(pending)
    .sort({ [due]: 1 })
    .select("providerReference createdAt")
    .limit(24)
    .lean();
  const totals = { checked: 0, confirmed: 0, review: 0, pending: 0, errors: 0 };

  async function check(payment: (typeof payments)[number]) {
    const age = now - payment.createdAt.getTime();
    const next = new Date(now + retryAfter(age)).toISOString();
    try {
      // Claim only a still-due row. Moving the time before the network call
      // prevents overlapping runs and lets interrupted work retry later.
      const claim = await Payment.updateOne(
        { _id: payment._id, ...pending },
        age >= 7 * day ? { $unset: { [due]: "" } } : { $set: { [due]: next } },
        { timestamps: false },
      );
      if (!claim.modifiedCount) return;
      totals.checked++;
      const result = await verifyRegistrationPayment(payment.providerReference);
      if (!result) {
        totals.pending++;
      } else if (result.fulfilled) {
        totals.confirmed++;
      } else if (result.payment?.metadata?.registration?.status === "review") {
        totals.review++;
      } else if (!result.payment || result.payment.status === "pending") {
        throw new Error("Unable to reconcile registration");
      }
    } catch (error) {
      totals.errors++;
      // Provider errors can contain personal information or the receipt reference.
      console.error("Registration verification failed", {
        paymentId: String(payment._id),
        error: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }

  // Leave time for the last verification, database transaction and receipt.
  for (let i = 0; i < payments.length && Date.now() - now < 40_000; i += 4) {
    await Promise.all(payments.slice(i, i + 4).map(check));
  }
  return totals;
}
