import assert from "node:assert/strict";
import test from "node:test";
import { appendFrame, browserFrame, voiceResult } from "./browser-checks.ts";

const frame = {
  agentId: "agent", checkId: "81234567-89ab-4def-8012-3456789abcde",
  name: "Counter", label: "Clicking the control", index: 1, state: "running",
  image: "data:image/jpeg;base64,YWJj", pointer: { x: 0.2, y: 0.5 },
};

test("frames reject other agents, remote images, oversized data and invalid click coordinates", () => {
  assert.equal(browserFrame(frame, "other"), undefined);
  for (const image of ["https://example.org", "data:image/svg+xml,test", frame.image + "A".repeat(250000)]) {
    assert.equal(browserFrame({ ...frame, image }, "agent"), undefined);
  }
  assert.equal(browserFrame({ ...frame, pointer: { x: -1, y: 0 } }, "agent").pointer, undefined);
  assert.deepEqual(browserFrame(frame, "agent"), frame);
});

test("newer steps follow the same test only, with the final frame preserved for review", () => {
  const first = appendFrame([], frame, "session");
  assert.equal(appendFrame(first, frame, "session"), first);
  const final = { ...frame, index: 2, state: "passed", image: undefined, pointer: undefined };
  assert.equal(appendFrame(first, final, "other"), first);
  const complete = appendFrame(first, final, "session");
  assert.equal(complete[0].frames.at(-1).image, frame.image);
  assert.equal(complete[0].frames.at(-1).pointer, undefined);
  assert.equal(appendFrame(complete, { ...frame, index: 3 }, "session"), complete);
});

test("voice shows the browser before completion and supports split events and polling", async () => {
  const encoder = new TextEncoder();
  let controller;
  const stream = new ReadableStream({ start(c) { controller = c; } });
  const response = new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  const value = { data: { task: "work", text: "Done" } };
  const seen = [];
  const answer = voiceResult(response, event => seen.push(event));
  controller.enqueue(encoder.encode('data: {"pending":true}\n\ndata: {"browser'));
  controller.enqueue(encoder.encode('Check":' + JSON.stringify(frame) + '}\r\n\r\n'));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(seen, [frame]);
  controller.enqueue(encoder.encode("data: " + JSON.stringify(value) + "\n\n"));
  controller.close();
  assert.deepEqual(await answer, value);
  assert.deepEqual(await voiceResult(Response.json(value), assert.fail), value);
  await assert.rejects(voiceResult(new Response("data: {", {
    headers: { "Content-Type": "text/event-stream" },
  }), assert.fail));
});


test("only live action events can request a screen operation, independently of browser test captures", async () => {
  const request = { action: { action: "open", destination: "library" }, requestId: "live" };
  const result = { data: { task: "test", toolCalls: [{ result: { screenRequest: { requestId: "replayed" } } }] } };
  const body = [{ screenRequest: request }, result].map(event => "data: " + JSON.stringify(event) + "\n\n").join("");
  const seen = [];
  const response = new Response(body, { headers: { "content-type": "text/event-stream" } });
  assert.deepEqual(await voiceResult(response, assert.fail, event => seen.push(event)), result);
  assert.deepEqual(await voiceResult(Response.json(result), assert.fail, assert.fail), result);
  assert.deepEqual(seen,[request]);
});
