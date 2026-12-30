import assert from "node:assert/strict";
import test from "node:test";
import { chatLines, nearLatest, voiceContext, voiceLines } from "./voice-transcript.ts";

test("hands-free mode keeps chat scrollback and sends only recent bounded conversational text", () => {
  const messages = [
    { role: "system", content: "private" }, { role: "tool", content: "tool result" },
    { role: "ai", content: { file: "doc" } }, { role: "user", content: "  " },
    { role: "human", content: " hello " }, { role: "ai", content: "hi" },
  ];
  const lines = chatLines(messages);
  assert.deepEqual(lines, [{ role: "user", text: "hello" }, { role: "assistant", text: "hi" }]);
  const long = [...Array(6).fill(lines).flat(), { role: "user", text: "a".repeat(2400) }];
  const context = voiceContext(long);
  assert.equal(context.length, 10);
  assert.equal(context.at(-1).text.length, 2000);
  assert.equal(long.at(-1).text.length, 2400);
});

test("blocked captions stay out of the transcript and interrupted replies are marked", () => {
  assert.deepEqual(voiceLines([
    { who: "user", text: "Where are we?" },
    { who: "agent", text: "hidden", stopped: true },
    { who: "agent", text: "We were ", interrupted: true },
  ]), [{ role: "user", text: "Where are we?" }, { role: "assistant", text: "We were…" }]);
});

test("new captions follow the bottom and leave people reading history in place", () => {
  assert.equal(nearLatest({ scrollHeight: 1200, clientHeight: 400, scrollTop: 798.5 }), true);
  assert.equal(nearLatest({ scrollHeight: 1200, clientHeight: 400, scrollTop: 300 }), false);
});
