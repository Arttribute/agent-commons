import type { RoutineDraft } from "./setup-drafts";
import type { ArtifactRef } from "./artifacts";
import type { CanvasProjectBundle } from "./canvas";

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
  onPreviewEdit?: (calls?: Call[]) => void;
  knowledgeMode?: "auto" | "off" | "selected";
  knowledgeSpaceIds?: string[];
  computer?: boolean;
};

// Send the changing viewer position and attached note IDs, never selected text,
// browser query strings, credentials or document contents.
export function voiceContext(context: VoiceContext = {}, preview?: {fileId: string; name?: string}) {
  const { uiContext: page = {}, knowledgeMode, knowledgeSpaceIds, computer } = context;
  const uiContext: Record<string, unknown> = {
    pathname: window.location.pathname,
    pageTitle: document.title.slice(0, 500),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: navigator.language,
  };
  if (page.screenActions === true) {
    uiContext.screenActions = true;
    if (typeof page.pathname === "string" && /^\/[a-zA-Z0-9/_-]{1,499}$/.test(page.pathname)) uiContext.pathname = page.pathname;
  }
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
  return { knowledgeMode, knowledgeSpaceIds, computer, uiContext };
}

export type ChatPreview = ArtifactRef & { refresh?: number };

// Re-fetching a media URL restarts playback. Questions about the frame or
// page should leave the viewer where the user paused it.
const canvasWrites = new Set(["addCanvasVersion", "annotateCanvas", "updateCanvasNotes",
  "generateMedia", "editMedia", "generateImage", "writeCodeProjectFiles"]);
export function changedCanvas(calls: Call[] = []) {
  return Array.isArray(calls) && calls.some(c => c.status !== "error" && c.status !== "failed" &&
    !(record(c.result) && c.result.error) && (canvasWrites.has(c.name ?? "") ||
      (c.name === "designArtifact" && record(c.result) && validId(c.result.revisionId)) || !!createdAnnotation([c])));
}

// A version must be a successful native write and still belong to the
// original file's canvas. Never navigate based on file links in model prose.
export async function editedPreview(previous: ChatPreview, calls: Call[] = []): Promise<ChatPreview | undefined> {
  if (!validId(previous.fileId) || !Array.isArray(calls)) return;
  const changes = new Set<string>();
  for (const call of calls) {
    const result = call?.result;
    if (call?.status === "error" || call?.status === "failed" || !record(result) || result.error) continue;
    if (call.name === "writeCodeProjectFiles" && result.libraryItemId === previous.fileId) {
      return { ...previous, refresh: (previous.refresh ?? 0) + 1 };
    }
    if (call.name === "generateMedia" && record(result.artifact) && validId(result.artifact.itemId)) {
      changes.add(result.artifact.itemId);
    } else if ((call.name === "designArtifact" || call.name === "editMedia" || call.name === "addCanvasVersion") &&
        validId(result.fileId) && validId(result.revisionId)) {
      changes.add(result.fileId);
    }
  }
  if (!changes.size) return;
  try {
    const response = await fetch("/api/canvas/projects/open", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artifactId: previous.fileId }),
    });
    if (!response.ok) return;
    const payload = await response.json();
    const { project, revisions }: CanvasProjectBundle = payload.data ?? payload;
    if (!revisions.some(r => r.itemId === previous.fileId) || !changes.has(project.activeItemId)) return;
    const updated = revisions.find(r => r.itemId === project.activeItemId);
    if (!updated) return;
    return { fileId: updated.itemId, name: updated.artifact?.name, mimeType: updated.artifact?.mimeType };
  } catch {
    // Keep the last loaded version available if the refresh could not be verified.
    return;
  }
}

/** Only jump to a note after the viewer reloads it from the current canvas. */
export function createdAnnotation(calls: Call[] = []) {
  for (const call of [...calls].reverse()) {
    if (call.status === "error" || !record(call.result)) continue;
    const value = call.name === "annotateCanvas" || call.name === "designArtifact" ? call.result :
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
