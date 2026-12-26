import { NextRequest } from "next/server";
import { auth } from "@/auth";
import { proxyBackend } from "@/lib/backend-proxy";

export async function GET() {
  return proxyBackend("/v1/developer/balance");
}

/** Start a payment on Stripe's page. */
export async function POST(request: NextRequest) {
  const session = await auth();
  const email = session?.user?.email;
  return proxyBackend("/v1/developer/balance/checkout", {
    method: "POST",
    body: await request.json().catch(() => ({})),
    session,
    headers: email ? { "x-user-email": email } : undefined,
  });
}

/** Automatic top-ups. */
export async function PUT(request: NextRequest) {
  return proxyBackend("/v1/developer/balance/auto", {
    method: "PUT",
    body: await request.json().catch(() => ({})),
  });
}
