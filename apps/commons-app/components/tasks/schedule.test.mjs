import assert from "node:assert/strict";
import test from "node:test";
import { hasSchedule, isActiveTask, pausedSchedule, resumeNeedsConfirmation, taskStatus } from "./schedule.ts";

const now = Date.parse("2026-12-14T10:00Z");
const before = "2026-12-14T09:00Z";
const later = "2026-12-14T11:00Z";
const once = { status: "pending", scheduledFor: before };
const recurring = { status: "completed", isRecurring: true, cronExpression: "0 9 * * *", nextRunAt: later };
const pause = (task, nextRunAt) => ({ ...task, nextRunAt: null, metadata: { schedulePause: { at: before, nextRunAt } } });

test("a recurring task stays active after a run until the schedule is paused", () => {
  for (const status of ["running", "completed", "failed"]) {
    const task = { ...recurring, status };
    assert(isActiveTask(task));
    const paused = pause(task, later);
    assert(hasSchedule(paused));
    assert.equal(taskStatus(paused), "paused");
    assert.equal(paused.status, status);
    assert.equal(isActiveTask(paused), false);
    assert.equal(pausedSchedule(paused).nextRunAt, later);
    assert.equal(resumeNeedsConfirmation(paused, now), false);
  }
});

test("only overdue one-time tasks require confirmation before resuming", () => {
  assert(hasSchedule(once));
  assert(resumeNeedsConfirmation(pause(once), now));
  assert(resumeNeedsConfirmation(pause(once, before), now));
  assert(!resumeNeedsConfirmation(pause(once, later), now));
  assert(!resumeNeedsConfirmation(pause(recurring, before), now));
  assert(!resumeNeedsConfirmation(once, now));
});

test("immediate, cancelled and finished one-time tasks have no schedule action", () => {
  assert(!hasSchedule({ status: "pending" }));
  assert(!hasSchedule({ ...recurring, status: "cancelled" }));
  for (const status of ["completed", "failed", "running", "cancelled"]) {
    assert(!hasSchedule({ ...once, status }));
  }
});
