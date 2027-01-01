import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { backendAuthHeaders } from "@/lib/api-headers";

export const maxDuration = 30;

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
    uiContext: z.record(z.string(), z.unknown()),
    knowledgeMode: z.enum(["auto", "selected", "off"]).optional(),
    knowledgeSpaceIds: z.array(z.string().uuid()).max(50).optional(),
    computer: z.boolean().optional(),
  }).strict().safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  // Only the provider sideband supplies the utterance. The browser supplies
  // the identifier of work it just received and its current page hints.
  const { id, ...body } = input.data;
  const result = await fetch(`${base}/v1/agents/run/voice/${id}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(22000),
    body: JSON.stringify({ ...body, workspaceId: session.user.workspaceId }),
  });
  if (!result.ok) return new Response(null, { status: result.status });
  return NextResponse.json(await result.json(), { headers: { "Cache-Control": "no-store" } });
}
