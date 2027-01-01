"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarCheck, ChevronDown, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { taskSchedule, type Cadence } from "@/lib/agent-setup";
import { routineLabel, type RoutineDraft } from "@/lib/setup-drafts";
import type { RegisterDraft } from "@/lib/chat-controls";
import type { SetupQuestionProps } from "./agent-setup-chat";
import { SetupActions } from "./actions";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const selectStyle = "mt-1 h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm";
type SavedTask = {
  agentId: string; sessionId: string; taskId: string; title: string; status: string;
  isRecurring?: boolean; nextRunAt?: string; scheduledFor?: string; context?: { setupDraft?: string };
};

function DraftTask({ initial, local, busy, onAccept, onReject, register }: {
  register?: RegisterDraft;
  initial: RoutineDraft; local: boolean; busy: boolean;
  onAccept: (draft: RoutineDraft) => void; onReject: () => void;
}) {
  const [draft, change] = useState(initial);
  const [open, expand] = useState(!initial.title);
  const label = routineLabel(draft, local);
  const handlers = useRef({ onAccept, onReject });
  handlers.current = { onAccept, onReject };
  const [edited, setEdited] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!register) return;
    const timer = setTimeout(() => setExpired(true), 60000);
    return () => clearTimeout(timer);
  }, [register]);
  const card = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!register || !card.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= 0.95), { threshold: 0.95 });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [register]);
  const canSpeak = !!register && visible && !busy && !open && !!label && !edited && !expired;
  useEffect(() => {
    if (!canSpeak) return;
    return register?.(draft.id, accept => accept ? handlers.current.onAccept(draft) : handlers.current.onReject());
  }, [canSpeak, register, draft]);
  const name = initial.title || "New task";
  return (
    <article ref={card} className="space-y-2 rounded-xl border bg-card p-3" aria-label={name}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium">{draft.title || name}</p>
          {!open && draft.description !== draft.title && (
            <p className={`mt-0.5 break-words text-xs leading-4 text-muted-foreground ${register ? "" : "line-clamp-2"}`}>{draft.description}</p>
          )}
          <p className="mt-1 text-xs leading-4 text-muted-foreground">{label || "Needs a schedule"}</p>
        </div>
        <button type="button" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" title="Reject"
          aria-label={`Reject ${name}`} disabled={busy} onClick={onReject}><X className="size-4" /></button>
      </div>
      {open && (
        <fieldset onChange={() => setEdited(true)} disabled={busy} className="min-w-0 space-y-3 py-1">
          <label className="block text-xs font-medium">Task name
            <Input value={draft.title} maxLength={96} className="mt-1 font-normal" onChange={(e) => change({ ...draft, title: e.target.value })} />
          </label>
          <label className="block text-xs font-medium">What I should do
            <Textarea value={draft.description} maxLength={4000} className="mt-1 min-h-20 font-normal"
              onChange={(e) => change({ ...draft, description: e.target.value })} />
          </label>
          <div className="grid grid-cols-2 gap-3 sm:flex">
            <label className="min-w-0 flex-1 text-xs">Repeat
              <select className={selectStyle} value={draft.cadence ?? ""}
                onChange={(e) => change({ ...draft, cadence: e.target.value as Cadence })}>
                <option disabled value="">Choose</option>
                <option value="once">Once</option>
                <option value="daily">Daily</option>
                {!local && <option value="weekdays">Weekdays</option>}
                <option value="weekly">Weekly</option>
              </select>
            </label>
            {draft.cadence === "weekly" && <label className="min-w-0 flex-1 text-xs">Day
              <select className={selectStyle} value={draft.day ?? ""} onChange={(e) => change({ ...draft, day: Number(e.target.value) })}>
                <option disabled value="">Choose</option>
                {days.map((day, index) => <option key={day} value={index}>{day}</option>)}
              </select>
            </label>}
            {draft.cadence === "once" && <label className="min-w-0 flex-1 text-xs">Date
              <Input type="date" className="mt-1" value={draft.date ?? ""} onChange={(e) => change({ ...draft, date: e.target.value })} />
            </label>}
            <label className="min-w-0 flex-1 text-xs">Time
              <Input type="time" className="mt-1" value={draft.time ?? ""} onChange={(e) => change({ ...draft, time: e.target.value })} />
            </label>
          </div>
        </fieldset>
      )}
      {register && !edited && !expired && !open && <p className="min-h-4 text-xs text-muted-foreground">
        {canSpeak ? "Say “confirm schedule” or “cancel schedule”." : "Review the full draft to confirm by voice."}
      </p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" className="rounded-full" type="button"
          disabled={busy || !label || !draft.title.trim() || !draft.description.trim()}
          onClick={() => onAccept(draft)}>Accept</Button>
        <Button size="sm" className="gap-1 rounded-full" variant="ghost" type="button" aria-expanded={open}
          disabled={busy} onClick={() => expand(!open)}>
          {open ? "Hide details" : "View and edit"}<ChevronDown className={open ? "size-3.5 rotate-180" : "size-3.5"} />
        </Button>
      </div>
    </article>
  );
}

export function SetupRoutines({ agentId, sessionId, local, onAnswer, standalone, suggestions = [], inline, register }: SetupQuestionProps & {
  inline?: "tasks" | "schedule"; register?: RegisterDraft;
}) {
  const [tasks, setTasks] = useState<SavedTask[]>([]);
  const [adding, setAdding] = useState<RoutineDraft>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const savingRef = useRef(false);
  const key = `commons:setup:rejected:${agentId}:${sessionId}`;
  const [rejected, setRejected] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(ids)) return ids.filter((id) => typeof id === "string");
    } catch { /* Storage is optional. */ }
    return [];
  });

  function reject(ids: string[]) {
    setRejected(ids);
    try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* Optional. */ }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const filter = inline === "tasks" ? `agentId=${encodeURIComponent(agentId)}` : `sessionId=${encodeURIComponent(sessionId)}`;
    desktopApiFetch(`/api/tasks?${filter}`, { signal: AbortSignal.timeout(15000) })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload.data)) throw new Error();
        if (active) setTasks(payload.data.filter((t: SavedTask) =>
          (inline === "tasks" ? !!(t.nextRunAt || t.scheduledFor || t.isRecurring) : t.sessionId === sessionId) &&
          t.agentId === agentId && t.status !== "cancelled"));
      })
      .catch(() => { if (active) setError("Couldn’t check existing schedules."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [sessionId, agentId, retry, inline]);

  async function save(draft: RoutineDraft) {
    if (savingRef.current || !draft.cadence || !draft.title.trim() || !draft.description.trim()) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const schedule = taskSchedule(draft.cadence, draft.time ?? "", draft.date ?? "",
        draft.cadence === "weekly" ? draft.day ?? -1 : 0, local);
      const response = await desktopApiFetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId, sessionId, title: draft.title.trim(), description: draft.description.trim(),
          executionMode: "single", ...schedule,
          ...(!local && !standalone && { context: { setupDraft: draft.id } }),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.data?.taskId) {
        throw new Error(result.error?.message || result.message || "Couldn’t save this schedule.");
      }
      setTasks((list) => [...list, { ...result.data, context: { setupDraft: draft.id } }]);
      if (adding?.id === draft.id) setAdding(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save the schedule.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const visible = inline === "schedule" ? tasks.filter(t => suggestions.some(d => d.id === t.context?.setupDraft)) : tasks;
  const proposed = suggestions.filter((draft) => !tasks.some((t) =>
    t.context?.setupDraft ? t.context.setupDraft === draft.id : !inline && t.title === draft.title));
  const drafts = proposed.filter((draft) => !rejected.includes(draft.id));
  if (adding) drafts.push(adding);
  const dismissed = proposed.filter((d) => rejected.includes(d.id));
  const year = new Date().getFullYear();
  const changesOffset = new Date(year, 0, 1).getTimezoneOffset() !== new Date(year, 6, 1).getTimezoneOffset();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ");
  return (
    <>
      <div className="max-w-xl space-y-2.5">
        {inline === "tasks" && <h4 className="text-sm font-medium">Scheduled tasks</h4>}
        {visible.map((task) => {
          const next = task.nextRunAt || task.scheduledFor;
          return (
            <div key={task.taskId} className="flex items-start gap-2 rounded-xl bg-muted/50 p-3">
              <CalendarCheck className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">{task.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {next ? `Next run · ${new Date(next).toLocaleString()}` : "Saved to Tasks"}
                </p>
              </div>
            </div>
          );
        })}
        {loading ? <p role="status" className="text-sm text-muted-foreground">Checking schedules…</p> : (
          <>
            {drafts.length > 0 ? (
              <p className="text-xs leading-5 text-muted-foreground">
                {zone} · {local ? "Desktop must be running." : "Accept to schedule. Runs use credits."}
                {!local && changesOffset && " Repeats use fixed UTC times and may shift with daylight saving."}
              </p>
            ) : !visible.length && !dismissed.length && !error && (
              <p className="text-sm leading-5 text-muted-foreground">{inline ? "No schedules yet. Tell me what to do and when." : "Describe it in chat. I’ll draft a schedule for you to check."}</p>
            )}
            {drafts.map((draft) => (
              <DraftTask register={draft === adding ? undefined : register} key={JSON.stringify(draft)} initial={draft} local={local} busy={saving || !!error}
                onAccept={(item) => void save(item)}
                onReject={() => draft === adding ? setAdding(undefined) : reject([...rejected, draft.id])} />
            ))}
            {saving && <p role="status" className="flex items-center gap-2 text-xs"><Loader2 className="size-4 animate-spin" />Scheduling…</p>}
            <div className="flex flex-wrap gap-3 text-xs">
              {!adding && inline !== "schedule" && <button type="button" className="inline-flex items-center gap-1 py-1 hover:underline" disabled={saving || !!error}
                onClick={() => setAdding({ id: crypto.randomUUID(), title: "", description: "", cadence: "daily" })}>
                <Plus className="size-3.5" />Add manually
              </button>}
              {dismissed.length > 0 && <button type="button" className="text-muted-foreground hover:underline" disabled={saving}
                onClick={() => reject([])}>Restore dismissed ({dismissed.length})</button>}
            </div>
          </>
        )}
        {error && <p role="alert" className="text-sm text-destructive">
          {error} <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>Check saved tasks</button>
        </p>}
      </div>
      {!inline && <SetupActions onAnswer={onAnswer} loading={loading} disabled={saving || loading}
        answer={tasks.length ? `I’ve scheduled ${tasks.length === 1 ? tasks[0].title : `${tasks.length} tasks`}.${drafts.length ? " Skip the other drafts." : ""}`.slice(0, 230)
          : dismissed.length && !drafts.length ? "Skip these routines." : undefined} />}
    </>
  );
}
