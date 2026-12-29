import type { NextRequest } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";
import { forWorkspace, refuse } from "@/lib/developer-api";

/** Workspace activity never defaults to the caller's personal account. */
export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams;
  const workspaceId = search.get("workspaceId");
  const view = search.get("view");
  if (!workspaceId || (view !== "agents" && view !== "workflows")) {
    return refuse("Choose a workspace and log view");
  }
  const { access, refused } = await forWorkspace(workspaceId, "logs.read");
  if (!access) return refused;

  const query = new URLSearchParams({ workspaceId, view });
  for (const key of ["source", "range"]) {
    const value = search.get(key);
    if (value) query.set(key, value);
  }
  return proxyBackend(`/v1/developer/logs/activity?${query}`, { account: access.principalId });
}
