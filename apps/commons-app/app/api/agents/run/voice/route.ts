import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { backendAuthHeaders } from "@/lib/api-headers";

export const maxDuration = 210;

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return new Response(null, { status: 401 });
  const base = process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
  const headers = await backendAuthHeaders({ session });
  if (!base || !headers.Authorization || !headers["x-initiator"]) return new Response(null, { status: 503 });
  const input = z.object({
    id: z.string().uuid(),
    task: z.string().min(1).max(128),
    draftId: z.string().uuid().optional(),
    cameraFrame: z.string().max(240000).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/).optional(),
    uiContext: z.record(z.string(), z.unknown()),
    knowledgeMode: z.enum(["auto", "selected", "off"]).optional(),
    knowledgeSpaceIds: z.array(z.string().uuid()).max(50).optional(),
    computer: z.boolean().optional(),
  }).strict().safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  // Only the provider sideband supplies the utterance. The browser supplies
  // the identifier of work it just received and its current page hints.
  const { id, ...body } = input.data;
  const streaming = request.headers.get("accept")?.includes("text/event-stream");
  const result = await fetch(`${base}/v1/agents/run/voice/${id}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Accept: streaming ? "text/event-stream" : "application/json" },
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(streaming ? 185000 : 22000)]),
    cache: "no-store",
    body: JSON.stringify({ ...body, workspaceId: session.user.workspaceId }),
  });
  if (!result.ok) return new Response(null, { status: result.status });
  if (streaming && result.headers.get("Content-Type")?.includes("text/event-stream")) {
    return new Response(result.body, { headers: {
      "Content-Type": "text/event-stream", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no",
    } });
  }
  return NextResponse.json(await result.json(), { headers: { "Cache-Control": "no-store" } });
}
