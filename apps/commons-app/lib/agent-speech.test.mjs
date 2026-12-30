import assert from "node:assert/strict";
import { setImmediate as nextTick } from "node:timers/promises";
import test from "node:test";
import { phraseLength, playAgentSpeech, readPcm } from "./agent-speech.ts";

test("send a complete phrase, wait for incomplete words and bound long captions", () => {
  assert.equal(phraseLength("Hello. Are y"), 6);
  assert.equal(phraseLength("First wor"), 0);
  assert.equal(phraseLength("Last word", true), 9);
  assert.equal(phraseLength("3.14"), 0);
  assert.ok(phraseLength("💡".repeat(600)) <= 600);
});

test("stream mono little-endian samples across arbitrary network chunk boundaries", async () => {
  const stream = new ReadableStream({
    start(controller) {
      for (const bytes of [[0, 128, 255], [127, 0], [64]]) controller.enqueue(Uint8Array.from(bytes));
      controller.close();
    },
  });
  const samples = [];
  await readPcm(stream, (chunk) => samples.push(...chunk));
  assert.deepEqual(samples, [-1, 32767 / 32768, 0.5]);
  await assert.rejects(readPcm(new Response(new Uint8Array([1])).body, () => {}));
});

function playback(t, request) {
  const audio = [], phases = [], errors = [];
  const context = {
    currentTime: 2, destination: {},
    createAnalyser: () => ({ connect() {}, disconnect() {}, getFloatTimeDomainData() {} }),
    createBuffer: (_, length, rate) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => ({
      connect() {}, disconnect() {}, start(at) { audio.push(this); this.at = at; }, stop() { this.stopped = true; },
    }),
  };
  let caption;
  const live = {
    id: "call", context, turns: [],
    on(name, handler) { assert.equal(name, "caption"); caption = handler; return () => { caption = null; }; },
  };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/realtime/calls/call/speech");
    requests.push({ ...JSON.parse(options.body), signal: options.signal });
    return request?.(options) ?? new Response(new Uint8Array(24000), { headers: { "Content-Type": "audio/pcm" } });
  });
  const release = playAgentSpeech(live, { set() {}, cue() {}, levels: {} }, (phase) => phases.push(phase), (error) => errors.push(error));
  t.after(release);
  return { audio, phases, requests, errors, caption, release };
}

test("growing captions are spoken once in order and an interruption clears scheduled sound", async (t) => {
  const { audio, phases, requests, errors, caption } = playback(t);
  const agent = { id: 1, who: "agent", from: 0, text: "Let's" };
  caption(agent);
  agent.text += " start. First";
  caption(agent);
  agent.text += " step.";
  caption(agent);
  caption(agent);
  await nextTick();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.map((r) => r.text), ["Let's start.", "First step."]);
  assert.equal(audio.length, 2);
  assert.equal(audio[1].at, audio[0].at + 0.5);
  assert.equal(phases.at(-1), "speaking");
  caption({ who: "user", text: "Stop please", to: 150 });
  assert.equal(phases.at(-1), "hearing");
  assert.ok(audio.every((s) => s.stopped));
  assert.ok(requests.every((r) => r.signal.aborted));
});

test("leaving hands-free cancels pending speech and no stale audio can start", async (t) => {
  let done;
  const { audio, errors, caption, requests, release } = playback(t, () => new Promise((resolve) => { done = resolve; }));
  caption({ id: 1, who: "agent", text: "Hello. More." });
  await nextTick();
  release();
  done(new Response(new Uint8Array(4), { headers: { "Content-Type": "audio/pcm" } }));
  await nextTick();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].signal.aborted, true);
  assert.deepEqual(audio, []);
  assert.deepEqual(errors, []);
});

test("a rejected speech charge is reported with no audio fallback", async (t) => {
  const { errors, audio, caption } = playback(t, () => new Response(null, { status: 402 }));
  caption({ id: 1, who: "agent", text: "Hi." });
  await nextTick();
  assert.deepEqual(audio, []);
  assert.match(errors[0], /credits/);
});
