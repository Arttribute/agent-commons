import { NextRequest, NextResponse } from "next/server";
import { proxyBackend } from "@/lib/backend-proxy";
import { identityPlatformFetch } from "@/lib/identity-platform";
import { forProject, refuse, relay } from "@/lib/developer-api";

type Entry = { requestId: string };
type Call = { requestId: string };

/**
 * The gateway records every request, and the API records what each one used.
 * They share a request ID, so a log line can show its model, tokens and cost.
 */
export async function GET(request: NextRequest) {
  const query = new URLSearchParams(request.nextUrl.search);
  const projectId = query.get("projectId");
  query.delete("projectId");
  const workspaceId = query.get("workspaceId");
  query.delete("workspaceId");
  const requestId = query.get("requestId");
  const { access, refused } = await forProject(projectId, "logs.read");
  if (!access) return refused;
  if (workspaceId !== null && access.project.workspaceId !== workspaceId) {
    return refuse("This project is no longer in the selected workspace. Refresh the console.", 403);
  }

  const logs = await identityPlatformFetch(
    requestId
      ? `/projects/${projectId}/logs/${encodeURIComponent(requestId)}`
      : `/projects/${projectId}/logs?${query}`,
  );
  if (!logs.ok) return relay(logs);
  const { data } = (await logs.json()) as { data: { requests: Entry[]; next: string | null } | Entry };
  const rows = "requests" in data ? data.requests : [data];

  const calls = new Map<string, Call[]>();
  const ids = rows.map((row) => row.requestId).filter(Boolean);
  if (ids.length) {
    const used = await proxyBackend(
      `/v1/developer/apps/${projectId}/calls?requests=${ids.map(encodeURIComponent).join(",")}`,
      { account: access.principalId },
    );
    // The log still helps when the metering store is slow, so carry on without it.
    if (used.ok)
      for (const call of ((await used.json()).data ?? []) as Call[])
        calls.set(call.requestId, [...(calls.get(call.requestId) ?? []), call]);
  }
  const full = rows.map((row) => ({ ...row, calls: calls.get(row.requestId) ?? [] }));
  return NextResponse.json(
    { data: "requests" in data ? { ...data, requests: full } : full[0] },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
