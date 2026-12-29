import type { LocalConversation } from "@agent-commons/desktop-contract";
import type { SessionItemData } from "@/components/sessions/session-item";

export type CopilotSession = SessionItemData & {
  lastMessageAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
};

export function localCopilotSummary(chat: LocalConversation): CopilotSession {
  const turn = chat.messages.findLast((m) => m.role !== "tool" && (m.content.trim() || m.attachments?.length));
  return {
    sessionId: chat.id, agentId: chat.agentId, title: chat.title,
    lastMessageAt: turn?.createdAt ?? null, createdAt: chat.createdAt, updatedAt: chat.updatedAt,
  };
}

function time(value?: string | null) {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

export function groupCopilotSessions(sessions: CopilotSession[], now = new Date()) {
  const midnight = (daysAgo: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime();
  const today = midnight(0), yesterday = midnight(1), week = midnight(6);
  const sorted = sessions.map((session) => {
    // Older API deployments omit this field. An explicit null means the
    // history has no usable message time, even if the title changed today.
    const last = time(session.lastMessageAt === undefined ? session.updatedAt : session.lastMessageAt);
    return { session, last, fallback: time(session.updatedAt) ?? time(session.createdAt) ?? 0 };
  }).sort((a, b) => Number(b.last !== null) - Number(a.last !== null)
    || (b.last ?? b.fallback) - (a.last ?? a.fallback)
    || a.session.sessionId.localeCompare(b.session.sessionId));

  const groups = new Map<string, CopilotSession[]>();
  for (const { session, last } of sorted) {
    const label = last === null ? "Incomplete chats" : last >= today ? "Today"
      : last >= yesterday ? "Yesterday" : last >= week ? "Last 7 days" : "Older";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(session);
  }
  return Array.from(groups, ([label, items]) => ({ label, items }));
}
