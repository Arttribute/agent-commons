import { z } from "zod";
import { auth } from "@/auth";
import { backendAuthHeaders } from "@/lib/api-headers";

const phrase = z.object({ text: z.string().trim().min(1).max(600) }).strict();

// Only the call ID and reply text go through the browser. The API selects
// the voice, checks ownership and charges the same account as Realtime.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success || !request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 400 });
  }
  const base = process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
  const session = await auth();
  if (!base || !session?.user?.id) return new Response(null, { status: 401 });
  const headers = await backendAuthHeaders({ session });
  if (!headers.Authorization || !headers["x-initiator"]) return new Response(null, { status: 401 });
  const input = phrase.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  try {
    const audio = await fetch(`${base}/v1/realtime/calls/${id}/speech`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(input.data),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
      cache: "no-store",
    });
    if (!audio.ok) return new Response(null, { status: audio.status });
    if (!audio.body || !audio.headers.get("content-type")?.startsWith("audio/pcm")) {
      return new Response(null, { status: 502 });
    }
    return new Response(audio.body, {
      headers: { "Content-Type": "audio/pcm", "Cache-Control": "private, no-store" },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
