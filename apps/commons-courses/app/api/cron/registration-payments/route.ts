import { reconcileRegistrationPayments } from "@/lib/registration-reconciliation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  const totals = await reconcileRegistrationPayments();
  if (totals.checked || totals.errors)
    console.info("Paystack registration checks", totals);
  return Response.json(totals, {
    status: totals.errors ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
