import {
  Presence, activityKind, estimateProgress, progressOf, splitExpressions, type PresenceState,
} from "./presence";
import { LiveCall } from "./realtime";

async function* list<T>(...events: T[]) {
  for (const e of events) yield e;
}
function watched() {
  const presence = new Presence();
  const seen: string[] = [];
  presence.on("change", (s) => seen.push(s.phase + (s.activity ? ":" + s.activity.kind : "")));
  presence.on("cue", (c) => seen.push("!" + c.name));
  presence.on("expression", (e) => seen.push("*" + e.name));
  return { presence, seen };
}
const drain = async (events: AsyncIterable<unknown>) => {
  const all = [];
  for await (const e of events) all.push(e);
  return all;
};

describe("Presence", () => {
  it("turns a run into phases, work and expressions, and passes events on", async () => {
    const { presence, seen } = watched();
    const events = [
      { type: "status", stage: "model", status: "running" },
      { type: "toolStart", toolName: "generateImage", toolCallId: "1" },
      { type: "toolProgress", toolName: "generateImage", payload: { progress: 40 } },
      { type: "toolEnd", toolName: "generateImage", toolCallId: "1" },
      { type: "expression", name: "wow", at: 0 },
      { type: "token", content: "Look" },
      { type: "token", content: "!" },
      { type: "final" },
    ];
    expect(await drain(presence.run(list(...events)))).toEqual(events);
    expect(seen).toEqual([
      "thinking", "working:image", "working:image", "thinking", "!done",
      "thinking", "*wow", "speaking", "!reply", "idle", "!done",
    ]);
    expect(presence.get()).toMatchObject({ phase: "idle", expression: { name: "wow" }, activities: [] });
  });

  it("ends calmly when a run fails or is left", async () => {
    const failed = watched();
    await drain(failed.presence.run(list({ type: "toolStart", toolName: "browse" }, { type: "error" })));
    expect(failed.seen.slice(-2)).toEqual(["idle", "!failed"]);
    const left = watched();
    for await (const e of left.presence.run(list({ type: "delta", text: "Hi" }, { type: "delta", text: "!" }))) {
      void e;
      break;
    }
    expect(left.seen.slice(-1)[0]).toBe("idle");
    const broken = watched();
    await expect(
      drain(broken.presence.run((async function* () { yield { type: "delta", text: "a" }; throw Error("line"); })())),
    ).rejects.toThrow("line");
    expect(broken.seen.slice(-1)[0]).toBe("!failed");
  });

  it("keeps parallel calls of one tool apart", () => {
    const { presence } = watched();
    presence.set("thinking");
    presence.activity("a", { kind: "image", progress: 0.5 });
    presence.activity("b", { kind: "video" });
    expect(presence.get().activity?.id).toBe("b");
    presence.activity("a", { progress: 0.2 });
    expect(presence.get().activities[0].progress).toBe(0.5);
    presence.finish("b", false);
    expect(presence.get()).toMatchObject({ phase: "working", activity: { id: "a" } });
    presence.set("speaking");
    expect(presence.get().phase).toBe("speaking");
  });

  it("gives the same snapshot until something changes", () => {
    const { presence, seen } = watched();
    const before = presence.get();
    presence.set("idle");
    presence.levels.agent = 0.7;
    expect(presence.get()).toBe(before);
    expect(seen).toEqual([]);
  });

  it("follows a live call until it lets go", () => {
    const { presence, seen } = watched();
    const handlers: Record<string, (v: any) => void> = {};
    const call = { state: "listening", on: (k: string, f: any) => ((handlers[k] = f), () => void delete handlers[k]) };
    const stop = presence.follow(call as unknown as LiveCall);
    handlers.state("hearing");
    handlers.state("thinking");
    handlers.expression({ name: "idea" });
    handlers.state("speaking");
    handlers.levels({ agent: 0.4, user: 0, tone: 0.8 });
    handlers.interrupted(undefined);
    handlers.state("hearing");
    expect(presence.levels).toEqual({ agent: 0.4, user: 0, tone: 0.8 });
    expect(seen).toEqual([
      "listening", "hearing", "thinking", "!heard", "thinking", "*idea", "speaking", "!reply", "!interrupted", "hearing",
    ]);
    expect(presence.get().expression).toBeUndefined();
    stop();
    expect(Object.keys(handlers)).toEqual([]);
  });

  it("tracks a job by its own progress and forgets it when the page leaves", async () => {
    const { presence } = watched();
    const startedAt = new Date(Date.now() - 5000).toISOString();
    const readings = [
      { status: "working", progress: { fraction: 0.4, estimated: true, startedAt, expectedMs: 10_000 } },
      { status: "ready" },
    ];
    const states: PresenceState[] = [];
    presence.on("change", (s) => states.push(s));
    const last = await presence.track({ id: "1", kind: "image", every: 1, read: async () => readings.shift()! });
    expect(last).toEqual({ status: "ready" });
    const mid = states.find((s) => s.activity?.progress)!.activity!;
    expect(progressOf(mid)).toBeGreaterThan(0.42);
    expect(presence.get().phase).toBe("idle");
    const leave = new AbortController();
    const cues: string[] = [];
    presence.on("cue", (c) => cues.push(c.name));
    const waiting = presence.track({ id: "2", kind: "video", every: 5000, signal: leave.signal, read: async () => ({ status: "working" }) });
    await new Promise((r) => setTimeout(r, 5));
    leave.abort();
    await expect(waiting).rejects.toThrow();
    expect(presence.get().activities).toEqual([]);
    expect(cues).toEqual([]);
  });
});

describe("helpers", () => {
  it("estimates without ever finishing", () => {
    expect(estimateProgress(0, 1000, 500)).toBeCloseTo(0.425);
    expect(estimateProgress(0, 1000, 1e9)).toBeLessThan(0.99);
  });
  it("cuts an answer at its expressions", () => {
    expect(splitExpressions("Wow! Why?", [{ name: "curious", at: 5 }, { name: "wow", at: 0 }])).toEqual([
      { expression: "wow" }, { text: "Wow! " }, { expression: "curious" }, { text: "Why?" },
    ]);
    expect(splitExpressions("Hi", [{ name: "happy", at: 99 }])).toEqual([{ text: "Hi" }, { expression: "happy" }]);
  });
  it("guesses the kind of work from a tool name", () => {
    expect(["generateImage", "createVideo", "searchKnowledge", "runComputerCommand", "zzz"].map(activityKind)).toEqual([
      "image", "video", "search", "code", "task",
    ]);
  });
});
