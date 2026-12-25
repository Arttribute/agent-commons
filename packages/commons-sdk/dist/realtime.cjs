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

// src/realtime.ts
var realtime_exports = {};
__export(realtime_exports, {
  LiveCall: () => LiveCall,
  addWords: () => addWords,
  isBackchannel: () => isBackchannel,
  liveAudioWorklet: () => liveAudioWorklet,
  startLiveCall: () => startLiveCall
});
module.exports = __toCommonJS(realtime_exports);

// src/live-gate.ts
var LiveGate = class {
  constructor(limits, grace, patience = 2500) {
    this.limits = limits;
    this.grace = grace;
    this.patience = patience;
    this.waiting = [];
    this.tripped = /* @__PURE__ */ new Set();
    this.locked = false;
  }
  /** Words the agent is about to say. */
  words(id, now) {
    if (this.limits && Object.keys(this.limits.agent).length)
      this.waiting.push({ id, at: now });
  }
  /**
   * Returns the questions over their limit. `fresh` ones have not been acted
   * on yet, because the same words are judged again with every new fragment.
   */
  decide(who, source, answers, refused) {
    if (who === "agent") {
      const index = this.waiting.findIndex((w) => w.id === source);
      if (index >= 0) this.waiting.splice(0, index + 1);
    }
    const failing = [];
    const fresh = [];
    for (const [name, limit] of Object.entries(this.limits?.[who] ?? {})) {
      const answer = answers.find((a) => a.name === name);
      const probability = typeof answer?.value === "number" ? answer.value : void 0;
      if (probability === void 0 && !refused.includes(name)) continue;
      const key = who + ":" + name;
      if (probability !== void 0 && probability < limit) {
        if (probability < limit / 2) this.tripped.delete(key);
      } else {
        failing.push(name);
        if (this.tripped.has(key)) continue;
        this.tripped.add(key);
        fresh.push(name);
      }
    }
    if (failing.length) this.waiting = [];
    return { failing, fresh };
  }
  /** Call often. `late` means the words must not be heard. */
  tick(now) {
    const oldest = this.waiting[0];
    const waited = oldest ? now - oldest.at : 0;
    this.locked = waited > this.grace;
    if (waited <= this.patience) return { locked: this.locked, late: false };
    this.waiting = [];
    this.locked = false;
    return { locked: false, late: true };
  }
  clear() {
    this.waiting = [];
    this.locked = false;
  }
};

// src/live-mixer.ts
var LiveMixer = class {
  constructor(rate, options, post) {
    const hold = Math.round((options.hold || 0) * rate / 1e3);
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
      floor: 4e-3,
      loud: 0,
      soft: 0,
      userSpeaking: false,
      userMs: 0,
      waited: 0,
      quietMs: 0,
      sinceLevels: 0,
      peakAgent: 0,
      peakUser: 0
    };
  }
  command(c) {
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
  drop(by) {
    const s = this.s;
    s.paused = false;
    s.locked = false;
    s.quiet = true;
    s.flush = true;
    s.quietMs = 0;
    this.post({ type: "dropped", by });
  }
  process(agent, mic, out) {
    const s = this.s;
    const ring = s.ring;
    const size = ring.length;
    const n = out.length;
    const ms = n / this.rate * 1e3;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = agent ? agent[i] : 0;
      ring[(s.write + i) % size] = v;
      sum += v * v;
    }
    s.write += n;
    s.agentIn = Math.sqrt(sum / n) > 4e-3 ? 0 : s.agentIn + ms;
    sum = 0;
    if (mic && !s.deaf) for (let i = 0; i < n; i++) sum += mic[i] * mic[i];
    const level = Math.sqrt(sum / n);
    const audible = s.agentOut < 250;
    const threshold = audible ? Math.max(0.016, s.floor * 5) : Math.max(9e-3, s.floor * 3.5);
    const isLoud = level > threshold;
    s.floor += (level - s.floor) * (level < s.floor ? 0.02 : isLoud ? 2e-5 : 8e-4);
    s.floor = Math.max(5e-4, s.floor);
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
      else if (!s.userSpeaking && s.waited > (spoke < 330 ? 40 : 950)) {
        if (spoke >= 330 && s.agentIn > 260) this.drop("user");
        else {
          s.paused = false;
          this.post({ type: "resumed" });
        }
      }
    }
    if (s.quiet) {
      s.quietMs += ms;
      if (s.agentIn > 200 || !s.userSpeaking && !wasSpeaking && s.soft > 1100 && s.quietMs > 1500)
        s.quiet = false;
    }
    if ((s.quiet || s.flush) && s.gain <= 0) {
      s.read = s.write - n - s.hold;
      s.flush = false;
    }
    const silent = s.paused || s.locked || s.quiet || s.flush;
    const ducked = audible && !s.userSpeaking && s.loud >= 35;
    const goal = silent ? 0 : ducked ? 0.35 : 1;
    const step = 1 / ((goal < s.gain ? 0.012 : 0.03) * this.rate);
    if (!silent && s.write - n - s.read > s.hold + 0.04 * this.rate) {
      let gap = 0;
      for (let i = 0; i < n * 2; i++) gap += Math.abs(ring[((s.read + i) % size + size) % size]);
      if (gap / (n * 2) < 25e-4) s.read += n;
    }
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
    }
    const heard = Math.sqrt(sum / n);
    s.agentOut = heard > 3e-3 ? 0 : s.agentOut + ms;
    const speaking = s.agentOut < 700 && !s.quiet;
    if (speaking !== s.agentSpeaking) {
      s.agentSpeaking = speaking;
      this.post({ type: "agent", speaking });
    }
    s.peakAgent = Math.max(s.peakAgent * 0.8, heard);
    s.peakUser = Math.max(s.peakUser * 0.8, level);
    s.sinceLevels += ms;
    if (s.sinceLevels > 45) {
      s.sinceLevels = 0;
      this.post({
        type: "levels",
        agent: Math.min(1, s.peakAgent * 5),
        user: Math.min(1, s.peakUser * 5),
        lag: Math.round((s.write - s.read) / this.rate * 1e3)
      });
    }
  }
};
function liveAudioWorklet() {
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

// src/realtime.ts
var channelId = 4;
var wordsLead = 100;
var agreeing = [
  "mm",
  "mmm",
  "mhm",
  "hmm",
  "hm",
  "uh-huh",
  "uh",
  "huh",
  "yeah",
  "yep",
  "yes",
  "yup",
  "ok",
  "okay",
  "right",
  "sure",
  "wow",
  "oh",
  "ooh",
  "cool",
  "nice",
  "aha",
  "ha",
  "haha"
];
function isBackchannel(text) {
  const words = text.toLowerCase().replace(/[^\p{L}\s-]/gu, "").trim().split(/[\s-]+/).filter(Boolean);
  if (!words.length) return void 0;
  if (words.length > 4) return false;
  const last = words.pop();
  if (!words.every((word) => agreeing.includes(word) || /^m+$/.test(word))) return false;
  if (agreeing.includes(last) || /^m+$/.test(last)) return true;
  return agreeing.some((word) => word.startsWith(last)) ? void 0 : false;
}
function addWords(turns, who, text, from, to) {
  const last = [...turns].reverse().find((t) => t.who === who);
  const between = last && turns.some(
    (t) => t.who !== who && t.to > last.to && t.text.trim().split(/\s+/).length > 2
  );
  const near = last && from - last.to < 1200;
  if (last && !last.interrupted && (near || !between && !last.stopped)) {
    last.text += text;
    last.to = Math.max(last.to, to);
    return last;
  }
  if (!text.trim()) return void 0;
  const turn = { id: turns.length + 1, who, text: text.trimStart(), from, to };
  turns.push(turn);
  return turn;
}
async function startLiveCall(options) {
  const call = new LiveCall(options);
  await call.open();
  return call;
}
var LiveCall = class {
  constructor(options) {
    this.options = options;
    this.id = "";
    this.state = "connecting";
    this.turns = [];
    this.listeners = /* @__PURE__ */ new Map();
    this.abort = new AbortController();
    this.gate = new LiveGate(null, 0);
    this.muted = false;
    /** When the person last began to talk over the agent. */
    this.overlapAt = -1e6;
    this.clock = Infinity;
    this.userQuietAt = 0;
    this.working = false;
    this.sources = /* @__PURE__ */ new Map();
    this.handoff = null;
    this.context = options.audioContext ?? new AudioContext({ latencyHint: "interactive" });
    options.signal?.addEventListener("abort", () => void this.end(), { once: true });
  }
  on(type, listener) {
    const set = this.listeners.get(type) ?? /* @__PURE__ */ new Set();
    this.listeners.set(type, set.add(listener));
    return () => void set.delete(listener);
  }
  emit(type, value) {
    this.listeners.get(type)?.forEach((listener) => listener(value));
  }
  set(state) {
    if (this.state === state || this.state === "ended") return;
    this.state = state;
    this.emit("state", state);
  }
  mixer(command) {
    this.node?.port.postMessage(command);
  }
  /** @internal Use startLiveCall. */
  async open() {
    try {
      const unlocked = this.context.resume();
      const peer = this.peer = new RTCPeerConnection();
      const voice = peer.addTransceiver("audio", { direction: "sendrecv" });
      this.channel = peer.createDataChannel("commons", { negotiated: true, id: channelId });
      const ready = this.connected(peer, this.channel);
      ready.catch(() => void 0);
      const offer = (async () => {
        await peer.setLocalDescription(await peer.createOffer());
        await gathered(peer);
        return peer.localDescription.sdp;
      })();
      const microphone = this.listen();
      const allowed = await microphoneAllowed();
      if (!allowed || this.options.microphone instanceof MediaStream) await microphone;
      const [ticket, , sdp] = await Promise.all([
        offer.then(
          (value) => this.options.connect({ sdp: value, channel: channelId }, this.abort.signal)
        ),
        this.worklet(),
        offer,
        microphone,
        unlocked
      ]);
      void sdp;
      this.abort.signal.throwIfAborted();
      this.id = ticket.id;
      this.handoff = ticket.handoff ?? null;
      const checked = Object.keys(ticket.guard?.agent ?? {}).length > 0;
      const hold = this.options.hold ?? (checked ? 160 : 0);
      this.gate = new LiveGate(ticket.guard ?? null, hold + wordsLead);
      const node = this.node = new AudioWorkletNode(this.context, "commons-live", {
        numberOfInputs: 2,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: "explicit",
        processorOptions: { hold }
      });
      node.port.onmessage = ({ data }) => this.heard(data);
      node.connect(this.context.destination);
      this.context.createMediaStreamSource(await microphone).connect(node, 0, 1);
      peer.ontrack = ({ track }) => {
        const stream = new MediaStream([track]);
        this.element = new Audio();
        this.element.muted = true;
        this.element.srcObject = stream;
        void this.element.play().catch(() => void 0);
        this.context.createMediaStreamSource(stream).connect(node, 0, 0);
      };
      await voice.sender.replaceTrack((await microphone).getAudioTracks()[0]);
      await peer.setRemoteDescription({ type: "answer", sdp: ticket.sdp });
      await ready;
      this.ticker = setInterval(() => this.tick(), 25);
      this.set("listening");
    } catch (error) {
      this.close(
        error instanceof DOMException && /NotAllowed|NotFound|NotReadable/.test(error.name) ? "microphone" : "connection"
      );
      throw error;
    }
  }
  async listen() {
    const given = this.options.microphone;
    this.microphone = given instanceof MediaStream ? given : await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        ...given
      }
    });
    if (this.state === "ended") this.microphone.getTracks().forEach((t) => t.stop());
    this.microphone.getAudioTracks()[0].addEventListener("ended", () => this.close("microphone"));
    return this.microphone;
  }
  async worklet() {
    const own = this.options.workletUrl;
    const url = own ?? URL.createObjectURL(new Blob([liveAudioWorklet()], { type: "text/javascript" }));
    try {
      await this.context.audioWorklet.addModule(url);
    } finally {
      if (!own) URL.revokeObjectURL(url);
    }
  }
  connected(peer, channel) {
    channel.onmessage = ({ data }) => {
      try {
        this.receive(JSON.parse(data));
      } catch {
      }
    };
    peer.onconnectionstatechange = () => {
      clearTimeout(this.lost);
      if (peer.connectionState === "failed" || peer.connectionState === "closed")
        this.close("connection");
      if (peer.connectionState === "disconnected")
        this.lost = setTimeout(() => this.close("connection"), 5e3);
    };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The call did not connect")), 15e3);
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
  heard(event) {
    if (this.state === "ended") return;
    if (event.type === "levels") this.emit("levels", { agent: event.agent, user: event.user });
    if (event.type === "user") {
      if (event.speaking) this.set("hearing");
      else {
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
  last(who) {
    for (let i = this.turns.length - 1; i >= 0; i--)
      if (this.turns[i].who === who) return this.turns[i];
    return void 0;
  }
  /** Events from the voice model. */
  receive(event) {
    if (event.type === "session.input_transcript.delta" || event.type === "session.output_transcript.delta") {
      const who = event.type.includes("input") ? "user" : "agent";
      const turn = addWords(this.turns, who, event.delta, event.start_ms, event.end_ms);
      const now = performance.now();
      this.clock = Math.min(this.clock, now - event.end_ms);
      if (!turn) return;
      this.sources.set(event.event_id, turn);
      if (this.sources.size > 600)
        this.sources = new Map([...this.sources].slice(-300));
      if (who === "agent") this.gate.words(event.event_id, now);
      else if (now < this.overlapAt + 3e3 && this.clock + event.end_ms > this.overlapAt) {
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
      const raw = event.event?.decision?.answers ?? [];
      const answers = raw.map((a) => ({
        name: a.name,
        value: a.type === "predicate" ? a.probability : a.type === "refusal" ? null : a.choice ?? a.score
      }));
      const turn = this.sources.get(event.source_event_id) ?? this.last(who);
      const { failing, fresh } = this.gate.decide(
        who,
        event.source_event_id,
        answers,
        raw.filter((a) => a.type === "refusal").map((a) => a.name)
      );
      if (fresh.length) return this.block(who, fresh, turn);
      if (failing.length) {
        if (turn && !turn.stopped) {
          turn.stopped = true;
          this.emit("caption", turn);
        }
        return;
      }
      this.tick();
      this.emit("signal", {
        who,
        turn,
        answers: Object.fromEntries(answers.map((a) => [a.name, a.value]))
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
  block(who, questions, turn) {
    this.mixer({ type: "drop" });
    if (turn) {
      turn.stopped = true;
      this.emit("caption", turn);
    }
    this.emit("blocked", { who, questions });
  }
  tick() {
    const before = this.gate.locked;
    const { locked, late } = this.gate.tick(performance.now());
    if (late) return this.block("agent", ["unavailable"], this.last("agent"));
    if (locked !== before || locked) this.mixer({ type: locked ? "lock" : "unlock" });
  }
  /** Stop sending the person's voice. The agent can still finish speaking. */
  mute(on = true) {
    this.muted = on;
    this.microphone?.getAudioTracks().forEach((track) => track.enabled = !on);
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
  tell(event) {
    if (this.channel?.readyState === "open")
      this.channel.send(JSON.stringify({ event_id: crypto.randomUUID(), ...event }));
  }
  /** Leave the call. */
  async end() {
    if (this.state === "ended") return;
    this.tell({ type: "session.close" });
    await new Promise((resolve) => setTimeout(resolve, 120));
    this.close("left");
  }
  close(reason) {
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
    if (!this.options.audioContext) void this.context.close().catch(() => void 0);
    this.emit("ended", { reason, turns: this.turns });
    this.listeners.clear();
  }
};
async function microphoneAllowed() {
  try {
    const status = await navigator.permissions.query({ name: "microphone" });
    return status.state === "granted";
  } catch {
    return false;
  }
}
function gathered(peer) {
  if (peer.iceGatheringState === "complete") return;
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 600);
    peer.addEventListener("icegatheringstatechange", () => {
      if (peer.iceGatheringState !== "complete") return;
      clearTimeout(timer);
      resolve();
    });
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LiveCall,
  addWords,
  isBackchannel,
  liveAudioWorklet,
  startLiveCall
});
//# sourceMappingURL=realtime.cjs.map