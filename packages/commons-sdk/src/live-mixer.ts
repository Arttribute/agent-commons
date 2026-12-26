export type MixerOptions = {
  /** Milliseconds of delay that lets a check finish before speech is heard. */
  hold?: number;
};
export type MixerCommand =
  | { type: "lock" | "unlock" | "resume" }
  | { type: "drop"; by?: "user" | "app" }
  | { type: "deaf"; on: boolean };
export type MixerEvent =
  | { type: "levels"; agent: number; user: number; tone: number; lag: number }
  | { type: "agent"; speaking: boolean }
  | { type: "user"; speaking: boolean; ms: number }
  | { type: "paused" }
  | { type: "resumed" }
  | { type: "dropped"; by: "user" | "app" };

/**
 * The audio engine of a live call. It runs on the audio thread, one block of
 * samples at a time, and owns three decisions that cannot wait for a network:
 *
 * - Someone starts to talk over the agent: duck at once, then pause.
 * - It was a cough or "mm-hmm": carry on from the same word.
 * - It was an interruption: drop what is left and stay quiet until the agent
 *   has stopped its old answer.
 *
 * It can also hold speech for a moment, so a check can stop it unheard.
 *
 * The class is turned into source text for an AudioWorklet. Keep it free of
 * imports, outer names and class fields.
 */
export class LiveMixer {
  declare rate: number;
  declare post: (event: MixerEvent) => void;
  declare s: any;

  constructor(
    rate: number,
    options: MixerOptions,
    post: (event: MixerEvent) => void,
  ) {
    const hold = Math.round(((options.hold || 0) * rate) / 1000);
    this.rate = rate;
    this.post = post;
    this.s = {
      ring: new Float32Array(rate * 12),
      write: 0,
      read: -hold,
      hold,
      gain: 1,
      locked: false,
      paused: false,
      quiet: false,
      flush: false,
      deaf: false,
      // Milliseconds since each thing last happened.
      agentIn: 1e6,
      agentOut: 1e6,
      agentSpeaking: false,
      floor: 0.004,
      loud: 0,
      soft: 0,
      userSpeaking: false,
      userMs: 0,
      waited: 0,
      quietMs: 0,
      quietFor: 0,
      sinceLevels: 0,
      peakAgent: 0,
      peakUser: 0,
      sign: 1,
      crossed: 0,
      sounded: 0,
      tone: 0.4,
    };
  }

  command(c: MixerCommand) {
    const s = this.s;
    if (c.type === "lock") s.locked = true;
    if (c.type === "unlock") s.locked = false;
    if (c.type === "deaf") s.deaf = c.on;
    if (c.type === "resume" && s.paused) {
      s.paused = false;
      this.post({ type: "resumed" });
    }
    if (c.type === "drop") this.drop(c.by || "app");
  }

  drop(by: "user" | "app") {
    const s = this.s;
    s.paused = false;
    s.locked = false;
    s.quiet = true;
    s.flush = true;
    s.quietMs = 0;
    // A check can fail before the sound of those words arrives. Stay quiet
    // long enough to cover it. A person who cuts in gets the next answer at once.
    s.quietFor = by === "app" ? 600 : 0;
    this.post({ type: "dropped", by });
  }

  process(
    agent: Float32Array | undefined,
    mic: Float32Array | undefined,
    out: Float32Array,
  ) {
    const s = this.s;
    const ring = s.ring;
    const size = ring.length;
    const n = out.length;
    const ms = (n / this.rate) * 1000;

    // What the agent is saying now, whether or not anyone hears it.
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = agent ? agent[i] : 0;
      ring[(s.write + i) % size] = v;
      sum += v * v;
    }
    s.write += n;
    s.agentIn = Math.sqrt(sum / n) > 0.004 ? 0 : s.agentIn + ms;

    // Is a person talking? Track the room's own noise and ask for more when
    // the agent is audible, because some of it returns through the microphone.
    sum = 0;
    if (mic && !s.deaf) for (let i = 0; i < n; i++) sum += mic[i] * mic[i];
    const level = Math.sqrt(sum / n);
    const audible = s.agentOut < 250;
    const threshold = audible
      ? Math.max(0.016, s.floor * 5)
      : Math.max(0.009, s.floor * 3.5);
    const isLoud = level > threshold;
    s.floor += (level - s.floor) * (level < s.floor ? 0.02 : isLoud ? 0.00002 : 0.0008);
    s.floor = Math.max(0.0005, s.floor);
    if (isLoud) {
      s.loud = Math.min(400, s.loud + ms);
      s.soft = 0;
    } else {
      s.soft += ms;
      if (s.soft > 30) s.loud = Math.max(0, s.loud - ms * 1.5);
    }
    const wasSpeaking = s.userSpeaking;
    if (!s.userSpeaking && s.loud >= (audible ? 110 : 70)) {
      s.userSpeaking = true;
      s.userMs = s.loud;
      this.post({ type: "user", speaking: true, ms: 0 });
      if (audible && !s.quiet && !s.paused) {
        s.paused = true;
        s.waited = 0;
        this.post({ type: "paused" });
      }
    } else if (s.userSpeaking) {
      s.userMs += ms;
      if (s.soft > 320) {
        s.userSpeaking = false;
        s.userMs = Math.max(0, s.userMs - s.soft);
        this.post({ type: "user", speaking: false, ms: s.userMs });
      }
    }

    if (s.paused) {
      const spoke = s.userSpeaking ? Math.max(0, s.userMs - s.soft) : s.userMs;
      s.waited = s.userSpeaking ? 0 : s.waited + ms;
      if (spoke > 900) this.drop("user");
      // A cough carries on at once. Longer sounds could be "stop" or
      // "mm-hmm", so give the words time to arrive and settle it.
      else if (!s.userSpeaking && s.waited > (spoke < 200 ? 40 : 950)) {
        if (spoke >= 200 && s.agentIn > 260) this.drop("user");
        else {
          s.paused = false;
          this.post({ type: "resumed" });
        }
      }
    }
    if (s.quiet) {
      s.quietMs += ms;
      // The old answer has ended, or the agent chose to continue it.
      if (
        s.quietMs > s.quietFor &&
        (s.agentIn > 200 ||
          (!s.userSpeaking && !wasSpeaking && s.soft > 1100 && s.quietMs > 1500))
      )
        s.quiet = false;
    }

    if ((s.quiet || s.flush) && s.gain <= 0) {
      s.read = s.write - n - s.hold;
      s.flush = false;
    }
    const silent = s.paused || s.locked || s.quiet || s.flush;
    const ducked = audible && !s.userSpeaking && s.loud >= 35;
    const goal = silent ? 0 : ducked ? 0.35 : 1;
    // Fast enough to feel immediate, slow enough not to click.
    const step = 1 / ((goal < s.gain ? 0.012 : 0.03) * this.rate);

    // Catch up after a pause by shortening the silences between words.
    if (!silent && s.write - n - s.read > s.hold + 0.04 * this.rate) {
      let gap = 0;
      for (let i = 0; i < n * 2; i++) gap += Math.abs(ring[((s.read + i) % size + size) % size]);
      if (gap / (n * 2) < 0.0025) s.read += n;
    }
    // Never fall further behind than the buffer can remember.
    if (s.write - s.read > size - this.rate) s.read = s.write - n - s.hold;

    sum = 0;
    for (let i = 0; i < n; i++) {
      if (s.gain < goal) s.gain = Math.min(goal, s.gain + step);
      else if (s.gain > goal) s.gain = Math.max(goal, s.gain - step);
      if (s.gain <= 0 && silent) {
        out[i] = 0;
        continue;
      }
      const at = s.read++;
      const v = at < 0 ? 0 : ring[at % size] * s.gain;
      out[i] = v;
      sum += v * v;
      // How often the sound changes direction tells "oo" from "ee".
      if (v > 0.002 || v < -0.002) {
        const sign = v > 0 ? 1 : -1;
        if (sign !== s.sign) s.crossed++;
        s.sign = sign;
      }
    }
    const heard = Math.sqrt(sum / n);
    s.agentOut = heard > 0.003 ? 0 : s.agentOut + ms;
    const speaking = s.agentOut < 700 && !s.quiet;
    if (speaking !== s.agentSpeaking) {
      s.agentSpeaking = speaking;
      this.post({ type: "agent", speaking });
    }

    s.peakAgent = Math.max(s.peakAgent * 0.8, heard);
    s.peakUser = Math.max(s.peakUser * 0.8, level);
    s.sinceLevels += ms;
    if (heard > 0.006) s.sounded += ms;
    if (s.sinceLevels > 45) {
      if (s.sounded > 8) {
        const hertz = (s.crossed / 2 / s.sounded) * 1000;
        s.tone += (Math.min(1, Math.max(0, (hertz - 200) / 2600)) - s.tone) * 0.6;
      }
      s.sinceLevels = s.crossed = s.sounded = 0;
      this.post({
        type: "levels",
        agent: Math.min(1, s.peakAgent * 5),
        user: Math.min(1, s.peakUser * 5),
        tone: Math.round(s.tone * 100) / 100,
        lag: Math.round(((s.write - s.read) / this.rate) * 1000),
      });
    }
  }
}

/** The AudioWorklet module. Serve it yourself if your policy blocks blob scripts. */
export function liveAudioWorklet() {
  return `const LiveMixer = ${LiveMixer.toString()};
registerProcessor("commons-live", class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.mixer = new LiveMixer(sampleRate, options.processorOptions || {}, (event) => this.port.postMessage(event));
    this.port.onmessage = ({ data }) => { if (data.type === "stop") this.stopped = true; else this.mixer.command(data); };
  }
  process(inputs, outputs) {
    this.mixer.process(inputs[0][0], inputs[1] && inputs[1][0], outputs[0][0]);
    return !this.stopped;
  }
});
`;
}
