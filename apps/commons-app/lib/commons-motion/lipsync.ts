import type { MouthSample } from './agent';
import { clamp } from './springs';

const SHUT: MouthSample = { open: 0, wide: 0, round: 0, active: false };

/** Turns loudness and tone into a mouth shape. Works for any voice: it keeps its own running idea of "loud". */
export class Shaper {
  private peak = 0.08; private floor = 0.004; private hold = 0;
  constructor(private hang = 0.28) {}
  /** rms 0..1, tone = brightness 0 (dark, "oo") .. 1 (bright, "ee"/"s"), dt in seconds */
  next(rms: number, tone: number, dt: number): MouthSample {
    this.peak = Math.max(rms, this.peak - this.peak * 0.12 * dt, 0.05);
    this.floor += (Math.min(rms, this.peak * 0.15) - this.floor) * Math.min(1, dt * 0.8);
    const v = clamp((rms - this.floor * 1.6 - 0.003) / (this.peak * 0.8));
    this.hold = v > 0.05 ? this.hang : Math.max(0, this.hold - dt);
    return { open: Math.pow(v, 0.72), wide: clamp((tone - 0.42) * 2.6), round: clamp((0.3 - tone) * 3.4), active: this.hold > 0 };
  }
}

/** Live audio: a WebRTC track, an <audio> element or any Web Audio node. */
export class AudioMouth {
  readonly analyser: AnalyserNode;
  private wave: Float32Array<ArrayBuffer>; private spec: Uint8Array<ArrayBuffer>; private shape = new Shaper(); private last = 0; private el?: HTMLAudioElement; private src?: AudioNode;
  /** Last measured level, 0..1. */
  level = 0;
  constructor(readonly ctx: AudioContext) {
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 1024; this.analyser.smoothingTimeConstant = 0.35;
    this.wave = new Float32Array(1024); this.spec = new Uint8Array(512);
  }
  /** Listens to a node without changing what you hear. */
  fromNode(n: AudioNode) { this.src?.disconnect(this.analyser); this.src = n; n.connect(this.analyser); return this; }
  fromStream(s: MediaStream) {
    // Chrome only decodes a remote WebRTC track while a media element also plays it, so keep a silent one.
    this.el = new Audio(); this.el.muted = true; this.el.srcObject = s; this.el.play().catch(() => {});
    return this.fromNode(this.ctx.createMediaStreamSource(s));
  }
  /** An element can be tapped once. After this its sound runs through the AudioContext. */
  fromElement(el: HTMLMediaElement) { const n = this.ctx.createMediaElementSource(el); n.connect(this.ctx.destination); return this.fromNode(n); }
  sample = (now: number): MouthSample => {
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016); this.last = now;
    this.analyser.getFloatTimeDomainData(this.wave); this.analyser.getByteFrequencyData(this.spec);
    let e = 0; for (const v of this.wave) e += v * v; const rms = Math.sqrt(e / this.wave.length);
    const hz = this.ctx.sampleRate / 1024, band = (a: number, b: number) => { let s = 0, i0 = Math.max(1, Math.round(a / hz)), i1 = Math.round(b / hz); for (let i = i0; i <= i1; i++) s += this.spec[i]; return s / (i1 - i0 + 1); };
    const low = band(150, 650), mid = band(700, 1500), high = band(1800, 4200);
    const m = this.shape.next(rms, (mid * 0.45 + high * 1.25) / (low + mid + high + 1), dt); this.level = m.open; return m;
  };
  stop() { this.src?.disconnect(this.analyser); this.src = undefined; if (this.el) { this.el.srcObject = null; this.el = undefined; } }
}

/** Raw PCM16 chunks from a WebSocket (24 kHz by default). Call push() when you schedule each chunk for playback. */
export class PcmMouth {
  private frames: { at: number; rms: number; tone: number }[] = []; private shape = new Shaper(); private last = 0; private end = 0;
  /** @param clock seconds on the same clock as `startAt`, normally () => audioContext.currentTime */
  constructor(private clock: () => number, private rate = 24000) {}
  /** startAt: when this chunk starts playing. Leave it out to follow straight after the last one. */
  push(pcm: Int16Array, startAt = Math.max(this.clock(), this.end)) {
    const n = Math.round(this.rate * 0.02);
    for (let i = 0; i < pcm.length; i += n) {
      let e = 0, zc = 0; const to = Math.min(pcm.length, i + n);
      for (let j = i; j < to; j++) { const v = pcm[j] / 32768; e += v * v; if (j > i && (pcm[j] >= 0) !== (pcm[j - 1] >= 0)) zc++; }
      const hz = (zc / 2) / ((to - i) / this.rate);
      this.frames.push({ at: startAt + i / this.rate, rms: Math.sqrt(e / (to - i)), tone: clamp((hz - 200) / 2600) });
    }
    this.end = startAt + pcm.length / this.rate;
  }
  /** Call when the person interrupts and you flush playback. */
  clear() { this.frames.length = 0; this.end = 0; }
  sample = (now: number): MouthSample => {
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016), t = this.clock(); this.last = now;
    while (this.frames.length > 1 && this.frames[1].at <= t) this.frames.shift();
    const f = this.frames[0]; if (f && t > this.end) this.frames.length = 0;
    return f && f.at <= t ? this.shape.next(f.rms, f.tone, dt) : this.shape.next(0, 0.4, dt);
  };
}

const VOWEL: Record<string, [number, number, number]> = { a: [0.95, 0.1, 0], e: [0.6, 0.85, 0], i: [0.55, 0.9, 0], o: [0.8, 0, 0.75], u: [0.5, 0, 1], y: [0.45, 0.7, 0] };
/** open, wide, round for one letter */
export function letterShape(ch: string): [number, number, number] {
  const c = ch.toLowerCase();
  if (VOWEL[c]) return VOWEL[c]; if ('mbp'.includes(c)) return [0, 0, 0]; if ('fv'.includes(c)) return [0.14, 0.4, 0]; if ('wq'.includes(c)) return [0.3, 0, 1];
  if ('szcxj'.includes(c)) return [0.22, 0.9, 0]; if (/[a-z0-9]/.test(c)) return [0.34, 0.3, 0]; return [0, 0, 0];
}

/** Text without sound: the mouth reads the words as they appear. */
export class TextMouth {
  private text = ''; private at = 0; private from = 0; /** letters per second */ cps = 15;
  /** Letters to act out, in reading order. */
  say(text: string) { if (!this.text || this.at >= this.text.length) { this.text = ''; this.at = 0; } this.text += text; }
  /** Drop what is left, for example when the answer is cut short. */
  stop() { this.text = ''; this.at = 0; }
  get left() { return this.text.length - this.at; }
  sample = (now: number): MouthSample => {
    const dt = Math.min(0.1, (now - this.from) / 1000 || 0.016); this.from = now;
    if (this.at >= this.text.length) return SHUT;
    const ch = this.text[Math.floor(this.at)], pause = /[.!?]/.test(ch) ? 0.12 : /[,;:\n]/.test(ch) ? 0.25 : 1;
    // stay close to the visible text: speed up when it runs ahead
    this.at += dt * (this.cps + Math.max(0, this.left - 30) * 1.6) * pause;
    const [o, w, r] = letterShape(ch); return { open: o * (0.82 + Math.random() * 0.25), wide: w, round: r, active: true };
  };
}
