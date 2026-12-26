import type { LiveCall, LiveCallState } from "./realtime";

/**
 * What an agent is doing and how it comes across, in a form that a character,
 * an avatar, a status light or a progress bar can follow. It has no opinion on
 * drawing: feed it a run, a live call or a job, and draw what it says.
 */
export type PresencePhase = LiveCallState | "idle" | "working" | "paused";
export type PresenceCue =
  /** The person finished, and the agent has it. */
  | "heard"
  /** The first word or sound of an answer. */
  | "reply"
  /** The person cut in. */
  | "interrupted"
  /** A check stopped the words. */
  | "blocked"
  | "done"
  | "failed";
export type Activity = {
  id: string;
  /** image, video, audio, search, code, game, or your own word. */
  kind: string;
  label?: string;
  status: "running" | "done" | "failed";
  /** 0 to 1. Missing when nobody can say. */
  progress?: number;
  /** The progress comes from the usual time, not from finished steps. */
  estimated?: boolean;
  /** Milliseconds since 1970. */
  startedAt: number;
  expectedMs?: number;
};
export type PresenceState = {
  readonly phase: PresencePhase;
  /** The latest expression of this answer. `id` changes each time one starts. */
  readonly expression?: { readonly name: string; readonly id: number };
  /** The newest work that is still running. */
  readonly activity?: Activity;
  readonly activities: readonly Activity[];
};
export type PresenceEvents = {
  change: PresenceState;
  expression: { name: string };
  cue: { name: PresenceCue; activity?: Activity };
};

/** Names that most characters can show. Use them, or bring your own. */
export const commonExpressions = [
  "hello", "happy", "laugh", "cheer", "idea", "wow", "curious", "silly",
  "surprised", "worried", "sad", "calm", "alert",
] as const;

/** Where an estimate stands now. It slows down after the usual time and never reaches 1. */
export function estimateProgress(startedAt: number, expectedMs: number, now = Date.now()) {
  const t = Math.max(0, now - startedAt) / Math.max(1, expectedMs);
  return t < 1 ? 0.85 * t : 0.85 + 0.13 * (1 - Math.exp(1 - t));
}
/** The progress to draw now. Call it on every frame and the bar never jumps back. */
export function progressOf(activity: Activity, now = Date.now()) {
  if (activity.status === "done") return 1;
  const known = activity.progress;
  if (activity.expectedMs && (known === undefined || activity.estimated))
    return Math.max(known ?? 0, estimateProgress(activity.startedAt, activity.expectedMs, now));
  return known;
}

export type ExpressionMark = { name: string; at: number };
/** Cut an answer at its expressions, in reading order. */
export function splitExpressions(text: string, marks: readonly ExpressionMark[] = []) {
  const parts: ({ text: string } | { expression: string })[] = [];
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

const kinds: [RegExp, string][] = [
  [/video|clip|film|movie|animat/i, "video"],
  [/image|picture|photo|draw|illustrat/i, "image"],
  [/speech|voice|audio|music|sound/i, "audio"],
  [/game|arcade/i, "game"],
  [/search|browse|fetch|web|knowledge|read/i, "search"],
  [/code|project|terminal|command|file|deploy|build|app/i, "code"],
];
/** A guess from a tool's name. Set your own kind when you know it. */
export const activityKind = (tool: string) => kinds.find(([name]) => name.test(tool))?.[1] ?? "task";

export type JobReading = {
  status: string;
  progress?: { fraction: number; estimated?: boolean; startedAt?: string; expectedMs?: number };
};
export type TrackedJob<T extends JobReading> = {
  id: string;
  kind: string;
  label?: string;
  /** Read the job, for example from your own server. */
  read: (signal: AbortSignal) => Promise<T>;
  /** Milliseconds between reads. */
  every?: number;
  /** Used until the job reports its own progress. */
  expectedMs?: number;
  signal?: AbortSignal;
};
const finished = /^(ready|done|complete|completed|succeeded|success)$/;
const stopped = /^(failed|error|cancelled|canceled|expired)$/;

/** Any event of a run: the ones from `agents.stream`, or from `chat.stream`. */
type RunEvent = { type: string; [key: string]: any };

export class Presence {
  /**
   * How loud each side is, 0 to 1, and how bright the agent's voice sounds
   * (0 like "oo", 1 like "ee"). It changes about twenty times a second, so read
   * it while you draw. It never triggers `change`.
   */
  readonly levels = { agent: 0, user: 0, tone: 0.4 };
  private base: PresencePhase = "idle";
  private state: PresenceState = { phase: "idle", activities: [] };
  private work = new Map<string, Activity>();
  private feeling?: { name: string; id: number };
  private count = 0;
  private readonly listeners = new Map<string, Set<(value: any) => void>>();

  /** The current state. The object is replaced when something changes, so
   * `useSyncExternalStore(presence.subscribe, presence.get)` works as it is. */
  readonly get = () => this.state;
  readonly subscribe = (listener: () => void) => this.on("change", listener);
  on<K extends keyof PresenceEvents>(type: K, listener: (value: PresenceEvents[K]) => void) {
    const set = this.listeners.get(type) ?? new Set();
    this.listeners.set(type, set.add(listener));
    return () => void set.delete(listener);
  }
  private emit<K extends keyof PresenceEvents>(type: K, value: PresenceEvents[K]) {
    this.listeners.get(type)?.forEach((listener) => listener(value));
  }
  private update() {
    const activities = [...this.work.values()].filter((a) => a.status === "running");
    const phase =
      activities.length && ["idle", "thinking"].includes(this.base) ? "working" : this.base;
    const last = this.state;
    if (
      last.phase === phase &&
      last.expression === this.feeling &&
      last.activities.length === activities.length &&
      last.activities.every((a, i) => a === activities[i])
    )
      return;
    this.state = { phase, expression: this.feeling, activity: activities[activities.length - 1], activities };
    this.emit("change", this.state);
  }

  /** Say what the agent is doing. Running work turns idle and thinking into working. */
  set(phase: PresencePhase) {
    this.base = phase;
    this.update();
  }
  express(name: string | undefined) {
    this.feeling = name ? { name, id: ++this.count } : undefined;
    this.update();
    if (name) this.emit("expression", { name });
  }
  cue(name: PresenceCue, activity?: Activity) {
    this.emit("cue", { name, activity });
  }
  /** Start some work, or tell more about it. */
  activity(id: string, change: Partial<Omit<Activity, "id" | "status">>) {
    const before = this.work.get(id);
    const known = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
    const next: Activity = { id, kind: "task", startedAt: Date.now(), ...before, ...known, status: "running" };
    // Work can only move forward.
    if (before?.progress !== undefined && next.progress !== undefined)
      next.progress = Math.max(before.progress, next.progress);
    this.work.set(id, next);
    this.update();
    return next;
  }
  finish(id: string, ok = true) {
    const activity = this.work.get(id);
    if (!activity) return;
    this.work.delete(id);
    const last: Activity = { ...activity, status: ok ? "done" : "failed", ...(ok ? { progress: 1 } : {}) };
    this.update();
    this.cue(ok ? "done" : "failed", last);
  }
  reset() {
    this.work.clear();
    this.feeling = undefined;
    Object.assign(this.levels, { agent: 0, user: 0, tone: 0.4 });
    this.set("idle");
  }

  /** Follow a live call. Returns a function that lets go. */
  follow(call: Pick<LiveCall, "on" | "state">) {
    const heard = (phase: LiveCallState) => {
      const before = this.base;
      // A new turn starts with a clear face.
      if (phase === "hearing") this.feeling = undefined;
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
      call.on("ended", () => this.reset()),
    ];
    return () => off.forEach((stop) => stop());
  }

  /** Follow a run. Every event passes through, so you can use it as before. */
  async *run<T extends RunEvent>(events: AsyncIterable<T>): AsyncGenerator<T> {
    const mine = new Set<string>();
    let ended = false;
    const end = (ok: boolean | undefined) => {
      if (ended) return;
      ended = true;
      for (const id of mine) this.work.delete(id);
      this.set("idle");
      if (ok !== undefined) this.cue(ok ? "done" : "failed");
    };
    this.feeling = undefined;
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
      end(undefined);
    }
  }
  private read(event: RunEvent, mine: Set<string>, end: (ok?: boolean) => void) {
    const tool = event.toolName ?? event.name ?? event.tool;
    // Parallel calls of one tool have their own IDs. Progress may only name the tool.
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
        end(undefined);
    }
  }

  /** Follow a job until it ends, and return its last reading. */
  async track<T extends JobReading>({ id, kind, label, read, every = 1500, expectedMs, signal }: TrackedJob<T>): Promise<T> {
    const stop = signal ?? new AbortController().signal;
    this.activity(id, { kind, label, ...(expectedMs ? { expectedMs, estimated: true } : {}) });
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
          startedAt: p?.startedAt ? Date.parse(p.startedAt) : undefined,
        });
        await new Promise<void>((resolve, reject) => {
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
      // Leaving the page is not a failure of the work.
      if (stop.aborted) {
        this.work.delete(id);
        this.update();
      } else this.finish(id, false);
      throw error;
    }
  }
}
