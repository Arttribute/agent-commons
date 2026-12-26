import { LiveGate, type GuardLimits, type LiveAnswer } from "./live-gate";
import {
  liveAudioWorklet,
  type MixerCommand,
  type MixerEvent,
} from "./live-mixer";

export { liveAudioWorklet };
export { startVoiceInput, voiceInputWorklet, type VoiceInputOptions, type VoiceTurn } from "./voice-input";
export { matchSpokenTarget, previewSpokenTarget, type SpokenTarget, type TargetDecision } from "./spoken-target";
export type { GuardLimits, LiveAnswer };

/** What your server gets from `client.realtime.start` and passes on. */
export type LiveCallTicket = {
  id: string;
  sdp: string;
  endsAt?: string;
  guard?: GuardLimits | null;
  handoff?: "agent" | "app" | null;
};
export type LiveCallState =
  | "connecting"
  | "listening"
  | "hearing"
  | "thinking"
  | "speaking"
  | "ended";
export type LiveTurn = {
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
export type LiveCallEvents = {
  state: LiveCallState;
  /** A turn started or grew. */
  caption: LiveTurn;
  /** Answers to your `watch` questions, as the words arrive. */
  signal: { who: "user" | "agent"; answers: Record<string, number | string | null>; turn?: LiveTurn };
  /** What the voice should look like now, from your `expressions`. */
  expression: { name: string; turn?: LiveTurn };
  /**
   * Loudness from 0 to 1, about twenty times a second. `tone` is how bright the
   * agent sounds, from 0 like "oo" to 1 like "ee". Use both to shape a mouth.
   */
  levels: { agent: number; user: number; tone: number };
  interrupted: LiveTurn | undefined;
  /** A check failed, or did not finish in time. */
  blocked: { who: "user" | "agent"; questions: string[] };
  /** Work for your app when `handoff.to` is "app". Answer with `client.realtime.tell`. */
  task: { id: string; turns: LiveTurn[] };
  /** From the end of the person's speech to the first sound of the reply. */
  reply: { ms: number };
  ended: { reason: "left" | "remote" | "connection" | "microphone"; turns: LiveTurn[] };
};
export type LiveCallOptions = {
  /** Send the offer to your server and return the ticket. */
  connect(offer: { sdp: string; channel: number }, signal: AbortSignal): Promise<LiveCallTicket>;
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

const channelId = 4;
/** Words arrive at least this many milliseconds before their sound (measured: 130 to 240). */
const wordsLead = 100;
const agreeing = [
  "mm", "mmm", "mhm", "hmm", "hm", "uh-huh", "uh", "huh", "yeah", "yep", "yes", "yup",
  "ok", "okay", "right", "sure", "wow", "oh", "ooh", "cool", "nice", "aha", "ha", "haha",
];
/** Tell agreement such as "mm-hmm" from an interruption. Undefined until a word is clear. */
export function isBackchannel(text: string) {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\s-]/gu, "")
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (!words.length) return undefined;
  if (words.length > 4) return false;
  const last = words.pop()!;
  if (!words.every((word) => agreeing.includes(word) || /^m+$/.test(word))) return false;
  if (agreeing.includes(last) || /^m+$/.test(last)) return true;
  // Transcripts arrive in pieces. "Y" could still become "yeah".
  return agreeing.some((word) => word.startsWith(last)) ? undefined : false;
}

/** Whether the other person has had a turn since this one. */
function answered(turns: LiveTurn[], last: LiveTurn) {
  return turns.some((t) => {
    if (t.who === last.who || t.to <= last.to) return false;
    // Talking over someone takes more than a word or two to be a turn.
    if (t.from < last.to) return t.text.trim().split(/\s+/).length > 2;
    // The agent's shortest reply is a turn. A person's "mm-hmm" is one only
    // when it answers a question.
    return t.who === "agent" || isBackchannel(t.text) !== true || last.text.trim().endsWith("?");
  });
}

/** Group timed fragments. Both people can be talking at once. */
export function addWords(
  turns: LiveTurn[],
  who: LiveTurn["who"],
  text: string,
  from: number,
  to: number,
) {
  const last = [...turns].reverse().find((t) => t.who === who);
  const between = last && answered(turns, last);
  const near = last && from - last.to < 1200;
  // The rest of a stopped sentence belongs to it, and stays hidden with it.
  if (last && !last.interrupted && (near || (!between && !last.stopped))) {
    last.text += text;
    last.to = Math.max(last.to, to);
    return last;
  }
  if (!text.trim()) return undefined;
  const turn: LiveTurn = { id: turns.length + 1, who, text: text.trimStart(), from, to };
  turns.push(turn);
  return turn;
}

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
export async function startLiveCall(options: LiveCallOptions) {
  const call = new LiveCall(options);
  await call.open();
  return call;
}

export class LiveCall {
  id = "";
  state: LiveCallState = "connecting";
  readonly turns: LiveTurn[] = [];
  readonly context: AudioContext;
  private readonly listeners = new Map<string, Set<(value: any) => void>>();
  private readonly abort = new AbortController();
  private peer?: RTCPeerConnection;
  private channel?: RTCDataChannel;
  private node?: AudioWorkletNode;
  private microphone?: MediaStream;
  private element?: HTMLAudioElement;
  private gate = new LiveGate(null, 0);
  private ticker?: ReturnType<typeof setInterval>;
  private lost?: ReturnType<typeof setTimeout>;
  private muted = false;
  /** When the person last began to talk over the agent. */
  private overlapAt = -1e6;
  private clock = Infinity;
  private userQuietAt = 0;
  private working = false;
  private shown = "";
  private sources = new Map<string, LiveTurn>();
  private handoff: LiveCallTicket["handoff"] = null;

  constructor(private readonly options: LiveCallOptions) {
    this.context =
      options.audioContext ?? new AudioContext({ latencyHint: "interactive" });
    options.signal?.addEventListener("abort", () => void this.end(), { once: true });
  }

  on<K extends keyof LiveCallEvents>(type: K, listener: (value: LiveCallEvents[K]) => void) {
    const set = this.listeners.get(type) ?? new Set();
    this.listeners.set(type, set.add(listener));
    return () => void set.delete(listener);
  }
  private emit<K extends keyof LiveCallEvents>(type: K, value: LiveCallEvents[K]) {
    this.listeners.get(type)?.forEach((listener) => listener(value));
  }
  private set(state: LiveCallState) {
    if (this.state === state || this.state === "ended") return;
    this.state = state;
    this.emit("state", state);
  }
  private mixer(command: MixerCommand | { type: "stop" }) {
    this.node?.port.postMessage(command);
  }

  /** @internal Use startLiveCall. */
  async open() {
    try {
      const unlocked = this.context.resume();
      const peer = (this.peer = new RTCPeerConnection());
      const voice = peer.addTransceiver("audio", { direction: "sendrecv" });
      this.channel = peer.createDataChannel("commons", { negotiated: true, id: channelId });
      const ready = this.connected(peer, this.channel);
      ready.catch(() => undefined);

      const offer = (async () => {
        await peer.setLocalDescription(await peer.createOffer());
        await gathered(peer);
        return peer.localDescription!.sdp;
      })();
      const microphone = this.listen();
      // Open the connection during set-up only when no permission question is
      // on the screen. Otherwise a slow answer would use up the call.
      const allowed = await microphoneAllowed();
      if (!allowed || this.options.microphone instanceof MediaStream) await microphone;
      const [ticket, , sdp] = await Promise.all([
        offer.then((value) =>
          this.options.connect({ sdp: value, channel: channelId }, this.abort.signal),
        ),
        this.options.playback === false ? undefined : this.worklet(),
        offer,
        microphone,
        unlocked,
      ]);
      void sdp;
      this.abort.signal.throwIfAborted();
      this.id = ticket.id;
      this.handoff = ticket.handoff ?? null;
      const checked = Object.keys(ticket.guard?.agent ?? {}).length > 0;
      const hold = this.options.hold ?? (checked ? 160 : 0);
      this.gate = new LiveGate(ticket.guard ?? null, hold + wordsLead);

      if (this.options.playback !== false) {
        const node = (this.node = new AudioWorkletNode(this.context, "commons-live", {
          numberOfInputs: 2,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1,
          channelCountMode: "explicit",
          processorOptions: { hold },
        }));
        node.port.onmessage = ({ data }) => this.heard(data);
        node.connect(this.context.destination);
        this.context
          .createMediaStreamSource(await microphone)
          .connect(node, 0, 1);
        peer.ontrack = ({ track }) => {
          const stream = new MediaStream([track]);
          // Chrome only decodes a remote track that an element is also playing.
          this.element = new Audio();
          this.element.muted = true;
          this.element.srcObject = stream;
          void this.element.play().catch(() => undefined);
          this.context.createMediaStreamSource(stream).connect(node, 0, 0);
        };
      }
      await voice.sender.replaceTrack((await microphone).getAudioTracks()[0]);
      await peer.setRemoteDescription({ type: "answer", sdp: ticket.sdp });
      await ready;
      this.ticker = setInterval(() => this.tick(), 25);
      this.set("listening");
    } catch (error) {
      this.close(
        error instanceof DOMException && /NotAllowed|NotFound|NotReadable/.test(error.name)
          ? "microphone"
          : "connection",
      );
      throw error;
    }
  }

  private async listen() {
    const given = this.options.microphone;
    this.microphone =
      given instanceof MediaStream
        ? given
        : await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
              ...given,
            },
          });
    if (this.state === "ended") this.microphone.getTracks().forEach((t) => t.stop());
    this.microphone.getAudioTracks()[0].addEventListener("ended", () => this.close("microphone"));
    return this.microphone;
  }

  private async worklet() {
    const own = this.options.workletUrl;
    const url =
      own ?? URL.createObjectURL(new Blob([liveAudioWorklet()], { type: "text/javascript" }));
    try {
      await this.context.audioWorklet.addModule(url);
    } finally {
      if (!own) URL.revokeObjectURL(url);
    }
  }

  private connected(peer: RTCPeerConnection, channel: RTCDataChannel) {
    channel.onmessage = ({ data }) => {
      try {
        this.receive(JSON.parse(data));
      } catch {
        // Skip an event this version does not know.
      }
    };
    peer.onconnectionstatechange = () => {
      clearTimeout(this.lost);
      if (peer.connectionState === "failed" || peer.connectionState === "closed")
        this.close("connection");
      // Wi-Fi changes often recover within a few seconds.
      if (peer.connectionState === "disconnected")
        this.lost = setTimeout(() => this.close("connection"), 5000);
    };
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The call did not connect")), 15000);
      channel.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      channel.onclose = () => {
        clearTimeout(timer);
        reject(new Error("The call closed"));
        this.close("remote");
      };
      this.abort.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new Error("The call was cancelled"));
      });
    });
  }

  /** Events from the audio engine. */
  private heard(event: MixerEvent) {
    if (this.state === "ended") return;
    if (event.type === "levels") this.emit("levels", { agent: event.agent, user: event.user, tone: event.tone ?? 0.4 });
    if (event.type === "user") {
      if (event.speaking) this.set("hearing");
      else {
        // The engine waits 320 ms to be sure the person has stopped.
        this.userQuietAt = performance.now() - 320;
        if (this.state === "hearing") this.set("thinking");
      }
    }
    if (event.type === "agent") {
      if (event.speaking) {
        this.working = false;
        if (this.userQuietAt) {
          this.emit("reply", { ms: Math.round(performance.now() - this.userQuietAt) });
          this.userQuietAt = 0;
        }
        this.set("speaking");
      } else if (this.state === "speaking") this.set(this.working ? "thinking" : "listening");
    }
    if (event.type === "paused") this.overlapAt = performance.now();
    if (event.type === "resumed") {
      this.userQuietAt = 0;
      this.set("speaking");
    }
    if (event.type === "dropped") {
      this.overlapAt = -1e6;
      this.gate.clear();
      if (event.by === "user") {
        const turn = this.last("agent");
        if (turn) {
          turn.interrupted = true;
          this.emit("caption", turn);
        }
        this.emit("interrupted", turn);
      }
    }
  }

  private last(who: LiveTurn["who"]) {
    for (let i = this.turns.length - 1; i >= 0; i--)
      if (this.turns[i].who === who) return this.turns[i];
    return undefined;
  }

  /** Events from the voice model. */
  private receive(event: any) {
    if (event.type === "session.input_transcript.delta" || event.type === "session.output_transcript.delta") {
      const who = event.type.includes("input") ? "user" : "agent";
      const turn = addWords(this.turns, who, event.delta, event.start_ms, event.end_ms);
      const now = performance.now();
      // The quickest delivery so far links the call's clock to this one.
      this.clock = Math.min(this.clock, now - event.end_ms);
      if (!turn) return;
      this.sources.set(event.event_id, turn);
      if (this.sources.size > 600)
        this.sources = new Map([...this.sources].slice(-300));
      if (who === "agent") this.gate.words(event.event_id, now);
      else if (now < this.overlapAt + 3000 && this.clock + event.end_ms > this.overlapAt) {
        // Words over the agent's answer end it, even if they arrive after
        // playback carried on. "Mm-hmm" does not, and neither do late
        // transcripts of something said before the overlap.
        const agreed = isBackchannel(turn.text);
        if (agreed) this.mixer({ type: "resume" });
        if (agreed === false) {
          this.overlapAt = -1e6;
          this.mixer({ type: "drop", by: "user" });
        }
      }
      if (!turn.stopped) this.emit("caption", turn);
      return;
    }
    if (event.type === "decision.event" && event.source_event_type) {
      const who = event.source_event_type.includes("input") ? "user" : "agent";
      const raw: any[] = event.event?.decision?.answers ?? [];
      const answers: LiveAnswer[] = raw.map((a) => ({
        name: a.name,
        value: a.type === "predicate" ? a.probability : a.type === "refusal" ? null : (a.choice ?? a.score),
      }));
      const turn = this.sources.get(event.source_event_id) ?? this.last(who);
      const { failing, fresh } = this.gate.decide(
        who,
        event.source_event_id,
        answers,
        raw.filter((a) => a.type === "refusal").map((a) => a.name),
      );
      if (fresh.length) return this.block(who, fresh, turn);
      if (failing.length) {
        // The rest of a stopped answer must stay unheard too.
        if (who === "agent") this.mixer({ type: "drop" });
        if (turn && !turn.stopped) {
          turn.stopped = true;
          this.emit("caption", turn);
        }
        return;
      }
      this.tick();
      const shown = who === "agent" && answers.find((a) => a.name === "expression")?.value;
      // The question is asked again with every few words. Only tell news.
      if (typeof shown === "string" && this.shown !== `${turn?.id}:${shown}`) {
        this.shown = `${turn?.id}:${shown}`;
        this.emit("expression", { name: shown, turn });
      }
      this.emit("signal", {
        who,
        turn,
        answers: Object.fromEntries(answers.map((a) => [a.name, a.value])),
      });
      return;
    }
    if (event.type === "session.delegation.created" && this.handoff) {
      this.working = true;
      this.set("thinking");
      if (this.handoff === "app")
        this.emit("task", { id: event.delegation.id, turns: this.turns.filter((t) => !t.stopped) });
    }
  }

  private block(who: "user" | "agent", questions: string[], turn?: LiveTurn) {
    // Either way the current answer must not be heard. The server steers.
    this.mixer({ type: "drop" });
    if (turn) {
      turn.stopped = true;
      this.emit("caption", turn);
    }
    this.emit("blocked", { who, questions });
  }

  private tick() {
    const before = this.gate.locked;
    const { locked, late } = this.gate.tick(performance.now());
    if (late) return this.block("agent", ["unavailable"], this.last("agent"));
    if (locked !== before || locked) this.mixer({ type: locked ? "lock" : "unlock" });
  }

  /** Stop sending the person's voice. The agent can still finish speaking. */
  mute(on = true) {
    this.muted = on;
    this.microphone?.getAudioTracks().forEach((track) => (track.enabled = !on));
    this.mixer({ type: "deaf", on });
    this.tell({ type: on ? "session.input_audio.mute" : "session.input_audio.unmute" });
    return this.muted;
  }
  get isMuted() {
    return this.muted;
  }
  /** Quieten the current answer without speaking. */
  hush() {
    this.mixer({ type: "drop" });
  }
  private tell(event: object) {
    if (this.channel?.readyState === "open")
      this.channel.send(JSON.stringify({ event_id: crypto.randomUUID(), ...event }));
  }

  /** Leave the call. */
  async end() {
    if (this.state === "ended") return;
    this.tell({ type: "session.close" });
    // Let the message leave before the connection goes.
    await new Promise((resolve) => setTimeout(resolve, 120));
    this.close("left");
  }

  private close(reason: LiveCallEvents["ended"]["reason"]) {
    if (this.state === "ended") return;
    this.set("ended");
    this.abort.abort();
    clearInterval(this.ticker);
    clearTimeout(this.lost);
    this.mixer({ type: "stop" });
    this.node?.disconnect();
    if (!(this.options.microphone instanceof MediaStream))
      this.microphone?.getTracks().forEach((track) => track.stop());
    if (this.element) this.element.srcObject = null;
    this.channel?.close();
    this.peer?.close();
    if (!this.options.audioContext) void this.context.close().catch(() => undefined);
    this.emit("ended", { reason, turns: this.turns });
    this.listeners.clear();
  }
}

async function microphoneAllowed() {
  try {
    const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
    return status.state === "granted";
  } catch {
    return false;
  }
}

function gathered(peer: RTCPeerConnection) {
  if (peer.iceGatheringState === "complete") return;
  return new Promise<void>((resolve) => {
    // Local addresses arrive at once. Do not wait on a slow network interface.
    const timer = setTimeout(resolve, 600);
    peer.addEventListener("icegatheringstatechange", () => {
      if (peer.iceGatheringState !== "complete") return;
      clearTimeout(timer);
      resolve();
    });
  });
}
export { createRealtimeBuffer, type RealtimeBuffer, type RealtimeBufferOptions } from "./realtime-buffer";
