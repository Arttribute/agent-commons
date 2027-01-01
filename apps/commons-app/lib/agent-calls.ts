"use server";

import { CommonsClient, CommonsError, type LiveCallRequest } from "@agent-commons/sdk";
import { z } from "zod";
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

type ChatOffer = Pick<LiveCallRequest, "agentId" | "sdp" | "channel"> & { sessionId?: string; projectId?: string };

export async function startAgentCall({ agentId, sdp, channel, sessionId, projectId }: ChatOffer) {
  const api = await realtime();
  if (!api) return { error: "Sign in again to start voice mode." };
  try {
    // This opt-in belongs to the signed-in app. The API resolves the saved
    // chat and its context before it opens a metered connection.
    const request = { agentId, sdp, channel, chat: sessionId ? { sessionId } : { projectId } };
    const options = { headers: api.headers, signal: AbortSignal.timeout(20000) };
    const interactive = { ...request, chat: { ...request.chat, actions: true } };
    const { data } = await api.calls.start(interactive, options).catch(error => {
      // During a rolling deployment an old API replica can reject the new
      // field before opening a call. Never retry a possibly metered offer.
      if (error instanceof CommonsError && error.status === 400 && error.message.includes("Invalid call offer"))
        return api.calls.start(request, options);
      throw error;
    });
    return { ticket: data };
  } catch (error) {
    if (error instanceof CommonsError) {
      if (error.status === 400 && error.message.includes("ElevenLabs")) return { error: "This ElevenLabs voice is unavailable. Choose another voice in the agent’s profile." };
      if (error.status === 402) return { error: "You need more credits for live voice." };
      if (error.status === 403) return { error: "Hands-free mode is available for agents you own." };
      if (error.status === 404) return { error: "This chat or project is no longer available." };
      if (error.status === 429) return { error: "Too many voice sessions. Try again shortly." };
    }
    return { error: "Voice mode could not start. Try again." };
  }
}

const savedChat = z.object({
  sessionId: z.string().uuid(),
  title: z.string().nullable(),
  messages: z.array(z.object({
    role: z.enum(["human", "ai"]),
    content: z.string(),
    timestamp: z.string(),
    metadata: z.object({ source: z.literal("voice"), voiceCallId: z.string().uuid() }).passthrough(),
  })).min(1),
}).nullable();

export async function endAgentCall(id: string) {
  try {
    const api = await realtime();
    if (!api) return false as const;
    const { data } = await api.calls.end(id, { headers: api.headers, signal: AbortSignal.timeout(20000) });
    return savedChat.parse("chat" in data ? data.chat : undefined);
  } catch {
    // A null receipt means silence. A missing receipt needs a retry.
    return false as const;
  }
}
