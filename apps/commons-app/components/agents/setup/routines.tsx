"use client";

import { useEffect, useState } from "react";
import { CalendarCheck, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { taskSchedule, type Cadence } from "@/lib/agent-setup";
import type { SetupQuestionProps } from "./agent-setup-chat";
import { SetupActions } from "./actions";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const selectStyle = "mt-1 h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm";
type SavedTask = {
  agentId: string;
  sessionId: string;
  taskId: string;
  title: string;
  status: string;
  nextRunAt?: string;
  scheduledFor?: string;
};

export function SetupRoutines({ agentId, sessionId, local, onAnswer }: SetupQuestionProps) {
  const [tasks, setTasks] = useState<SavedTask[]>([]);
  const [draft, setDraft] = useState("");
  const [cadence, setCadence] = useState<Cadence>(local ? "daily" : "weekdays");
  const [day, setDay] = useState(1);
  const [time, setTime] = useState("09:00");
  const [date, setDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    desktopApiFetch(`/api/tasks?sessionId=${encodeURIComponent(sessionId)}`, {
      signal: AbortSignal.timeout(15000),
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload.data)) throw new Error();
        if (active)
          setTasks(
            payload.data.filter(
              (task: SavedTask) =>
                task.sessionId === sessionId && task.agentId === agentId && task.status !== "cancelled"
            )
          );
      })
      .catch(() => {
        if (active) setError("Couldn’t check existing schedules.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId, agentId, local, retry]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !draft.trim()) return;
    setSaving(true);
    setError("");
    try {
      const schedule = taskSchedule(cadence, time, date, day, local);
      const description = draft.trim();
      const response = await desktopApiFetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId,
          sessionId,
          title: description.split("\n")[0].slice(0, 96),
          description,
          executionMode: "single",
          ...schedule,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.data?.taskId) {
        throw new Error(result.error?.message || result.message || "Couldn’t save this schedule.");
      }
      setTasks((list) => [...list, result.data]);
      setDraft("");
      setAdding(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save the schedule.");
    } finally {
      setSaving(false);
    }
  }

  const editing = !tasks.length || adding;
  const year = new Date().getFullYear();
  const changesOffset = new Date(year, 0, 1).getTimezoneOffset() !== new Date(year, 6, 1).getTimezoneOffset();
  return (
    <>
      <div className="max-w-xl space-y-3">
        {tasks.map((task) => {
          const next = task.nextRunAt || task.scheduledFor;
          return (
            <div key={task.taskId} className="flex items-start gap-3 rounded-xl border bg-card p-3">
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
        {loading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Checking schedules…
          </p>
        ) : editing ? (
          <form onSubmit={save} className="space-y-3 rounded-2xl border bg-card p-3.5">
            <label className="block text-sm font-medium">
              Task
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                required
                maxLength={4000}
                placeholder="Summarize my unread emails and flag anything urgent."
                className="mt-1 min-h-20 resize-y font-normal"
              />
            </label>
            <div className="grid grid-cols-2 gap-3 sm:flex">
              <label className="min-w-0 flex-1 text-xs">
                Repeat
                <select
                  value={cadence}
                  onChange={(e) => setCadence(e.target.value as Cadence)}
                  className={selectStyle}
                >
                  <option value="once">Once</option>
                  <option value="daily">Daily</option>
                  {!local && <option value="weekdays">Weekdays</option>}
                  <option value="weekly">Weekly</option>
                </select>
              </label>
              {cadence === "weekly" && (
                <label className="min-w-0 flex-1 text-xs">
                  Day
                  <select value={day} onChange={(e) => setDay(Number(e.target.value))} className={selectStyle}>
                    {days.map((label, value) => (
                      <option key={label} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {cadence === "once" && (
                <label className="min-w-0 flex-1 text-xs">
                  Date
                  <Input
                    type="date"
                    className="mt-1 min-w-0"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
              )}
              <label className="min-w-0 flex-1 text-xs">
                Time
                <Input
                  type="time"
                  required
                  className="mt-1 min-w-0"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              {Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ")}
              {local ? " · Desktop must be running." : " · Runs use credits."}
              {!local &&
                changesOffset &&
                cadence !== "once" &&
                " Repeats use a fixed UTC time, so local time may shift with daylight saving."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" className="gap-1.5 rounded-full" disabled={!draft.trim() || saving}>
                {saving && <Loader2 className="size-4 animate-spin" />}Schedule task
              </Button>
              {adding && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setAdding(false);
                    setError("");
                    setDraft("");
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
        ) : (
          <Button type="button" size="sm" variant="ghost" className="gap-1.5" onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            Add another task
          </Button>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}{" "}
            <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>
              Check saved tasks
            </button>
          </p>
        )}
      </div>
      {!adding && (
        <SetupActions
          onAnswer={onAnswer}
          loading={loading}
          disabled={saving || loading}
          answer={
            tasks.length ? `I’ve scheduled ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}.` : undefined
          }
        />
      )}
    </>
  );
}
