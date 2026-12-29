import type { Task } from "@agent-commons/sdk";

export type TaskStatus = Task["status"] | "paused";

export function pausedSchedule(task: Task): { at: string; nextRunAt?: string } | undefined {
  const pause = task.metadata?.schedulePause;
  return task.status !== "cancelled" && pause?.at ? pause : undefined;
}

export function taskStatus(task: Task): TaskStatus {
  return pausedSchedule(task) ? "paused" : task.status;
}

export function hasSchedule(task: Task) {
  return task.status !== "cancelled" && Boolean(pausedSchedule(task) ||
    (task.isRecurring && task.cronExpression) ||
    (task.status === "pending" && (task.scheduledFor || task.nextRunAt)));
}

export function isActiveTask(task: Task) {
  return !pausedSchedule(task) && (hasSchedule(task) || ["pending", "started", "running"].includes(task.status));
}

export function resumeNeedsConfirmation(task: Task, now = Date.now()) {
  const pause = pausedSchedule(task);
  if (!pause || task.isRecurring) return false;
  const due = Date.parse(pause.nextRunAt || task.scheduledFor || "");
  return !Number.isFinite(due) || due <= now;
}
