import assert from "node:assert/strict";
import test from "node:test";
import { chatControls, voiceContext } from "./chat-controls.ts";

const agentId = "one";
const sessionId = "41234567-89ab-4def-8012-3456789abcde";
const id = "81234567-89ab-4def-8012-3456789abcde";
const draft = { id, title: "Summary", description: "Summarize Gmail", cadence: "weekdays", time: "08:15" };
const call = { name: "showInChat", status: "success", result: { chatControl: { agentId, sessionId, view: "schedule", draft } } };

test("only the intended agent and session can display a valid, deduplicated draft", () => {
  assert.equal(chatControls([call, call], agentId, sessionId).length, 1);
  assert.equal(chatControls([call], "other", sessionId).length, 0);
  assert.equal(chatControls([call], agentId, "other").length, 0);
  for (const extra of [{ status: "error" }, { name: "getMail" }, { result: JSON.stringify(call.result) }]) {
    assert.deepEqual(chatControls([{ ...call, ...extra }], agentId, sessionId), []);
  }
  const invalid = { ...call, result: { chatControl: { ...call.result.chatControl, draft: { ...draft, time: "25:00" } } } };
  assert.deepEqual(chatControls([invalid], agentId, sessionId), []);
});

test("live requests read the current viewer and discard unrelated page or preview data", () => {
  globalThis.window = { location: { pathname: "/library/plan" } };
  globalThis.document = { title: "Planning" };
  const uiContext = { activeLibraryItemId: id, resourceType: "canvas", canvasViewer: { timeMs: 1234 },
    resource: { secret: true }, pathname: "/library?key=private", annotationIds: [sessionId] };
  const input = voiceContext({ uiContext });
  assert.equal(input.uiContext.canvasViewer.timeMs, 1234);
  assert.equal(input.uiContext.pathname, "/library/plan");
  assert.ok(!JSON.stringify(input).includes("secret"));
  const preview = voiceContext({ uiContext }, { fileId: sessionId });
  assert.equal(preview.uiContext.activeLibraryItemId, sessionId);
  assert.ok(!preview.uiContext.annotationIds && !preview.uiContext.canvasViewer);
});

test("late controls stay with their original turn and only verified note tools can request focus", async () => {
  const { cardsByTurn, createdAnnotation } = await import("./chat-controls.ts");
  const answer = { after: 500, toolCalls: [call] };
  const groups = cardsByTurn([{ who: "user", from: 1 }, { who: "agent", from: 600 }, { who: "user", from: 900 }], [answer]);
  assert.deepEqual(groups.get(1), [answer]);
  assert.equal(groups.has(2), false);
  const note = { name: "showInChat", result: { highlight: { annotationId: id } } };
  assert.equal(createdAnnotation([note]), id);
  assert.equal(createdAnnotation([{ ...note, name: "searchLibraryArtifacts" }]), undefined);
  assert.equal(createdAnnotation([{ ...note, status: "error" }]), undefined);
});
