import assert from "node:assert/strict";
import test from "node:test";
import { chatLines, nearLatest, withVoiceMessages, voiceLines } from "./voice-transcript.ts";

test("hands-free history keeps the setup reply without its editing data", () => {
  const text = "I’ll sort your inbox.";
  assert.deepEqual(chatLines([{ role: "ai", content: text + '\n```commons-setup\n{"instructions":"Draft"}\n```' }]),
    [{ role: "assistant", text }]);
});

test("hands-free mode keeps conversational scrollback", () => {
  const messages = [
    { role: "system", content: "private" }, { role: "tool", content: "tool result" },
    { role: "ai", content: { file: "doc" } }, { role: "user", content: "  " },
    { role: "human", content: " hello " },
    { role: "ai", content: [{ type: "text", text: "hi" }, { type: "tool_use", text: "ignore" }] },
  ];
  const lines = chatLines(messages);
  assert.deepEqual(lines, [{ role: "user", text: "hello" }, { role: "assistant", text: "hi" }]);
});

test("typed and spoken turns are one ordered history even after a refresh or a repeated close", () => {
  const typed = { role: "human", content: "Continue" };
  const spoken = ["human", "ai"].map((role) => ({ role, content: "Continue", metadata: { voiceCallId: "A" } }));
  const history = withVoiceMessages([typed], spoken);
  assert.deepEqual(history, [typed, ...spoken]);
  assert.equal(withVoiceMessages(history, spoken), history);
  const resumed = withVoiceMessages([...history, typed], [{ ...spoken[0], metadata: { voiceCallId: "B" } }]);
  assert.deepEqual(chatLines(resumed).map((line) => line.role), ["user", "user", "assistant", "user", "user"]);
});

test("blocked captions stay out of the transcript and interrupted replies are marked", () => {
  assert.deepEqual(voiceLines([
    { who: "user", text: "Where are we?" },
    { who: "agent", text: "hidden", stopped: true },
    { who: "agent", text: "We were ", interrupted: true },
  ]), [{ role: "user", text: "Where are we?" }, { role: "assistant", text: "We were…" }]);
});

test("the spoken lead-in and the answer stay separate in live and reopened chats", () => {
  const content = "Let me look.I see it.Projects is open. Try https://docs.Example or `a.Test`";
  const expected = "Let me look. I see it. Projects is open. Try https://docs.Example or `a.Test`";
  assert.equal(voiceLines([{ who: "agent", text: content }])[0].text, expected);
  assert.equal(chatLines([{ role: "ai", content, metadata: { voiceCallId: "A" } }])[0].text, expected);
  assert.equal(chatLines([{ role: "ai", content }])[0].text, content);
  assert.equal(voiceLines([{ who: "user", text: content }])[0].text, content);
});

test("new captions follow the bottom and leave people reading history in place", () => {
  assert.equal(nearLatest({ scrollHeight: 1200, clientHeight: 400, scrollTop: 798.5 }), true);
  assert.equal(nearLatest({ scrollHeight: 1200, clientHeight: 400, scrollTop: 300 }), false);
});
