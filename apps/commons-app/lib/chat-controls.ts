import type { RoutineDraft } from "./setup-drafts";

export type ChatControl = {
  view: "tasks" | "schedule";
  sessionId: string;
  agentId: string;
  draft?: RoutineDraft;
};

export type RegisterDraft = (id: string, decide: (accept: boolean) => void) => () => void;
type Call = { name?: string; status?: string; result?: unknown };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const validId = (v: unknown): v is string => typeof v === "string" && uuid.test(v);

// Use only results of the native function. Disregard model prose, API paths,
// permissions or commands embedded in unrelated tool output.
export function chatControls(calls: Call[], agentId?: string, sessionId?: string): ChatControl[] {
  const controls = new Map<string, ChatControl>();
  for (const call of calls) {
    if (call.name !== "showInChat" || call.status === "error" || !record(call.result)) continue;
    const value = call.result.chatControl;
    if (!record(value) || !agentId || value.agentId !== agentId || !validId(value.sessionId) ||
        (sessionId && value.sessionId !== sessionId)) continue;
    const base = { agentId, sessionId: value.sessionId };
    if (value.view === "tasks") controls.set("tasks", { ...base, view: "tasks" });
    const draft = value.draft;
    if (value.view !== "schedule" || !record(draft) || !validId(draft.id) ||
        typeof draft.title !== "string" || !draft.title.trim() || draft.title.length > 96 ||
        typeof draft.description !== "string" || !draft.description.trim() || draft.description.length > 4000 ||
        typeof draft.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) continue;
    const { cadence, date, day, id, title, description, time } = draft;
    if (cadence !== "daily" && cadence !== "weekly" && cadence !== "weekdays" && cadence !== "once") continue;
    if (cadence === "weekly" && (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6)) continue;
    if (cadence === "once" && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))) continue;
    controls.set(id, { ...base, view: "schedule", draft: {
      id, title, description, time, cadence,
      date: typeof date === "string" ? date : undefined, day: typeof day === "number" ? day : undefined,
    } });
  }
  return Array.from(controls.values()).slice(0, 6);
}

export type VoiceContext = {
  uiContext?: Record<string, unknown>;
  knowledgeMode?: "auto" | "off" | "selected";
  knowledgeSpaceIds?: string[];
  computer?: boolean;
};

// Send the changing viewer position and attached note IDs, never selected text,
// browser query strings, credentials or document contents.
export function voiceContext(context: VoiceContext = {}, preview?: {fileId: string; name?: string}) {
  const { uiContext: page = {}, ...choices } = context;
  const uiContext: Record<string, unknown> = {
    pathname: window.location.pathname,
    pageTitle: document.title.slice(0, 500),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: navigator.language,
  };
  for (const key of ["pageTitle", "timeZone", "locale", "routeName", "resourceType", "resourceId",
    "activeLibraryItemId", "canvasRevisionId", "canvasViewer", "annotationIds"]) {
    if (page[key] != null) uiContext[key] = page[key];
  }
  if (preview) {
    for (const key of ["resourceType", "resourceId", "canvasRevisionId", "canvasViewer", "annotationIds"]) delete uiContext[key];
    uiContext.activeLibraryItemId = preview.fileId;
    uiContext.pageTitle = preview.name || "Library preview";
    uiContext.routeName = "Library preview";
  }
  return { ...choices, uiContext };
}

/** Only jump to a note after the viewer reloads it from the current canvas. */
export function createdAnnotation(calls: Call[] = []) {
  for (const call of [...calls].reverse()) {
    if (call.status === "error" || !record(call.result)) continue;
    const value = call.name === "annotateCanvas" ? call.result :
      call.name === "showInChat" ? call.result.highlight : null;
    if (record(value) && validId(value.annotationId)) return value.annotationId;
  }
}

/** Segments can be interrupted. Keep controls beside the answer to the
 * originating user utterance even if another question has already started. */
export function cardsByTurn<T extends { after: number; toolCalls?: unknown[] }>(
  turns: readonly { who: "agent" | "user"; from: number }[], results: readonly T[],
) {
  const groups = new Map<number, T[]>();
  for (const result of results) {
    if (!result.toolCalls?.length) continue;
    const user = turns.findLastIndex(t => t.who === "user" && t.from <= result.after);
    if (user < 0) continue;
    let index = user;
    while (turns[index + 1]?.who === "agent") index++;
    groups.set(index, [...(groups.get(index) ?? []), result]);
  }
  return groups;
}
