import { backendAuthHeaders } from "@/lib/api-headers";
import { requireCurrentCommonsUser } from "@/lib/current-user";

export function assistanceEndpoint(endpoint: "chat-sources" | "screen-receipt") {
  return async (request: Request, context: { params: Promise<{ agentId: string }> }) => {
    const base = process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
    const { user } = await requireCurrentCommonsUser();
    if (!user) return new Response(null, { status: 401 });
    if (!base) return new Response(null, { status: 503 });
    const { agentId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,160}$/.test(agentId)) return new Response(null, { status: 400 });
    const body = request.method === "GET" ? undefined : await request.text();
    if (body && body.length > 40000) return new Response(null, { status: 413 });
    const url = new URL(`${base}/v1/agents/${agentId}/${endpoint}`);
    if (endpoint === "chat-sources" && user.workspaceId) url.searchParams.set("workspaceId", user.workspaceId);
    const result = await fetch(url, {
      method: request.method, cache: "no-store", body, signal: request.signal,
      headers: { ...await backendAuthHeaders(), "x-initiator": user.userId, "Content-Type": "application/json" },
    });
    return Response.json(result.ok ? await result.json() : { error: "Unavailable" }, {
      status: result.status, headers: { "Cache-Control": "private, no-store" },
    });
  };
}
