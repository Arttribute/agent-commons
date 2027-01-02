import type { LiveTurn } from "@agent-commons/sdk/realtime";
import { messageText } from "./message-text.ts";

export type VoiceLine = { role: "user" | "assistant"; text: string };

/** A spoken acknowledgement and the reply after a tool returns can arrive
 * as a single caption with no gap. Leave literal code and URLs alone. */
export function spokenReply(text: string) {
  return text.replace(
    /(?:`+[^`]*`+|(?:https?:\/\/|www\.)\S+)|(\b[a-z]{2,}[.!?])(?=(?:I|[A-Z][a-z]+)(?:['’][a-z]+)?\s)/g,
    (match, end) => end ? end + " " : match,
  );
}

export function chatLines(messages: ReadonlyArray<{ role: string; content: unknown; metadata?: unknown }>): VoiceLine[] {
  const lines: VoiceLine[] = [];
  for (const { role, content, metadata } of messages) {
    const text = messageText(content).trim();
    if (!text) continue;
    if (role === "user" || role === "human") lines.push({ role: "user", text });
    if (role === "assistant" || role === "ai") {
      const spoken = text.split(/(?:^|\n)\s*```commons-setup\b/i, 1)[0].trim();
      const voice = metadata && typeof metadata === "object" && "voiceCallId" in metadata;
      if (spoken) lines.push({ role: "assistant", text: voice ? spokenReply(spoken) : spoken });
    }
  }
  return lines;
}

export function voiceLines(turns: LiveTurn[]): VoiceLine[] {
  return turns.filter((turn) => !turn.stopped && turn.text.trim()).map((turn) => ({
    role: turn.who === "user" ? "user" : "assistant",
    text: (turn.who === "agent" ? spokenReply(turn.text) : turn.text).trimEnd() + (turn.interrupted ? "…" : ""),
  }));
}

/** An in-flight session refresh may already include the entire saved call.
 * Deduplicate by call identity, never by the words a person said. */
export function withVoiceMessages<T extends { metadata?: { voiceCallId?: string } }>(history: T[], messages: T[]) {
  const id = messages[0]?.metadata?.voiceCallId;
  return !id || history.some((entry) => entry.metadata?.voiceCallId === id)
    ? history : [...history, ...messages];
}

export const nearLatest = (node: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">) =>
  node.scrollHeight - node.scrollTop - node.clientHeight < 36;
