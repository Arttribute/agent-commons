import { NextRequest } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";
import { forProject } from "@/lib/developer-api";

/** The credits an app gives its own people. */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("projectId");
  const { access, refused } = await forProject(id, "usage.read");
  if (!access) return refused;
  return proxyBackend(`/v1/developer/apps/${id}/credits`, { account: access.principalId });
}

export async function PUT(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("projectId");
  const { access, refused } = await forProject(id, "limits.manage");
  if (!access) return refused;
  return proxyBackend(`/v1/developer/apps/${id}/credits`, {
    method: "PUT",
    body: await request.json().catch(() => ({})),
    account: access.principalId,
  });
}
