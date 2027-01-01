import assert from "node:assert/strict";
import test from "node:test";
import { displayActivity } from "./artifact-activity.ts";

test("chat activity uses plain language and preserves the typed result for controls", () => {
  const activity = { title: "Using edit Media", toolName: "editMedia", status: "running",
    detail: '{"projectId":"internal"}', payload: { args: { projectId: "internal" } } };
  const displayed = displayActivity(activity);
  assert.equal(displayed.title, "Editing media");
  assert.equal(displayed.detail, undefined);
  assert.equal(displayed.payload, activity.payload);
  assert.equal(displayActivity({ ...activity, status: "failed" }).title, "Media edit failed");
  assert.equal(displayActivity({ ...activity, status: "completed", toolName: "writeCodeProjectFiles" }).title, "Updated project files");
  for (const detail of [activity.detail, "https://files.example/download?token=private", "81234567-89ab-4def-8012-3456789abcde"]) {
    assert.equal(displayActivity({ ...activity, toolName: "other", detail }).detail, undefined);
  }
  assert.equal(displayActivity({ ...activity, toolName: "other", detail: "draft.txt" }).detail, "draft.txt");
});
