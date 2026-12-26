type GuardLimits = {
    user: Record<string, number>;
    agent: Record<string, number>;
};
type LiveAnswer = {
    name: string;
    /** A probability for a yes or no question, or the chosen value. */
    value: number | string | null;
};

/** The AudioWorklet module. Serve it yourself if your policy blocks blob scripts. */
declare function liveAudioWorklet(): string;

type VoiceTurn = {
    /** Monotonic within this input. Associate with the UI snapshot taken at onStart. */
    id: number;
    /** Provisional caption. Transcribe audio for final text, since captions can lag the last word. */
    caption?: string;
    audio: Blob;
    durationMs: number;
};
type VoiceInputOptions = {
    /** Optional Commons live call for provisional captions. The app never plays replies. */
    connect?: LiveCallOptions["connect"];
    microphone?: MediaStream | MediaTrackConstraints;
    signal?: AbortSignal;
    /** Serve voiceInputWorklet() as a local JS file if CSP blocks blob scripts. */
    workletUrl?: string;
    /** Milliseconds of quiet to wait for the next word, default 820. */
    pauseMs?: number;
    /** Split long speech into bounded turns. Default 30 seconds. */
    maxTurnMs?: number;
    /** Stop listening after this long, even if there is no speech. Default 5 minutes. */
    timeoutMs?: number;
    single?: boolean;
    onStart?(id: number): void;
    onLevel?(level: number): void;
    onCaption?(id: number, text: string): void;
    onConnection?(state: "connecting" | "live" | "local"): void;
    onDiscard?(id: number): void;
    onTurn(turn: VoiceTurn): void;
    onEnd?(reason: "stop" | "cancel" | "microphone" | "timeout"): void;
};
declare function voiceInputWorklet(): string;
/**
 * Detect speech on device and optionally stream provisional captions through Commons.
 * The caller controls where each turn is transcribed. Cancel on visibility loss.
 */
declare function startVoiceInput(options: VoiceInputOptions): Promise<{
    stop: () => void;
    cancel: () => void;
    readonly closed: boolean;
}>;

/** Descriptions of visible choices. Avoid field values and private content. */
type SpokenTarget = {
    id: string;
    label: string;
    role?: string;
    position?: string;
    pointed?: boolean;
};
type TargetDecision = (body: {
    input: string;
    questions: {
        name: string;
        instructions: string;
    }[];
}) => Promise<{
    data: {
        probabilities: Record<string, number>;
    };
}>;
/** Local, reversible preview while the speaker is still talking. */
declare function previewSpokenTarget<T extends SpokenTarget>(words: string, targets: readonly T[]): T | undefined;
/**
 * Match a spoken reference against visible choices, returning null on uncertainty.
 * Run on your server with client.runtime.decide. Only the eight best candidates
 * are sent. Identifiers stay local. Never treat the result as permission to act.
 */
declare function matchSpokenTarget<T extends SpokenTarget>(words: string, targets: readonly T[], decide: TargetDecision, options?: {
    threshold?: number;
    margin?: number;
}): Promise<T | null>;

/** Short-lived per-process or origin-local state, never a source of truth. */
interface RealtimeBuffer<T> {
    put(key: string, value: T): Promise<void>;
    get(key: string): Promise<T | undefined>;
    remove(key: string): Promise<void>;
    /** Delete expired entries, for example when a worker starts. */
    sweep(): Promise<void>;
    clear(): Promise<void>;
}
type RealtimeBufferOptions = {
    /** Time since last put, in milliseconds. Reads never extend this time. */
    ttlMs: number;
    /** Maximum number of keys. Keep individual payloads small. */
    capacity: number;
    /** Opt in to IndexedDB across page or service worker restarts. Use a
     * dedicated, stable name and the same limits for all writers. */
    database?: string;
};
/**
 * Stage pending events locally until acknowledged. The default in-memory
 * store keeps references. IndexedDB uses structured clones and serializes
 * eviction with the write. Expiry is logical, with cleanup on access/write
 * or sweep, not a secure deletion timer.
 */
declare function createRealtimeBuffer<T>({ ttlMs, capacity, database, }: RealtimeBufferOptions): RealtimeBuffer<T>;

/** What your server gets from `client.realtime.start` and passes on. */
type LiveCallTicket = {
    id: string;
    sdp: string;
    endsAt?: string;
    guard?: GuardLimits | null;
    handoff?: "agent" | "app" | null;
};
type LiveCallState = "connecting" | "listening" | "hearing" | "thinking" | "speaking" | "ended";
type LiveTurn = {
    id: number;
    who: "user" | "agent";
    text: string;
    /** Milliseconds from the start of the call. */
    from: number;
    to: number;
    /** The person cut this answer short. */
    interrupted?: boolean;
    /** A check stopped it. Do not show the text. */
    stopped?: boolean;
};
type LiveCallEvents = {
    state: LiveCallState;
    /** A turn started or grew. */
    caption: LiveTurn;
    /** Answers to your `watch` questions, as the words arrive. */
    signal: {
        who: "user" | "agent";
        answers: Record<string, number | string | null>;
        turn?: LiveTurn;
    };
    /** What the voice should look like now, from your `expressions`. */
    expression: {
        name: string;
        turn?: LiveTurn;
    };
    /**
     * Loudness from 0 to 1, about twenty times a second. `tone` is how bright the
     * agent sounds, from 0 like "oo" to 1 like "ee". Use both to shape a mouth.
     */
    levels: {
        agent: number;
        user: number;
        tone: number;
    };
    interrupted: LiveTurn | undefined;
    /** A check failed, or did not finish in time. */
    blocked: {
        who: "user" | "agent";
        questions: string[];
    };
    /** Work for your app when `handoff.to` is "app". Answer with `client.realtime.tell`. */
    task: {
        id: string;
        turns: LiveTurn[];
    };
    /** From the end of the person's speech to the first sound of the reply. */
    reply: {
        ms: number;
    };
    ended: {
        reason: "left" | "remote" | "connection" | "microphone";
        turns: LiveTurn[];
    };
};
type LiveCallOptions = {
    /** Send the offer to your server and return the ticket. */
    connect(offer: {
        sdp: string;
        channel: number;
    }, signal: AbortSignal): Promise<LiveCallTicket>;
    /** Pass one made during a tap if your page must unlock audio itself. */
    audioContext?: AudioContext;
    microphone?: MediaStream | MediaTrackConstraints;
    /** Set false when your app only displays captions. The call still uses live minutes. */
    playback?: boolean;
    /** Serve `liveAudioWorklet()` here if your security policy blocks blob scripts. */
    workletUrl?: string;
    /** Milliseconds of delay for checks. Defaults to 160 with a guard, otherwise 0. */
    hold?: number;
    signal?: AbortSignal;
};
/** Tell agreement such as "mm-hmm" from an interruption. Undefined until a word is clear. */
declare function isBackchannel(text: string): boolean | undefined;
/** Group timed fragments. Both people can be talking at once. */
declare function addWords(turns: LiveTurn[], who: LiveTurn["who"], text: string, from: number, to: number): LiveTurn | undefined;
/**
 * A live voice call in the browser. Audio goes straight to the voice model.
 * Your server only opens the call, so its key never reaches the page.
 *
 * ```ts
 * const call = await startLiveCall({
 *   connect: (offer) => post("/api/call", offer),
 * });
 * call.on("caption", (turn) => show(turn.who, turn.text));
 * ```
 */
declare function startLiveCall(options: LiveCallOptions): Promise<LiveCall>;
declare class LiveCall {
    private readonly options;
    id: string;
    state: LiveCallState;
    readonly turns: LiveTurn[];
    readonly context: AudioContext;
    private readonly listeners;
    private readonly abort;
    private peer?;
    private channel?;
    private node?;
    private microphone?;
    private element?;
    private gate;
    private ticker?;
    private lost?;
    private muted;
    /** When the person last began to talk over the agent. */
    private overlapAt;
    private clock;
    private userQuietAt;
    private working;
    private shown;
    private sources;
    private handoff;
    constructor(options: LiveCallOptions);
    on<K extends keyof LiveCallEvents>(type: K, listener: (value: LiveCallEvents[K]) => void): () => undefined;
    private emit;
    private set;
    private mixer;
    /** @internal Use startLiveCall. */
    open(): Promise<void>;
    private listen;
    private worklet;
    private connected;
    /** Events from the audio engine. */
    private heard;
    private last;
    /** Events from the voice model. */
    private receive;
    private block;
    private tick;
    /** Stop sending the person's voice. The agent can still finish speaking. */
    mute(on?: boolean): boolean;
    get isMuted(): boolean;
    /** Quieten the current answer without speaking. */
    hush(): void;
    private tell;
    /** Leave the call. */
    end(): Promise<void>;
    private close;
}

export { type GuardLimits, type LiveAnswer, LiveCall, type LiveCallEvents, type LiveCallOptions, type LiveCallState, type LiveCallTicket, type LiveTurn, type RealtimeBuffer, type RealtimeBufferOptions, type SpokenTarget, type TargetDecision, type VoiceInputOptions, type VoiceTurn, addWords, createRealtimeBuffer, isBackchannel, liveAudioWorklet, matchSpokenTarget, previewSpokenTarget, startLiveCall, startVoiceInput, voiceInputWorklet };
