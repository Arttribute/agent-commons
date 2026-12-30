import type { LiveTurn } from "@agent-commons/sdk/realtime";

export type VoiceLine = { role: "user" | "assistant"; text: string };

export function chatLines(messages: ReadonlyArray<{ role: string; content: unknown }>): VoiceLine[] {
  const lines: VoiceLine[] = [];
  for (const { role, content } of messages) {
    if (typeof content !== "string" || !content.trim()) continue;
    if (role === "user" || role === "human") lines.push({ role: "user", text: content.trim() });
    if (role === "assistant" || role === "ai") lines.push({ role: "assistant", text: content.trim() });
  }
  return lines;
}

export function voiceLines(turns: LiveTurn[]): VoiceLine[] {
  return turns.filter((turn) => !turn.stopped && turn.text.trim()).map((turn) => ({
    role: turn.who === "user" ? "user" : "assistant",
    text: turn.interrupted ? turn.text.trimEnd() + "…" : turn.text,
  }));
}

/** Keep the rest of the scrollback on screen. The voice endpoint accepts
 * at most ten messages with up to two thousand characters each. */
export function voiceContext(lines: VoiceLine[]) {
  return lines.slice(-10).map(({ role, text }) => ({ role, text: text.trim().slice(0, 2000) }));
}

export const nearLatest = (node: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">) =>
  node.scrollHeight - node.scrollTop - node.clientHeight < 36;
