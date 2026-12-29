import assert from "node:assert/strict";
import test from "node:test";
import { groupCopilotSessions, localCopilotSummary } from "./copilot-recents.ts";

const now = new Date(2026, 11, 29, 12);
const date = (day, hour = 8) => new Date(2026, 11, day, hour).toISOString();
const chat = (sessionId, lastMessageAt, updatedAt) => ({ sessionId, lastMessageAt, updatedAt, title: "New chat" });
const groups = (rows) => groupCopilotSessions(rows, now).map(({ label, items }) => [label, items.map((item) => item.sessionId)]);

test("message time outranks edits, placeholder titles and missing updates", () => {
  assert.deepEqual(groups([
    chat("empty", null, date(29, 11)), chat("renamed", date(1), date(29, 10)),
    chat("broken", "invalid", null), chat("latest", date(29, 11), null),
    chat("morning", date(29)), chat("previous", date(28)), chat("week", date(23)),
  ]), [
    ["Today", ["latest", "morning"]], ["Yesterday", ["previous"]], ["Last 7 days", ["week"]],
    ["Older", ["renamed"]], ["Incomplete chats", ["empty", "broken"]],
  ]);
});

test("during a rolling deploy, missing update times still sort last and ties are stable", () => {
  assert.deepEqual(groups([{sessionId: "empty", updatedAt: null, createdAt: date(29)}, ...["b","a"].map(
    (sessionId) => ({sessionId, updatedAt: date(28)}),
  )]), [["Yesterday", ["a", "b"]], ["Incomplete chats", ["empty"]]]);
  assert.deepEqual(groups([]), []);
});

test("local recents ignore tool activity and keep attachment-only turns", () => {
  const tool = { role: "tool", createdAt: date(29) };
  const summary = localCopilotSummary({ id: "a", messages: [
    { role: "user", content: "", attachments: [{}], createdAt: date(28) }, tool,
  ] });
  assert.equal(summary.lastMessageAt, date(28));
  assert.equal(localCopilotSummary({id: "b", messages: [tool]}).lastMessageAt, null);
});
