import { NextRequest } from "next/server";
import { auth } from "@/auth";
import { proxyBackend } from "@/lib/backend-proxy";
import { forWorkspace } from "@/lib/developer-api";

const workspaceOf = (request: NextRequest) => request.nextUrl.searchParams.get("workspaceId");

export async function GET(request: NextRequest) {
  const { access, refused } = await forWorkspace(workspaceOf(request), "billing.read");
  if (!access) return refused;
  return proxyBackend("/v1/developer/balance", { account: access.principalId });
}

/** Start a payment on Stripe's page. */
export async function POST(request: NextRequest) {
  const { access, refused } = await forWorkspace(workspaceOf(request), "billing.manage");
  if (!access) return refused;
  const session = await auth();
  const email = session?.user?.email;
  return proxyBackend("/v1/developer/balance/checkout", {
    method: "POST",
    body: await request.json().catch(() => ({})),
    session,
    headers: email ? { "x-user-email": email } : undefined,
    account: access.principalId,
  });
}

/** Who gets the receipts. */
export async function PATCH(request: NextRequest) {
  const { access, refused } = await forWorkspace(workspaceOf(request), "billing.manage");
  if (!access) return refused;
  const { email } = await request.json().catch(() => ({}));
  return proxyBackend("/v1/developer/balance/contact", { method: "PUT", body: { email }, account: access.principalId });
}

/** Forgets the saved card. Automatic top-ups stop with it. */
export async function DELETE(request: NextRequest) {
  const { access, refused } = await forWorkspace(workspaceOf(request), "billing.manage");
  if (!access) return refused;
  return proxyBackend("/v1/developer/balance/card", { method: "DELETE", account: access.principalId });
}

/** Automatic top-ups. */
export async function PUT(request: NextRequest) {
  const { access, refused } = await forWorkspace(workspaceOf(request), "billing.manage");
  if (!access) return refused;
  return proxyBackend("/v1/developer/balance/auto", {
    method: "PUT",
    body: await request.json().catch(() => ({})),
    account: access.principalId,
  });
}
