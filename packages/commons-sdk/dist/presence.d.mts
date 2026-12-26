import { LiveCallState, LiveCall } from './realtime.mjs';

/**
 * What an agent is doing and how it comes across, in a form that a character,
 * an avatar, a status light or a progress bar can follow. It has no opinion on
 * drawing: feed it a run, a live call or a job, and draw what it says.
 */
type PresencePhase = LiveCallState | "idle" | "working" | "paused";
type PresenceCue = 
/** The person finished, and the agent has it. */
"heard"
/** The first word or sound of an answer. */
 | "reply"
/** The person cut in. */
 | "interrupted"
/** A check stopped the words. */
 | "blocked" | "done" | "failed";
type Activity = {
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
type PresenceState = {
    readonly phase: PresencePhase;
    /** The latest expression of this answer. `id` changes each time one starts. */
    readonly expression?: {
        readonly name: string;
        readonly id: number;
    };
    /** The newest work that is still running. */
    readonly activity?: Activity;
    readonly activities: readonly Activity[];
};
type PresenceEvents = {
    change: PresenceState;
    expression: {
        name: string;
    };
    cue: {
        name: PresenceCue;
        activity?: Activity;
    };
};
/** Names that most characters can show. Use them, or bring your own. */
declare const commonExpressions: readonly ["hello", "happy", "laugh", "cheer", "idea", "wow", "curious", "silly", "surprised", "worried", "sad", "calm", "alert"];
/** Where an estimate stands now. It slows down after the usual time and never reaches 1. */
declare function estimateProgress(startedAt: number, expectedMs: number, now?: number): number;
/** The progress to draw now. Call it on every frame and the bar never jumps back. */
declare function progressOf(activity: Activity, now?: number): number | undefined;
type ExpressionMark = {
    name: string;
    at: number;
};
/** Cut an answer at its expressions, in reading order. */
declare function splitExpressions(text: string, marks?: readonly ExpressionMark[]): ({
    text: string;
} | {
    expression: string;
})[];
/** A guess from a tool's name. Set your own kind when you know it. */
declare const activityKind: (tool: string) => string;
type JobReading = {
    status: string;
    progress?: {
        fraction: number;
        estimated?: boolean;
        startedAt?: string;
        expectedMs?: number;
    };
};
type TrackedJob<T extends JobReading> = {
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
/** Any event of a run: the ones from `agents.stream`, or from `chat.stream`. */
type RunEvent = {
    type: string;
    [key: string]: any;
};
declare class Presence {
    /**
     * How loud each side is, 0 to 1, and how bright the agent's voice sounds
     * (0 like "oo", 1 like "ee"). It changes about twenty times a second, so read
     * it while you draw. It never triggers `change`.
     */
    readonly levels: {
        agent: number;
        user: number;
        tone: number;
    };
    private base;
    private state;
    private work;
    private feeling?;
    private count;
    private readonly listeners;
    /** The current state. The object is replaced when something changes, so
     * `useSyncExternalStore(presence.subscribe, presence.get)` works as it is. */
    readonly get: () => PresenceState;
    readonly subscribe: (listener: () => void) => () => undefined;
    on<K extends keyof PresenceEvents>(type: K, listener: (value: PresenceEvents[K]) => void): () => undefined;
    private emit;
    private update;
    /** Say what the agent is doing. Running work turns idle and thinking into working. */
    set(phase: PresencePhase): void;
    express(name: string | undefined): void;
    cue(name: PresenceCue, activity?: Activity): void;
    /** Start some work, or tell more about it. */
    activity(id: string, change: Partial<Omit<Activity, "id" | "status">>): Activity;
    finish(id: string, ok?: boolean): void;
    reset(): void;
    /** Follow a live call. Returns a function that lets go. */
    follow(call: Pick<LiveCall, "on" | "state">): () => void;
    /** Follow a run. Every event passes through, so you can use it as before. */
    run<T extends RunEvent>(events: AsyncIterable<T>): AsyncGenerator<T>;
    private read;
    /** Follow a job until it ends, and return its last reading. */
    track<T extends JobReading>({ id, kind, label, read, every, expectedMs, signal }: TrackedJob<T>): Promise<T>;
}

export { type Activity, type ExpressionMark, type JobReading, Presence, type PresenceCue, type PresenceEvents, type PresencePhase, type PresenceState, type TrackedJob, activityKind, commonExpressions, estimateProgress, progressOf, splitExpressions };
