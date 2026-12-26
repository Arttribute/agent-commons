import { LiveMixer, liveAudioWorklet, type MixerEvent } from "./live-mixer";
import { LiveGate } from "./live-gate";
import { addWords, isBackchannel, type LiveTurn } from "./realtime";
import { CommonsClient } from "./client";

const rate = 48000;
const block = 128;
/** Runs the engine in real call time, with speech described by time ranges. */
function run(
  ms: number,
  spans: { agent: number[][]; user: number[][] },
  options: { hold?: number; at?: Record<number, any> } = {},
) {
  const events: (MixerEvent & { t: number })[] = [];
  let t = 0;
  const mixer = new LiveMixer(rate, { hold: options.hold }, (e) => events.push({ ...e, t }));
  const out: { t: number; level: number; mark: number }[] = [];
  const commands = Object.entries(options.at ?? {}).map(([k, v]) => [Number(k), v] as const);
  const inside = (list: number[][]) => list.some(([a, b]) => t >= a && t < b);
  for (let sample = 0; (t = (sample / rate) * 1000) < ms; sample += block) {
    while (commands[0] && commands[0][0] <= t) mixer.command(commands.shift()![1]);
    const agent = new Float32Array(block);
    const user = new Float32Array(block);
    const talking = inside(spans.agent);
    for (let i = 0; i < block; i++) {
      // The agent's loudness encodes when it was said, so tests can see the position.
      agent[i] = talking ? (0.1 + t / 20000) * (i % 2 ? 1 : -1) : 0;
      user[i] = (inside(spans.user) ? 0.12 : 0.0015) * (i % 2 ? 1 : -1);
    }
    const heard = new Float32Array(block);
    mixer.process(agent, user, heard);
    const level = Math.abs(heard[block - 1]);
    out.push({ t, level, mark: (level - 0.1) * 20000 });
  }
  const at = (time: number) => out.find((o) => o.t >= time)!;
  const first = (type: string, by?: string) =>
    events.find((e) => e.type === type && (!by || (e as any).by === by))?.t;
  return { events, at, first };
}

describe("live audio engine", () => {
  it("passes speech straight through, or holds it for a check", () => {
    expect(run(800, { agent: [[100, 700]], user: [] }).at(130).level).toBeGreaterThan(0.1);
    const held = run(800, { agent: [[100, 700]], user: [] }, { hold: 160 });
    expect(held.at(240).level).toBe(0);
    expect(held.at(280).level).toBeGreaterThan(0.1);
  });

  it("goes quiet within 130 ms when someone talks over the agent", () => {
    const r = run(4000, { agent: [[0, 2200]], user: [[1000, 2600]] });
    expect(r.at(1050).level).toBeLessThan(r.at(990).level * 0.6);
    expect(r.at(1130).level).toBe(0);
    expect(r.first("dropped", "user")).toBeLessThan(2000);
    expect(r.at(2150).level).toBe(0);
  });

  it("carries on from the same word after a cough", () => {
    const r = run(4000, { agent: [[0, 3500]], user: [[1000, 1180]] });
    const paused = r.first("paused")!;
    const resumed = r.first("resumed")!;
    expect(paused).toBeLessThan(1130);
    expect(resumed).toBeLessThan(1700);
    expect(r.first("dropped")).toBeUndefined();
    // Nothing the agent said during the pause is lost.
    expect(Math.abs(r.at(resumed + 60).mark - paused)).toBeLessThan(120);
  });

  it("waits for the words of a short remark, then follows the verdict", () => {
    const spans = { agent: [[0, 3500]], user: [[1000, 1600]] };
    expect(run(4000, spans, { at: { 2000: { type: "drop" } } }).at(2300).level).toBe(0);
    // Without a verdict a short remark gets longer to arrive than a cough.
    expect(run(4000, spans).first("resumed")! - 1600).toBeGreaterThan(800);
    const agreed = run(4000, spans, { at: { 2000: { type: "resume" } } });
    expect(agreed.at(2100).level).toBeGreaterThan(0.1);
  });

  it("treats a quick \"stop\" as a word, not a cough", () => {
    const spans = { agent: [[0, 3500]], user: [[1000, 1270]] };
    // The transcript arrives about a second after the word.
    const r = run(4000, spans, { at: { 2150: { type: "drop", by: "user" } } });
    expect(r.first("resumed")).toBeUndefined();
    for (let t = 1200; t < 3400; t += 100) expect(r.at(t).level).toBe(0);
  });

  it("keeps an answer unheard when a check fails before its sound starts", () => {
    const spans = { agent: [[1000, 3000], [3600, 4500]], user: [] };
    const again = { 900: { type: "drop" }, 1300: { type: "drop" }, 1800: { type: "drop" } };
    const r = run(5000, spans, { hold: 160, at: again });
    for (let t = 1000; t < 3000; t += 100) expect(r.at(t).level).toBe(0);
    // The next answer is heard.
    expect(r.at(4000).level).toBeGreaterThan(0.1);
  });

  it("keeps the rest of an answer when \"mm-hmm\" lands in a natural pause", () => {
    const r = run(
      5000,
      { agent: [[0, 1100], [1700, 4500]], user: [[1000, 1500]] },
      { at: { 2200: { type: "resume" } } },
    );
    expect(r.first("dropped")).toBeUndefined();
    expect(r.at(2800).level).toBeGreaterThan(0.1);
  });

  it("plays the next answer in full after an interruption", () => {
    const r = run(6000, { agent: [[0, 1700], [3000, 4000]], user: [[1000, 2400]] });
    expect(r.at(2900).level).toBe(0);
    expect(r.at(3040).mark).toBeCloseTo(3040, -2);
  });

  it("never replays the old answer when the agent has already stopped", () => {
    // The agent gives way during the pause, so the drop and the end of quiet
    // fall in the same block.
    const r = run(4000, { agent: [[0, 1300]], user: [[1000, 1500]] });
    expect(r.first("dropped", "user")).toBeLessThan(2900);
    for (let t = 1200; t < 4000; t += 100) expect(r.at(t).level).toBe(0);
  });

  it("does not lose words while a check is late", () => {
    const r = run(
      3000,
      { agent: [[0, 2500]], user: [] },
      { hold: 160, at: { 1000: { type: "lock" }, 1300: { type: "unlock" } } },
    );
    expect(r.at(1200).level).toBe(0);
    expect(Math.abs(r.at(1360).mark - 870)).toBeLessThan(80);
  });

  it("ships as a self-contained worklet", () => {
    const registered: any[] = [];
    class Processor {
      port = { postMessage: jest.fn(), onmessage: null as any };
    }
    new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", liveAudioWorklet())(
      Processor,
      (name: string, type: any) => registered.push(name, type),
      rate,
    );
    expect(registered[0]).toBe("commons-live");
    const node = new registered[1]({ processorOptions: { hold: 0 } });
    const out = [[new Float32Array(block)]];
    expect(node.process([[new Float32Array(block).fill(0.2)], []], out)).toBe(true);
    expect(out[0][0][64]).toBeCloseTo(0.2);
    node.port.onmessage({ data: { type: "stop" } });
    expect(node.process([[], []], out)).toBe(false);
  });
});

describe("live checks", () => {
  const limits = { user: { private: 0.6 }, agent: { unsafe: 0.3 } };
  it("locks late words, clears combined checks and trips once", () => {
    const gate = new LiveGate(limits, 160);
    gate.words("a", 0);
    gate.words("b", 50);
    expect(gate.tick(120).locked).toBe(false);
    expect(gate.tick(200).locked).toBe(true);
    expect(gate.decide("agent", "b", [{ name: "unsafe", value: 0.02 }], [])).toEqual({ failing: [], fresh: [] });
    expect(gate.tick(210).locked).toBe(false);
    expect(gate.decide("agent", "c", [{ name: "unsafe", value: 0.5 }], []).fresh).toEqual(["unsafe"]);
    expect(gate.decide("agent", "d", [{ name: "unsafe", value: 0.6 }], [])).toEqual({ failing: ["unsafe"], fresh: [] });
    expect(gate.decide("user", "e", [], ["private"]).fresh).toEqual(["private"]);
  });
  it("fails closed when a check never arrives", () => {
    const gate = new LiveGate(limits, 160);
    gate.words("a", 0);
    expect(gate.tick(2600)).toEqual({ locked: false, late: true });
    expect(new LiveGate(null, 0).tick(9999).late).toBe(false);
  });
});

describe("live captions", () => {
  it("knows agreement from interruption", () => {
    for (const text of ["Mm-hmm.", "mm hmm", "Yeah", "Oh wow!", "Okay"]) expect(isBackchannel(text)).toBe(true);
    for (const text of ["Stop", "Wait", "yeah but why", "No", "so what"]) expect(isBackchannel(text)).toBe(false);
    for (const text of ["Y", "Mm-h", "s", ""]) expect(isBackchannel(text)).toBeUndefined();
  });
  it("keeps overlapping turns apart", () => {
    const turns: LiveTurn[] = [];
    addWords(turns, "agent", " The sky is", 0, 500);
    addWords(turns, "user", " Mm-hmm", 300, 500);
    addWords(turns, "agent", " blue", 2400, 2700);
    addWords(turns, "user", " What about night", 5000, 5600);
    expect(turns.map((t) => t.text)).toEqual(["The sky is blue", "Mm-hmm", "What about night"]);
  });
});

it("starts a new turn after a one-word reply, but not after a hum", () => {
  const turns: LiveTurn[] = [];
  addWords(turns, "user", " Tell me a story. Stop.", 0, 1000);
  addWords(turns, "agent", " Okay.", 1500, 1700);
  addWords(turns, "user", " What is a comet?", 4000, 5000);
  addWords(turns, "agent", " A ball of ice. Want to draw one?", 5400, 7000);
  addWords(turns, "user", " Yes.", 7600, 7900);
  addWords(turns, "agent", " Start with a circle", 8300, 9000);
  addWords(turns, "user", " Mm-hmm.", 9500, 9700);
  addWords(turns, "agent", " and add a tail.", 10400, 11000);
  expect(turns.map((t) => t.text)).toEqual([
    "Tell me a story. Stop.",
    "Okay.",
    "What is a comet?",
    "A ball of ice. Want to draw one?",
    "Yes.",
    "Start with a circle and add a tail.",
    "Mm-hmm.",
  ]);
});

it("keeps the rest of a stopped sentence with it", () => {
  const turns: LiveTurn[] = [];
  addWords(turns, "user", " My name is", 0, 500)!.stopped = true;
  addWords(turns, "user", " and I live at", 700, 1200);
  addWords(turns, "user", " Tell me a story", 6000, 6500);
  expect(turns.map((t) => [t.text, !!t.stopped])).toEqual([
    ["My name is and I live at", true],
    ["Tell me a story", false],
  ]);
});

it("starts and steers calls from a server", async () => {
  const fetch = jest.fn().mockImplementation(async () => Response.json({ data: {} }));
  const client = new CommonsClient({ baseUrl: "http://api.test", apiKey: "k", fetch: fetch as any });
  const id = "2123ab45-1212-4abc-b444-000000000000";
  await client.realtime.start({ sdp: "v=0", instructions: "Hi" });
  await client.realtime.tell(id, { type: "say", text: "Done" });
  await client.realtime.end(id);
  expect(fetch.mock.calls.map(([url, o]) => o.method + " " + url)).toEqual([
    "POST http://api.test/v1/realtime/calls",
    `POST http://api.test/v1/realtime/calls/${id}/messages`,
    `DELETE http://api.test/v1/realtime/calls/${id}`,
  ]);
  expect(() => client.realtime.end("../x")).toThrow();
});

describe("levels for a mouth", () => {
  it("tells a dark sound from a bright one", () => {
    const tone = (hertz: number) => {
      let last = 0;
      const mixer = new LiveMixer(rate, {}, (e) => e.type === "levels" && (last = e.tone));
      for (let n = 0; n < rate; n += block) {
        const voice = Float32Array.from({ length: block }, (_, i) => Math.sin(((n + i) / rate) * 2 * Math.PI * hertz) * 0.2);
        mixer.process(voice, undefined, new Float32Array(block));
      }
      return last;
    };
    expect(tone(250)).toBeLessThan(0.1);
    expect(tone(2400)).toBeGreaterThan(0.7);
  });
});
