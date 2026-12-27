import { NextRequest } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";
import { forProject } from "@/lib/developer-api";

/** One app's usage, limits and what it is doing now. */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("projectId");
  const { access, refused } = await forProject(id, "usage.read");
  if (!access) return refused;
  const query = new URLSearchParams();
  for (const name of ["from", "to"]) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) query.set(name, value);
  }
  return proxyBackend(`/v1/developer/apps/${id}?${query}`, { account: access.principalId });
}

/** The owner's own lower limits and monthly budget. */
export async function PUT(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("projectId");
  const { access, refused } = await forProject(id, "limits.manage");
  if (!access) return refused;
  return proxyBackend(`/v1/developer/apps/${id}/controls`, {
    method: "PUT",
    body: await request.json().catch(() => ({})),
    account: access.principalId,
  });
}
