"use server";

import { CommonsClient, CommonsError, type LiveCallRequest } from "@agent-commons/sdk";
import { auth } from "@/auth";
import { backendAuthHeaders } from "@/lib/api-headers";

async function realtime() {
  const session = await auth();
  const baseUrl = process.env.NEXT_PUBLIC_NEST_API_BASE_URL;
  if (!session?.user?.id || !baseUrl) return;
  const headers = await backendAuthHeaders({ session });
  if (!headers.Authorization || !headers["x-initiator"]) return;
  const client = new CommonsClient({ baseUrl, maxWaitMs: 0 });
  return { calls: client.realtime, headers };
}

export async function startAgentCall({ agentId, sdp, channel, history }: Pick<LiveCallRequest, "agentId" | "sdp" | "channel" | "history">) {
  const api = await realtime();
  if (!api) return { error: "Sign in again to start voice mode." };
  try {
    const { data } = await api.calls.start({ agentId, sdp, channel, history }, {
      headers: api.headers, signal: AbortSignal.timeout(20000),
    });
    return { ticket: data };
  } catch (error) {
    if (error instanceof CommonsError) {
      if (error.status === 402) return { error: "You need more credits for live voice." };
      if (error.status === 403) return { error: "Hands-free mode is available for agents you own." };
      if (error.status === 429) return { error: "Too many voice sessions. Try again shortly." };
    }
    return { error: "Voice mode could not start. Try again." };
  }
}

export async function endAgentCall(id: string) {
  const api = await realtime();
  if (api) await api.calls.end(id, { headers: api.headers });
}
