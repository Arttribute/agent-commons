"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/presence.ts
var presence_exports = {};
__export(presence_exports, {
  Presence: () => Presence,
  activityKind: () => activityKind,
  commonExpressions: () => commonExpressions,
  estimateProgress: () => estimateProgress,
  progressOf: () => progressOf,
  splitExpressions: () => splitExpressions
});
module.exports = __toCommonJS(presence_exports);
var commonExpressions = [
  "hello",
  "happy",
  "laugh",
  "cheer",
  "idea",
  "wow",
  "curious",
  "silly",
  "surprised",
  "worried",
  "sad",
  "calm",
  "alert"
];
function estimateProgress(startedAt, expectedMs, now = Date.now()) {
  const t = Math.max(0, now - startedAt) / Math.max(1, expectedMs);
  return t < 1 ? 0.85 * t : 0.85 + 0.13 * (1 - Math.exp(1 - t));
}
function progressOf(activity, now = Date.now()) {
  if (activity.status === "done") return 1;
  const known = activity.progress;
  if (activity.expectedMs && (known === void 0 || activity.estimated))
    return Math.max(known ?? 0, estimateProgress(activity.startedAt, activity.expectedMs, now));
  return known;
}
function splitExpressions(text, marks = []) {
  const parts = [];
  let from = 0;
  for (const { name, at } of [...marks].sort((a, b) => a.at - b.at)) {
    const to = Math.min(text.length, Math.max(from, at));
    if (to > from) parts.push({ text: text.slice(from, to) });
    parts.push({ expression: name });
    from = to;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}
var kinds = [
  [/video|clip|film|movie|animat/i, "video"],
  [/image|picture|photo|draw|illustrat/i, "image"],
  [/speech|voice|audio|music|sound/i, "audio"],
  [/game|arcade/i, "game"],
  [/search|browse|fetch|web|knowledge|read/i, "search"],
  [/code|project|terminal|command|file|deploy|build|app/i, "code"]
];
var activityKind = (tool) => kinds.find(([name]) => name.test(tool))?.[1] ?? "task";
var finished = /^(ready|done|complete|completed|succeeded|success)$/;
var stopped = /^(failed|error|cancelled|canceled|expired)$/;
var Presence = class {
  constructor() {
    /**
     * How loud each side is, 0 to 1, and how bright the agent's voice sounds
     * (0 like "oo", 1 like "ee"). It changes about twenty times a second, so read
     * it while you draw. It never triggers `change`.
     */
    this.levels = { agent: 0, user: 0, tone: 0.4 };
    this.base = "idle";
    this.state = { phase: "idle", activities: [] };
    this.work = /* @__PURE__ */ new Map();
    this.count = 0;
    this.listeners = /* @__PURE__ */ new Map();
    /** The current state. The object is replaced when something changes, so
     * `useSyncExternalStore(presence.subscribe, presence.get)` works as it is. */
    this.get = () => this.state;
    this.subscribe = (listener) => this.on("change", listener);
  }
  on(type, listener) {
    const set = this.listeners.get(type) ?? /* @__PURE__ */ new Set();
    this.listeners.set(type, set.add(listener));
    return () => void set.delete(listener);
  }
  emit(type, value) {
    this.listeners.get(type)?.forEach((listener) => listener(value));
  }
  update() {
    const activities = [...this.work.values()].filter((a) => a.status === "running");
    const phase = activities.length && ["idle", "thinking"].includes(this.base) ? "working" : this.base;
    const last = this.state;
    if (last.phase === phase && last.expression === this.feeling && last.activities.length === activities.length && last.activities.every((a, i) => a === activities[i]))
      return;
    this.state = { phase, expression: this.feeling, activity: activities[activities.length - 1], activities };
    this.emit("change", this.state);
  }
  /** Say what the agent is doing. Running work turns idle and thinking into working. */
  set(phase) {
    this.base = phase;
    this.update();
  }
  express(name) {
    this.feeling = name ? { name, id: ++this.count } : void 0;
    this.update();
    if (name) this.emit("expression", { name });
  }
  cue(name, activity) {
    this.emit("cue", { name, activity });
  }
  /** Start some work, or tell more about it. */
  activity(id, change) {
    const before = this.work.get(id);
    const known = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== void 0));
    const next = { id, kind: "task", startedAt: Date.now(), ...before, ...known, status: "running" };
    if (before?.progress !== void 0 && next.progress !== void 0)
      next.progress = Math.max(before.progress, next.progress);
    this.work.set(id, next);
    this.update();
    return next;
  }
  finish(id, ok = true) {
    const activity = this.work.get(id);
    if (!activity) return;
    this.work.delete(id);
    const last = { ...activity, status: ok ? "done" : "failed", ...ok ? { progress: 1 } : {} };
    this.update();
    this.cue(ok ? "done" : "failed", last);
  }
  reset() {
    this.work.clear();
    this.feeling = void 0;
    Object.assign(this.levels, { agent: 0, user: 0, tone: 0.4 });
    this.set("idle");
  }
  /** Follow a live call. Returns a function that lets go. */
  follow(call) {
    const heard = (phase) => {
      const before = this.base;
      if (phase === "hearing") this.feeling = void 0;
      this.set(phase);
      if (before === "hearing" && phase === "thinking") this.cue("heard");
      if (before !== "speaking" && phase === "speaking") this.cue("reply");
    };
    heard(call.state);
    const off = [
      call.on("state", heard),
      call.on("levels", (levels) => void Object.assign(this.levels, levels)),
      call.on("expression", ({ name }) => this.express(name)),
      call.on("interrupted", () => this.cue("interrupted")),
      call.on("blocked", () => this.cue("blocked")),
      call.on("ended", () => this.reset())
    ];
    return () => off.forEach((stop) => stop());
  }
  /** Follow a run. Every event passes through, so you can use it as before. */
  async *run(events) {
    const mine = /* @__PURE__ */ new Set();
    let ended = false;
    const end = (ok) => {
      if (ended) return;
      ended = true;
      for (const id of mine) this.work.delete(id);
      this.set("idle");
      if (ok !== void 0) this.cue(ok ? "done" : "failed");
    };
    this.feeling = void 0;
    this.set("thinking");
    try {
      for await (const event of events) {
        this.read(event, mine, end);
        yield event;
      }
      end(true);
    } catch (error) {
      end(false);
      throw error;
    } finally {
      end(void 0);
    }
  }
  read(event, mine, end) {
    const tool = event.toolName ?? event.name ?? event.tool;
    const id = event.toolCallId ?? [...mine].reverse().find((k) => this.work.get(k)?.label === tool) ?? tool;
    switch (event.type) {
      case "token":
      case "delta":
        if (!(event.text ?? event.content)) break;
        if (this.base !== "speaking") {
          this.set("speaking");
          this.cue("reply");
        }
        break;
      case "expression":
        this.express(event.name);
        break;
      case "toolStart":
        if (!tool) break;
        mine.add(id);
        this.base = "thinking";
        this.activity(id, { kind: activityKind(tool), label: tool });
        break;
      case "toolProgress": {
        if (!tool || !mine.has(id)) break;
        const done = event.payload?.progress ?? event.payload?.fraction;
        if (typeof done === "number") this.activity(id, { progress: Math.min(1, done > 1 ? done / 100 : done) });
        break;
      }
      case "toolEnd":
        if (mine.delete(id)) this.finish(id, event.status !== "error" && event.status !== "failed");
        break;
      case "status":
        if (event.stage === "model" && event.status === "running") this.set("thinking");
        break;
      case "final":
      case "done":
      case "completed":
        end(true);
        break;
      case "error":
      case "failed":
        end(false);
        break;
      case "cancelled":
        end(void 0);
    }
  }
  /** Follow a job until it ends, and return its last reading. */
  async track({ id, kind, label, read, every = 1500, expectedMs, signal }) {
    const stop = signal ?? new AbortController().signal;
    this.activity(id, { kind, label, ...expectedMs ? { expectedMs, estimated: true } : {} });
    try {
      while (true) {
        stop.throwIfAborted();
        const job = await read(stop);
        if (finished.test(job.status)) return this.finish(id), job;
        if (stopped.test(job.status)) return this.finish(id, false), job;
        const p = job.progress;
        this.activity(id, {
          progress: p?.fraction,
          estimated: p?.estimated,
          expectedMs: p?.expectedMs,
          startedAt: p?.startedAt ? Date.parse(p.startedAt) : void 0
        });
        await new Promise((resolve, reject) => {
          const leave = () => {
            clearTimeout(timer);
            reject(stop.reason);
          };
          const timer = setTimeout(() => {
            stop.removeEventListener("abort", leave);
            resolve();
          }, every);
          stop.addEventListener("abort", leave, { once: true });
        });
      }
    } catch (error) {
      if (stop.aborted) {
        this.work.delete(id);
        this.update();
      } else this.finish(id, false);
      throw error;
    }
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Presence,
  activityKind,
  commonExpressions,
  estimateProgress,
  progressOf,
  splitExpressions
});
//# sourceMappingURL=presence.cjs.map