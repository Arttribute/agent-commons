import { LiveCall, type LiveCallOptions } from "./realtime";

export type VoiceTurn = {
  /** Monotonic within this input. Associate with the UI snapshot taken at onStart. */
  id: number;
  /** Provisional caption. Transcribe audio for final text, since captions can lag the last word. */
  caption?: string;
  audio: Blob;
  durationMs: number;
};
export type VoiceInputOptions = {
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

const rate = 24000;
const frameMs = 20;
const samples = (rate * frameMs) / 1000;

/** Build a mono 24 kHz, PCM16 WAV without a codec or browser-specific container. */
function wav(frames: Float32Array[]) {
  const size = frames.length * samples * 2;
  const bytes = new ArrayBuffer(44 + size);
  const out = new DataView(bytes);
  const tag = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i));
  };
  tag(0, "RIFF");
  out.setUint32(4, 36 + size, true);
  tag(8, "WAVEfmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  tag(36, "data");
  out.setUint32(40, size, true);
  let at = 44;
  for (const frame of frames)
    for (const value of frame) {
      out.setInt16(
        at,
        Math.max(-32768, Math.min(32767, Math.round(value * 32768))),
        true
      );
      at += 2;
    }
  return new Blob([bytes], { type: "audio/wav" });
}

/** Continuous speech detection independent of microphone and transport. */
export class SpeechTurns {
  private frames: Float32Array[] = [];
  private floor = 0.002;
  private onset = 0;
  private quiet = 0;
  private voiced = 0;
  private live = false;
  private active = false;
  private caption = "";
  private id = 0;
  private count = 0;
  private reliable = false;
  private lastWord = 0;
  private readonly pause: number;
  private readonly max: number;
  constructor(private readonly options: VoiceInputOptions) {
    this.pause = Math.min(4000, Math.max(300, options.pauseMs ?? 820));
    this.max = Math.min(60000, Math.max(1000, options.maxTurnMs ?? 30000));
  }
  connected(value: boolean) {
    this.live = value;
    if (!value) this.reliable = false;
  }
  words(text: string) {
    if (!this.active || !this.reliable) return;
    this.caption += text;
    this.lastWord = this.frames.length;
    this.options.onCaption?.(this.id, this.caption.trim());
  }
  push(frame: Float32Array) {
    let power = 0;
    for (const x of frame) power += x * x;
    const rms = Math.sqrt(power / frame.length);
    if (++this.count % 3 === 0) this.options.onLevel?.(Math.min(1, rms * 8));
    this.frames.push(frame);
    const loud = rms > Math.max(0.01, this.floor * 3.2);
    if (!this.active) {
      if (!loud) this.floor = this.floor * 0.95 + rms * 0.05;
      if (this.frames.length > 16) this.frames.shift();
      this.onset = loud ? this.onset + 1 : Math.max(0, this.onset - 2);
      if (this.onset < 4) return;
      this.active = true;
      this.voiced = this.onset;
      this.reliable = this.live;
      this.options.onStart?.(++this.id);
    } else {
      if (loud) this.voiced++;
      this.quiet = loud ? 0 : this.quiet + frameMs;
      if (this.quiet >= this.pause || this.frames.length * frameMs >= this.max)
        this.finish();
    }
  }
  finish(discard = false) {
    const { id, active, frames, caption, voiced, reliable, lastWord } = this;
    const end =
      frames.length - Math.max(0, Math.floor((this.quiet - 180) / frameMs));
    this.frames = [];
    this.caption = "";
    this.active = false;
    this.onset = this.quiet = this.voiced = this.lastWord = 0;
    if (!active) return;
    if (discard || voiced < 8) {
      this.options.onDiscard?.(id);
      return;
    }
    // No caption near the end usually means we lost the connection mid-sentence.
    const usable =
      reliable && caption.trim() && (end - lastWord) * frameMs < 1100;
    this.options.onTurn({
      id,
      caption: usable ? caption.trim() : undefined,
      audio: wav(frames.slice(0, end)),
      durationMs: end * frameMs,
    });
  }
}

export function voiceInputWorklet() {
  return "class Input extends AudioWorkletProcessor{constructor(){super();this.data=new Float32Array(480);this.index=0}process(inputs){const channel=inputs[0]?.[0];if(channel)for(const x of channel){this.data[this.index++]=x;if(this.index===480){this.port.postMessage(this.data,[this.data.buffer]);this.data=new Float32Array(480);this.index=0}}return true}}registerProcessor('commons-input',Input)";
}

/**
 * Detect speech on device and optionally stream provisional captions through Commons.
 * The caller controls where each turn is transcribed. Cancel on visibility loss.
 */
export async function startVoiceInput(options: VoiceInputOptions) {
  options.signal?.throwIfAborted();
  const context = new AudioContext({
    sampleRate: rate,
    latencyHint: "interactive",
  });
  const supplied = options.microphone instanceof MediaStream;
  const abort = new AbortController();
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const turns = new SpeechTurns({
    ...options,
    onTurn(turn) {
      try {
        options.onTurn(turn);
      } finally {
        if (options.single) stop("stop");
      }
    },
  });
  function stop(
    reason: Parameters<NonNullable<VoiceInputOptions["onEnd"]>>[0]
  ) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", cancel);
    abort.abort();
    node?.disconnect();
    node?.port.close();
    if (!supplied) stream?.getTracks().forEach((t) => t.stop());
    void context.close().catch(() => {});
    try {
      turns.finish(reason === "cancel" || reason === "microphone");
    } finally {
      options.onEnd?.(reason);
    }
  }
  const cancel = () => stop("cancel");
  options.signal?.addEventListener("abort", cancel, { once: true });
  try {
    await context.resume();
    stream =
      options.microphone instanceof MediaStream
        ? options.microphone
        : await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              autoGainControl: true,
              noiseSuppression: true,
              channelCount: 1,
              ...options.microphone,
            },
          });
    if (closed && !supplied) stream.getTracks().forEach((t) => t.stop());
    abort.signal.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    if (!track || track.readyState === "ended")
      throw Error("A live microphone is required.");
    track.addEventListener("ended", () => stop("microphone"), {
      signal: abort.signal,
    });
    const url =
      options.workletUrl ??
      URL.createObjectURL(
        new Blob([voiceInputWorklet()], { type: "text/javascript" })
      );
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      if (!options.workletUrl) URL.revokeObjectURL(url);
    }
    abort.signal.throwIfAborted();
    node = new AudioWorkletNode(context, "commons-input", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    node.port.onmessage = ({ data }) => {
      if (!closed) turns.push(data);
    };
    node.onprocessorerror = () => stop("microphone");
    context.createMediaStreamSource(stream).connect(node);
    node.connect(context.destination);
    timer = setTimeout(
      () => stop("timeout"),
      Math.max(1000, Math.min(3600000, options.timeoutMs ?? 300000))
    );
    if (options.connect) {
      options.onConnection?.("connecting");
      const call = new LiveCall({
        connect: options.connect,
        signal: abort.signal,
        microphone: stream,
        audioContext: context,
        playback: false,
      });
      let prior = "",
        last = -1;
      call.on("caption", (turn) => {
        if (turn.who !== "user" || turn.stopped) return;
        const delta =
          turn.id === last && turn.text.startsWith(prior)
            ? turn.text.slice(prior.length)
            : turn.text;
        last = turn.id;
        prior = turn.text;
        if (delta) turns.words(delta);
      });
      call.on("ended", () => {
        turns.connected(false);
        if (!closed) options.onConnection?.("local");
      });
      void call
        .open()
        .then(() => {
          if (!closed && call.state !== "ended") {
            turns.connected(true);
            options.onConnection?.("live");
          }
        })
        .catch(() => {
          /* LiveCall emits ended on failure. Keep recording locally. */
        });
    } else options.onConnection?.("local");
    return {
      stop: () => stop("stop"),
      cancel,
      get closed() {
        return closed;
      },
    };
  } catch (error) {
    cancel();
    throw error;
  }
}
