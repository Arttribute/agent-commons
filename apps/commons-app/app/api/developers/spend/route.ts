import { NextRequest } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";
import { forWorkspace } from "@/lib/developer-api";

/** Spending across every app the workspace pays for. */
export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams;
  const { access, refused } = await forWorkspace(search.get("workspaceId"), "usage.read");
  if (!access) return refused;
  const query = new URLSearchParams();
  for (const name of ["from", "to"]) {
    const value = search.get(name);
    if (value) query.set(name, value);
  }
  return proxyBackend(`/v1/developer/usage?${query}`, { account: access.principalId });
}
