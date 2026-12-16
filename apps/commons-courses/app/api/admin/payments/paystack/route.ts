import { getAppBaseUrl } from "@/lib/app-url";
import { connectDB } from "@/lib/db";
import {
  paystackWebhookDelivery,
  verifyPaystackTransaction,
} from "@/lib/paystack";
import { referenceSchema } from "@/lib/registration-policy";
import Payment from "@/models/Payment";

// Read-only diagnostics for a known programme booking. Never fulfill or resend.
export async function POST(req: Request) {
  const secret = process.env.ADMIN_SECRET;
  if (!secret || req.headers.get("x-admin-secret") !== secret)
    return new Response(null, { status: 401 });
  const body = await req.json().catch(() => null);
  const reference = referenceSchema.safeParse(body?.reference);
  if (!reference.success) return new Response(null, { status: 400 });

  await connectDB();
  const payment = await Payment.findOne({
    provider: "paystack",
    providerReference: reference.data,
    amount: { $gt: 0 },
    "metadata.registration": { $exists: true },
  }).select("status");
  if (!payment) return new Response(null, { status: 404 });

  try {
    const tx = await verifyPaystackTransaction(reference.data);
    const webhook =
      tx.id && tx.status === "success"
        ? await paystackWebhookDelivery(
            tx.id,
            getAppBaseUrl() + "/api/payments/webhook",
          )
        : null;
    return Response.json(
      {
        paymentStatus: payment.status,
        providerStatus: tx.status,
        domain: tx.domain,
        paidAt: tx.paid_at,
        webhook,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Paystack verification unavailable." },
      { status: 502 },
    );
  }
}
