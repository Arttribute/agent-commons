import type { ToolCatalogItem } from "./tools/catalog";
import type { Tool } from "@/types/tool";

/** Only the first conversation of a newly created agent gets a setup transcript.
 * Keep a local fallback for Private Local and older servers. Tools, tasks and computer settings are always
 * read from their own APIs. Never replay a mutation when resuming this chat. */
export const setupSteps = ["purpose", "appearance", "tools", "routines", "computer", "review"] as const;
export type SetupStep = (typeof setupSteps)[number];
export type SetupReply = { step: SetupStep; answer: string; after: number; review?: true };

export function nextSetupStep(replies: SetupReply[]): SetupStep | undefined {
  if (replies.length === 5 && !replies[4].review) return;
  return setupSteps[replies.length];
}

export function setupKey(agentId: string, sessionId: string) {
  return `commons:setup:1:${encodeURIComponent(agentId)}:${encodeURIComponent(sessionId)}`;
}

export function readReplies(value: string | null): SetupReply[] {
  const replies: SetupReply[] = [];
  try {
    const data = JSON.parse(value ?? "[]");
    if (!Array.isArray(data)) return replies;
    for (const step of setupSteps) {
      if (step !== nextSetupStep(replies)) break;
      const reply = data[replies.length];
      if (
        !reply ||
        reply.step !== step ||
        !Number.isSafeInteger(reply.after) ||
        reply.after < (replies.at(-1)?.after ?? 0) ||
        typeof reply.answer !== "string" ||
        !reply.answer.trim()
      )
        break;
      replies.push(reply);
    }
  } catch {
    /* An invalid draft starts at the first question. */
  }
  return replies;
}

export function saveSetup(key: string, replies: SetupReply[]) {
  try {
    localStorage.setItem(key, JSON.stringify(replies));
  } catch {
    /* Storage is optional. */
  }
}

export function setupForSession(
  agent: { agentId: string; owner?: string; ownerUserId?: string | null } | null,
  session: {
    agentId: string;
    sessionId: string;
    initiator?: string;
    query?: { metadata?: { agentSetup?: SetupReply[] } };
  } | null,
  sessionId: string,
  userId: string | undefined,
  local: boolean
) {
  if (!userId || !agent || !sessionId || session?.sessionId !== sessionId || session.agentId !== agent.agentId)
    return;
  if (
    !local &&
    (userId.toLowerCase() !== (agent.ownerUserId || agent.owner)?.toLowerCase() ||
      (session.initiator && session.initiator.toLowerCase() !== userId.toLowerCase()))
  )
    return;
  const key = setupKey(agent.agentId, sessionId);
  const saved = session.query?.metadata?.agentSetup;
  if (!local && Array.isArray(saved)) return { key, replies: readReplies(JSON.stringify(saved)), synced: true };
  const params = new URLSearchParams(window.location.search);
  let value: string | null = null;
  try {
    value = localStorage.getItem(key);
  } catch {
    /* The creation URL still works. */
  }
  if (value !== null || (params.get("session") === sessionId && params.get("setup") === "1")) {
    return { key, replies: readReplies(value), synced: false };
  }
}

export type PurposeDraft = { description: string; instructions: string };

// The model streams readable Markdown through normal chat. Only a complete,
// finished assistant proposal is eligible for the explicit approval action.
export function purposeDraft(message?: {
  role: string;
  content: string;
  isStreaming?: boolean;
}): PurposeDraft | undefined {
  if (!message || message.role !== "ai" || message.isStreaming || typeof message.content !== "string") return;
  const lines = message.content.trim().split(/\r?\n/);
  const heading = (line: string) =>
    line
      .trim()
      .replace(/^#{1,4}\s+/, "")
      .replaceAll("**", "")
      .replace(/:$/, "")
      .trim()
      .toLowerCase();
  const descriptionIndex = lines.findIndex((line) => heading(line) === "description");
  if (descriptionIndex < 0) return;
  const promptIndex = lines.findIndex(
    (line, index) => index > descriptionIndex && ["system prompt", "instructions"].includes(heading(line))
  );
  if (promptIndex < 0) return;
  const description = lines
    .slice(descriptionIndex + 1, promptIndex)
    .join("\n")
    .trim();
  const instructions = lines
    .slice(promptIndex + 1)
    .join("\n")
    .trim();
  if (!description || !instructions || description.length > 2000 || instructions.length > 20000) return;
  return { description, instructions };
}

// Older seeded Google tools don't specify scopes in apiSpec. Match the
// permissions offered by the app picker before enabling an action.
const actionScopes: Record<string, string[]> = {
  google_gmail_send_message: ["gmail.send", "gmail.compose", "gmail.modify"],
  google_gmail_search_messages: ["gmail.readonly", "gmail.modify"],
  google_gmail_get_message: ["gmail.readonly", "gmail.modify"],
  google_calendar_create_event: ["calendar.events.owned", "calendar.events", "calendar"],
  google_calendar_list_calendars: ["calendar.calendarlist.readonly", "calendar.readonly", "calendar"],
  google_drive_search_files: ["drive.metadata.readonly", "drive.readonly", "drive"],
  google_sheets_get_values: ["spreadsheets.readonly", "spreadsheets", "drive.readonly", "drive"],
  google_calendar_list_events: ["calendar.events.owned.readonly", "calendar.events.owned", "calendar.events.readonly", "calendar.readonly", "calendar.events", "calendar"],
};

export function awaitingVerification(item: ToolCatalogItem, tool: Tool) {
  if (item.category !== "google_workspace" || !item.pendingScopes?.length) return false;
  // The first entry is the current scope. The rest only cover older grants.
  const primary = Object.hasOwn(actionScopes, tool.name) ? actionScopes[tool.name][0] : undefined;
  const required = new Set(tool.apiSpec?.oauthScopes);
  if (primary) required.add(`https://www.googleapis.com/auth/${primary}`);
  return item.pendingScopes.some((scope) => required.has(scope));
}

export function canUseAction(item: ToolCatalogItem, tool: Tool) {
  if (item.connectionMode !== "oauth") return true;
  if (item.status !== "connected" || awaitingVerification(item, tool)) return false;
  if (item.authProviderKey === "hubspot_mcp") return true;
  const granted = new Set(item.grantedScopes);
  if (item.category !== "google_workspace") {
    return Boolean(tool.apiSpec?.oauthScopes?.length && tool.apiSpec.oauthScopes.every((scope) => granted.has(scope)));
  }
  const currentScope = Object.hasOwn(actionScopes, tool.name) ? actionScopes[tool.name][0] : undefined;
  if (item.disabledScopes?.some(scope => tool.apiSpec?.oauthScopes?.includes(scope) ||
      (currentScope && scope === "https://www.googleapis.com/auth/" + currentScope))) return false;
  if (item.id === "google:gmail" && granted.has("https://mail.google.com/")) return true;
  const alternatives = Object.hasOwn(actionScopes, tool.name) ? actionScopes[tool.name] : undefined;
  if (alternatives) return alternatives.some((scope) => granted.has(`https://www.googleapis.com/auth/${scope}`));
  return Boolean(tool.apiSpec?.oauthScopes?.length && tool.apiSpec.oauthScopes.every((scope) => granted.has(scope)));
}

/** Both actions are needed for an inbox summary, even on a linked account. */
export function canRequestInboxSummary(
  item: ToolCatalogItem,
  assigned: ReadonlyArray<{ toolId: string; isEnabled: boolean }>,
) {
  return item.id === "google:gmail" && ["google_gmail_search_messages", "google_gmail_get_message"].every(name =>
    item.tools?.some(tool => tool.name === name && canUseAction(item, tool) &&
      assigned.some(row => row.toolId === tool.toolId && row.isEnabled === true)));
}

export type Cadence = "once" | "daily" | "weekdays" | "weekly";

/** The cloud scheduler interprets cron in UTC. Shift weekdays along with
 * the hour when the user's local time lands on a different UTC day. */
export function taskSchedule(
  cadence: Cadence,
  time: string,
  date: string,
  day: number,
  local: boolean,
  now = new Date()
) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Choose a time.");
  const [hour, minute] = time.split(":").map(Number);
  if (cadence === "once") {
    const at = new Date(date + "T" + time);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(at > now)) throw new Error("Choose a date and time in the future.");
    const [, month, dayOfMonth] = date.split("-").map(Number);
    if (
      at.getMonth() + 1 !== month ||
      at.getDate() !== dayOfMonth ||
      at.getHours() !== hour ||
      at.getMinutes() !== minute
    )
      throw new Error("Choose a valid date and local time.");
    return { isRecurring: false, scheduledFor: at.toISOString() };
  }
  if (!Number.isInteger(day) || day < 0 || day > 6 || (local && cadence === "weekdays"))
    throw new Error("Choose a valid repeat day.");
  if (!["weekly", "daily", "weekdays"].includes(cadence)) throw new Error("Choose a repeat schedule.");
  const at = new Date(now);
  at.setHours(hour, minute, 0, 0);
  while (
    at <= now ||
    (cadence === "weekly" && at.getDay() !== day) ||
    (cadence === "weekdays" && [0, 6].includes(at.getDay()))
  ) {
    at.setDate(at.getDate() + 1);
    at.setHours(hour, minute, 0, 0);
  }
  if (at.getHours() !== hour || at.getMinutes() !== minute) throw new Error("Choose a valid local time.");
  if (local) return { repeat: cadence, scheduledFor: at.toISOString() };
  const shift = at.getUTCDay() - at.getDay();
  const weekdays = [1, 2, 3, 4, 5].map((d) => (d + shift + 7) % 7).join(",");
  const days = cadence === "weekly" ? at.getUTCDay() : cadence === "weekdays" ? weekdays : "*";
  return {
    isRecurring: true,
    recurringSessionMode: "new",
    cronExpression: `${at.getUTCMinutes()} ${at.getUTCHours()} * * ${days}`,
  };
}

type ActionMode = "never" | "request" | "automatic";

/** The API also applies this to assignments created before the processing hold. */
export function effectiveActionMode(enabled: boolean, saved: ActionMode | null | undefined, write: boolean, privateOnly: boolean): ActionMode {
  if (!enabled || saved === "never") return "never";
  if (privateOnly) return "request";
  return saved ?? (write ? "request" : "automatic");
}

/** Treat unknown operations as writes. HubSpot's contact search is a read-only POST. */
export function isWriteAction(tool: Tool): boolean {
  const spec = tool.apiSpec;
  if (spec?.requiresConfirmation) return true;
  const method = spec?.method?.toUpperCase();
  if (method === "GET" || method === "HEAD") return false;
  return !(method === "POST" && tool.name === "hubspot_search_contacts" && spec?.oauthProviderKey === "hubspot");
}
