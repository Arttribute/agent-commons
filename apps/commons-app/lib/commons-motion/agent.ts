import { Springs, approach, clamp, mix, wobble } from './springs';
import { box, line, poly, soften, trace, type Ctx, type Pt } from './geo';
import { FACES, Face, type ExpressionName, type FaceNow } from './face';
import { resolve, type FullLook, type Look } from './look';
import { light, tone } from './clay';
import { rig, type Build, type PropName } from './cast';
import { chestAt, chestPath, collarOn, hold, drawChest, drawGlasses, drawLegs, drawLimb, drawSitting, drawTemples, tap } from './figure';
import { drawCable, drawCurl, drawGamepad, drawGround, drawGuitar, drawLever, drawTelescope, leverHand } from './props';
import { type Part, beziersTo, REST, RAISED, armAngle, liftFor, shoulder, drawArm, drawArmShade, drawSide, drawBody, drawBolts, headShift, drawHalo, drawHead, headDims, restOf, drawHorns, drawShadow, drawTail, drawWing, bodyPaths, hand, headView, reach, warp, type BodyAt, type HeadView } from './body';
import { drawLaptop, drawPad, drawTool, type ToolName } from './tools';
import { WORK, drawWork, kindForTool, swing, tipAt, type WorkKind, type WorkStage } from './work';

// The drawing is mirrored for right-facing poses. Limit head movement toward
// the camera so even a strong expression keeps the side of the head visible.
const posedYaw = (rest: number, motion: number) => Math.min(rest * .7, rest + motion);

/** Which way the mascot is turned, as you see it on the screen. The supplied drawings face left. */
export type Facing = 'left' | 'center' | 'right';
/** eyes: only the eyes, for small places. face: the head. body: everything. */
export type View = 'eyes' | 'face' | 'body';
export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'sleeping';
export type Mood = 'hello' | 'happy' | 'laugh' | 'cheer' | 'idea' | 'starry' | 'wow' | 'love' | 'curious' | 'silly'
  | 'surprised' | 'worried' | 'sad' | 'dizzy' | 'grumpy' | 'annoyed' | 'alert' | 'calm' | 'sleepy';
/** What the mouth is doing right now. open 0..1, wide = "ee", round = "oo". */
export interface MouthSample { open: number; wide: number; round: number; active: boolean }
export type MouthSource = (now: number) => MouthSample | null;

type V3 = [number, number, number];
/** Hands as points in the drawing, head as [x, y, turn, nod, tilt] added to its resting place. */
interface Pose { L?: Pt | null; R?: Pt | null; head?: [number, number, number, number, number]; lean?: number; sink?: number; /** Seen from the front, the left hand mirrors the right one. */ both?: boolean }
const DOWN = { L: [408, 846] as Pt, R: [858, 842] as Pt }, HIP: Pt = [812, 822], HOLD: Pt = [342, 758];
/** A raised near arm, almost straight from the shoulder. Degrees, 0 is sideways and -90 straight up. */
const UP = (deg: number): Pt => [800 + 150 * Math.cos(deg * Math.PI / 180), 736 + 150 * Math.sin(deg * Math.PI / 180)];
const P_ = <T extends Record<string, Pose>>(x: T): Record<keyof T, Pose> => x;
/** One calm pose for idle, listening and talking. The rest belong to moods. null means: whatever that hand does at rest. */
export const POSES = P_({
  // L is the far arm, the bot's own right one: it always comes from behind the chest. R is the near arm, which does the talking.
  idle: {}, listen: { head: [0, 3, -.03, .02, .035] }, talk: { R: UP(30) }, talkUp: { R: UP(-14), head: [2, -2, .02, -.01, -.02] },
  think: { R: [636, 748], head: [4, -4, .08, -.06, -.04] }, sleep: { L: [430, 852], R: [822, 846], head: [0, 20, .02, .05, .05], sink: 7 },
  hello: { R: UP(-34), head: [-6, 0, .05, 0, -.045] }, cheer: { L: [350, 792], R: UP(-38), head: [0, -8, .05, -.05, -.02], sink: -5, both: true }, idea: { R: UP(-38), head: [-4, -6, 0, -.05, -.04] },
  hug: { L: [476, 836], R: [648, 816], head: [0, 5, .02, .02, .05], both: true }, shy: { L: [480, 868], R: [652, 852], head: [0, 12, .03, .07, .05], sink: 6, both: true },
  hips: { L: [474, 826], R: HIP, head: [0, 2, .03, .02, 0], both: true }, open: { L: [346, 796], R: UP(4), head: [0, -2, .04, 0, -.03], both: true }, gasp: { L: [350, 802], R: UP(-24), head: [0, -8, .04, -.05, 0], sink: -4, both: true }, facts: { R: UP(-16), head: [0, 0, 0, 0, .03] }, stop: { R: UP(-34), head: [0, 0, .06, 0, 0] },
});
export type PoseName = keyof typeof POSES;
/** The same poses for another figure: every hand keeps its place relative to its own shoulder. */
const lower = (p: Pt, d: number): Pt => { const x = p[0] - 800, y = p[1] - 736; if (y > -4 || x < 40 || !d) return p; const a = Math.atan2(y, x) + d * Math.PI / 180, r = Math.hypot(x, y); return [800 + Math.cos(a) * r, 736 + Math.sin(a) * r]; };
const fitted = new Map<Build, { poses: Record<PoseName, Pose>; L: (p: Pt) => Pt; R: (p: Pt) => Pt }>();
function posesFor(b: Build) {
  let f = fitted.get(b); if (f) return f; const was = rig.b; rig.b = b; const l = shoulder('L', 0, 1), r = shoulder('R', 0, 1); rig.b = was; const k = b.arm.bone / 82 * .95;
  const L = (p: Pt): Pt => [l[0] + (p[0] - 500) * k, l[1] + (p[1] - 706) * k], R = (p: Pt): Pt => [r[0] + (p[0] - 774) * k, r[1] + (p[1] - 722) * k], c = b.torso;
  const poses = Object.fromEntries(Object.entries(POSES).map(([n, q]) => [n, { ...q, L: q.L && L(q.L), R: q.R && R(lower(q.R, b.low)) }])) as Record<PoseName, Pose>;
  poses.sleep = { ...poses.sleep, L: undefined, R: undefined }; poses.think = { ...poses.think, R: b.think }; poses.hips = { ...poses.hips, L: b.hip && [1240 - b.hip[0], b.hip[1]], R: b.hip };
  if (c) { const y = mix(c.top, c.hem, .6); poses.hug = { ...poses.hug, L: [610 - b.fold, y], R: [610 + b.fold, y + 8] }; poses.shy = { ...poses.shy, L: [612 - b.fold, y + 40], R: [612 + b.fold, y + 46] }; } else { poses.hug = { ...poses.hug, L: undefined, R: undefined }; poses.shy = { ...poses.shy, L: undefined, R: undefined }; }
  if (b.name === 'host') { poses.hug = { ...poses.hug, L: b.restL, R: b.restR }; poses.shy = { ...poses.shy, L: [566, 800], R: [674, 800] }; }
  fitted.set(b, f = { poses, L, R }); return f;
}
/** Hands: index, middle, ring and thumb curl, spread, wrist. */
const HANDS = { rest: [.32, .42, .52, .32, .3, 0], open: [0, 0, .04, 0, 1, 0], flat: [.02, 0, .03, .12, .22, 0], fist: [.95, 1, 1, .8, 0, 0], grip: [.8, .88, .95, .62, .1, 0], point: [0, .98, 1, .72, .1, 0], two: [0, .02, 1, .8, .9, 0], thumb: [1, 1, 1, 0, 0, 0], /** The fingers are drawn with the thing they hold. */ wrap: [1, 1, 1, .9, -1, 0], pinch: [.55, .22, .12, .45, .7, 0], pluck: [.42, .55, .66, .3, .25, 0] } as const;
type HandName = keyof typeof HANDS;
const MOOD_HANDS: Partial<Record<Mood, HandName>> = { hello: 'open', happy: 'open', cheer: 'open', idea: 'point', starry: 'open', wow: 'open', surprised: 'open', silly: 'two', alert: 'flat', dizzy: 'open', love: 'rest', laugh: 'rest', worried: 'rest', sad: 'rest', grumpy: 'fist', annoyed: 'fist' };
/** Each mood picks a face, a body pose and how long it stays (seconds). Tune freely. */
export const MOODS: Record<Mood, { face: ExpressionName; pose: PoseName; hold: number }> = {
  hello: { face: 'content', pose: 'hello', hold: 2.6 }, happy: { face: 'content', pose: 'talkUp', hold: 2.8 }, laugh: { face: 'laugh', pose: 'hug', hold: 2.4 }, cheer: { face: 'laugh', pose: 'cheer', hold: 2.4 },
  idea: { face: 'idea', pose: 'idea', hold: 2.6 }, starry: { face: 'starry', pose: 'gasp', hold: 2.8 }, wow: { face: 'wow', pose: 'gasp', hold: 2.2 }, love: { face: 'love', pose: 'hug', hold: 2.8 },
  curious: { face: 'curious', pose: 'listen', hold: 2.8 }, silly: { face: 'silly', pose: 'open', hold: 2.4 }, surprised: { face: 'surprised', pose: 'gasp', hold: 1.8 }, worried: { face: 'worried', pose: 'shy', hold: 2.8 },
  sad: { face: 'sad', pose: 'shy', hold: 3 }, dizzy: { face: 'dizzy', pose: 'open', hold: 2.6 }, grumpy: { face: 'grumpy', pose: 'hips', hold: 2.4 }, annoyed: { face: 'annoyed', pose: 'hips', hold: 2.4 },
  alert: { face: 'alert', pose: 'stop', hold: 2.8 }, calm: { face: 'calm', pose: 'idle', hold: 2.8 }, sleepy: { face: 'asleep', pose: 'sleep', hold: 3.4 },
};
/** How each tool is held at work: size, how far up the handle sits, and where its working end is. */
const GRIP: Record<ToolName, V3> = { wrench: [.47, 140, -326], lens: [1.08, 34, -112], pencil: [1.02, 44, -124], brush: [1, 52, -134], pointer: [1.05, 46, -146], baton: [1, 30, -146], clapper: [.95, 0, -80], card: [1.02, 0, -104] };
/** Height of the game pad on the stage. */
const G_Y = 880;
/** Where a hand holds the game pad. */
const padAt = (B: Build, m: number, tn: number): Pt => { const l = B.restL!, r = B.restR!, p = m < 0 ? l : r; return [mix(620 + m * 151 + (m > 0 ? 12 * (1 - tn) : 0), p[0], tn), mix((l[1] + r[1]) / 2, p[1], tn)]; };
const l0 = (v: number, p: string | null) => p === 'pad' ? v : 0;
const smooth = (x: number) => { const u = clamp(x); return u * u * (3 - 2 * u); };

export interface WorkOptions {
  /** Width divided by height of what is being made. The window takes this shape for the result. Default 4 / 3. */
  aspect?: number;
  /** A rough guess of the wait, used until you report real progress. */
  seconds?: number;
  /** Fires as the work moves on. Good for a status line: WORK_LINES[kind][stage]. */
  onStage?: (s: WorkStage) => void;
}
/** Anything a canvas can draw. A playing <video> keeps playing in the window. */
export type Shown = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | ImageBitmap;
interface Job { kind: WorkKind; t: number; act: number; p: number; real: number | null; secs: number; stage: WorkStage; stageT: number; aspect: number; preview: Shown | null; result: Shown | null; hold: number; onStage?: (s: WorkStage) => void; look: number; next: number }
interface Bit { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number; rot: number; kind: number }

export interface AgentOptions {
  view?: View;
  look?: Look;
  /** left, center or right. Without it, the way the character faces in its drawing. */ facing?: Facing;
  /** Soft rings behind the head in hands-free voice mode. */ rings?: boolean;
  /** Seconds of quiet before dozing off. 0 turns it off. */ sleepAfter?: number;
  /** false draws one still frame. Use it for older messages in a chat list. */ live?: boolean;
  /** Eyes view: when to show the mouth. Default 'talking'. */ mouth?: 'talking' | 'always' | 'never';
  /** Dark page behind the canvas: eyes turn light, and the body gets a thin light edge so the black outline stays visible. */ onDark?: boolean;
  /** Follows the system setting unless set. Keeps mouth, blinks and faces; drops floating, hops and confetti. */ reducedMotion?: boolean;
}

// One shared clock for every mascot on the page.
const running = new Set<Agent>();
let raf = 0, last = 0;
/** Sharpest drawing allowed, in dots per pixel. It steps down when the device cannot keep up, so movement stays smooth. */
let sharp = 3, slow = 0, warm = 0;
function watch(ms: number) { if (ms > 250) return; warm++; slow += (ms - slow) * .04; if (warm > 90 && slow > 27 && sharp > 1) { sharp = Math.max(1, Math.min(sharp, devicePixelRatio || 1) - .5); warm = 0; slow = 16; running.forEach(a => a.refit()); } }
function tick(ms: number) { const dt = Math.min(.05, (ms - last) / 1000 || .016); watch(ms - last); last = ms; running.forEach(o => o.frame(dt)); raf = running.size ? requestAnimationFrame(tick) : 0; }
const start = (o: Agent) => { running.add(o); if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };

// slots of the pose spring
const HX = 0, HY = 1, YAW = 2, NOD = 3, ROLL = 4, LEAN = 5, SINK = 6, STAND = 7, SLOTS = 8;

export class Agent {
  readonly canvas: HTMLCanvasElement;
  view: View; rings: boolean; sleepAfter: number; reduced: boolean; mouthMode: 'talking' | 'always' | 'never'; onDark: boolean;
  phase: Phase = 'idle'; look: Look = {};

  private g: Ctx; private l: FullLook = resolve(); private f = new Face(); private t = Math.random() * 20; private phaseT = 0; private quiet = 0; private wt = Math.random() * 9;
  private pose = new Springs([0, 0, 0, 0, 0, 0, 0, 1]); private arms = new Springs([0, 0, 0, 0]); private aim = [0, 0, 0, 0]; private quick = [0, 0]; /** left hand reaching round, left and right arm in front of the body */ private front = [0, 0, 0];
  private face3 = new Springs([1]); private mir = 1; private want = 1; private follow = new Springs([0, 0]); private kitX = 0; private gripNow = [0, 0]; private thumbs: [number, number] = [0, 0]; private taps = [0, 0]; private curl = 1; private prop = { show: 0, held: 0, beat: 0, push: 0 }; private own = { roll: 0, nod: 0, x: 0, yaw: 0, open: 0 }; private thing: PropName | null = null; private weight = new Springs([0]); private weightAt = 1; private free = 0; private digits = [new Springs(HANDS.rest), new Springs(HANDS.rest)]; private chord = new Springs([0]); private pads: [Pt, Pt] = [[0, 0], [0, 0]]; private taps2: [number, number] = [0, 0]; private wave = 0; private kit: { name: 'card' | 'clapper' | null; show: number } = { name: null, show: 0 }; private tailSide = 1; private tucked = false; private pad2?: HTMLCanvasElement; private hop = new Springs([0]);
  private mood: { name: Mood; left: number; age: number } | null = null; private gesture: { pose: PoseName; left: number; age: number } | null = null;
  private source: MouthSource | null = null; private mouth: MouthSample = { open: 0, wide: 0, round: 0, active: false }; private mouthShow = 0;
  private inLevel = 0; private inTarget = 0; private energy = 0; private bars = [0, 0, 0, 0]; private glow = 0;
  private blink = 0; private blinkAt = 2.4; private blinkT = 9; private wink = 0; private gaze = { x: 0, y: 0, tx: 0, ty: 0, next: 1.5, held: null as null | Pt };
  private job: Job | null = null; private ghost: Job | null = null; private win = new Springs([370, 900, 330, 262]); private winShow = new Springs([0]); private hands = 0; private tool: { name: ToolName | null; show: number; rot: number } = { name: null, show: 0, rot: -.2 };
  private ask: { mark: 'ask' | 'yes' | 'no'; t: number; left: number } | null = null; private bits: Bit[] = []; private flap = [0, 0, 0]; private halo = [0, 0]; private frameBox: number[] = []; private beat = 0; private zz = 0; private talkT = 0; private talkUp = false; private headNow = { x: 0, y: 0, ...REST };
  private seen = true; private live: boolean; private ro: ResizeObserver; private io?: IntersectionObserver; private dead = false; private pad?: HTMLCanvasElement;
  private mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null; private onMq = () => { this.reduced = !!this.mq?.matches; };

  constructor(canvas: HTMLCanvasElement, o: AgentOptions = {}) {
    this.canvas = canvas; this.g = canvas.getContext('2d')!; this.view = o.view ?? 'body'; this.rings = o.rings ?? false; this.sleepAfter = o.sleepAfter ?? 90; this.mouthMode = o.mouth ?? 'talking'; this.onDark = o.onDark ?? false; this.live = o.live ?? true;
    this.reduced = o.reducedMotion ?? !!this.mq?.matches; if (o.reducedMotion === undefined) this.mq?.addEventListener('change', this.onMq);
    this.setFacing(o.facing ?? resolve(o.look).build?.facing ?? 'left', true); this.setLook(o.look ?? {}); this.settle();
    this.ro = new ResizeObserver(() => { this.fit(); this.draw(); }); this.ro.observe(canvas);
    if (typeof IntersectionObserver === 'function') { this.io = new IntersectionObserver(e => { this.seen = e[e.length - 1].isIntersecting; this.wake(); }); this.io.observe(canvas); }
    this.fit(); this.draw(); this.wake();
  }

  // ---- The conversation -------------------------------------------------------------------------------------------------------
  /** The state of the conversation. The mascot keeps performing it until you change it. */
  setPhase(p: Phase) {
    if (p !== 'idle') this.quiet = 0; if (p === this.phase) return; const was = this.phase; this.phase = p; this.phaseT = 0; this.gaze.next = 0;
    if (was === 'sleeping' || p === 'speaking') this.blinkNow(); if (was === 'sleeping') this.bounce(.8);
    if (p === 'thinking' && this.mood && this.mood.age > .7) { this.mood = null; this.gesture = null; } if (!this.live) this.settle();
  }
  /** Show a feeling on top of the current phase. It fades back by itself. hold: seconds. pose: null keeps the body as it is. */
  express(name: Mood, o: { hold?: number; pose?: PoseName | null } = {}) {
    const m = MOODS[name]; if (!m) return; this.quiet = 0; const again = this.mood?.name === name, hold = o.hold ?? m.hold; this.mood = { name, left: hold, age: again ? this.mood!.age : 0 };
    const pose = o.pose === undefined ? m.pose : o.pose; if (pose) this.gesture = { pose, left: hold * .94, age: 0 };
    if (!again && (name === 'cheer' || name === 'starry' || name === 'surprised' || name === 'wow')) this.bounce(name === 'cheer' ? 1.5 : 1); if (name === 'cheer' && !again) this.sparkle(16); if (!this.live) this.settle();
  }
  clearMood() { this.mood = null; this.gesture = null; }
  /** Body movement only, the face stays as it is. */
  gestureTo(pose: PoseName, seconds = 2) { this.gesture = { pose, left: seconds, age: 0 }; }
  /** Drives the mouth: see AudioMouth, PcmMouth and TextMouth. Pass null to let go. */
  setMouthSource(s: MouthSource | null) { this.source = s; }
  /** Microphone level 0..1 while the person talks. Eyes, the lights on the head and the rings respond. */
  setInputLevel(v: number) { this.inTarget = clamp(v); }
  /** Look at a point, -1..1 on each axis. null hands the eyes back. */
  lookAt(x: number | null, y = 0) { this.gaze.held = x === null ? null : [clamp(x, -1, 1), clamp(y, -1, 1)]; }
  /** Look at a point on the page, such as the text box. */
  lookAtPoint(clientX: number, clientY: number) { const r = this.canvas.getBoundingClientRect(), d = Math.max(220, r.width * 1.1); this.lookAt((clientX - r.left - r.width / 2) / d, (clientY - r.top - r.height * (this.view === 'body' ? .36 : .5)) / d); }
  winkNow() { this.wink = .45; } blinkNow() { this.blinkT = 0; }
  nod() { if (this.reduced) return; this.pose.v[HY] += 130; this.pose.v[NOD] += .9; }
  setView(v: View) { if (v === this.view) return; this.view = v; this.frameBox = []; this.fit(); this.draw(); }
  /** Turn to the left, to the front or to the right. `now` skips the movement. */
  setFacing(f: Facing, now = false) { this.want = f === 'center' ? 0 : f === 'right' ? -1 : 1; if (now) { if ((this.want < 0) !== (this.mir < 0) && this.want) this.flip(); this.face3.x[0] = Math.abs(this.want); this.face3.v[0] = 0; this.tailSide = 1; this.frameBox = []; } else { this.quiet = 0; this.blinkNow(); } if (!this.live && this.ro) this.settle(); }
  get facing(): Facing { return this.want === 0 ? 'center' : this.want < 0 ? 'right' : 'left'; }
  setLive(v: boolean) { if (this.live === v) return; this.live = v; if (!v) this.settle(); this.wake(); }
  destroy() { this.dead = true; running.delete(this); this.ro.disconnect(); this.io?.disconnect(); this.mq?.removeEventListener('change', this.onMq); }

  // ---- Looks -------------------------------------------------------------------------------------------------------------------
  /** Apply a look, or change part of one. null takes a part off. A new preset starts again from that drawing. */
  setLook(change: Look) {
    this.look = change.preset && change.preset !== this.look.preset ? { ...change } : { ...this.look, ...change, colors: { ...this.look.colors, ...change.colors } };
    this.l = resolve(this.look); if (this.l.build !== rig.b) this.frameBox = []; rig.b = this.l.build; this.f.base = FACES[this.l.face] ?? FACES.sweet; this.f.to(this.f.name); if (this.ro && !running.has(this)) this.settle();
  }
  /** Change the look and show it off. */
  tryOn(change: Look) { this.setLook(change); this.clearMood(); this.blinkNow(); this.express('happy', { hold: 1.8, pose: 'open' }); this.sparkle(10); }
  resetLook() { this.look = {}; this.setLook({}); }
  /** How quickly this agent moves and shows text, 1 is normal. */
  get tempo() { return this.l.tempo; }

  // ---- Work --------------------------------------------------------------------------------------------------------------------
  /** Start a job. It runs beside the conversation: the mascot can still listen and talk while working. */
  make(kind: WorkKind, o: WorkOptions = {}) {
    this.quiet = 0; this.clearMood(); this.ask = null; if (!this.job) { this.win.to.set([370, 900, 330, 262]); this.win.snap(); }
    this.job = { kind, t: 0, act: 0, p: 0, real: null, secs: o.seconds ?? WORK[kind].seconds, stage: 'start', stageT: 0, aspect: clamp(o.aspect ?? 4 / 3, .55, 2.2), preview: null, result: null, hold: 0, onStage: o.onStage, look: 0, next: 3.5 + Math.random() * 3 }; this.ghost = this.job; o.onStage?.('start'); if (!this.live) this.settle();
  }
  /** The same as make(), from the name of a tool your model calls, such as web_search or run_tests. */
  useTool(name: string, o: WorkOptions = {}) { this.make(kindForTool(name), o); }
  /** Real progress 0..1, if you have it. */
  setProgress(p: number) { if (this.job) this.job.real = clamp(p); }
  /** Show an early or partial result while the work goes on. */
  setPreview(s: Shown | null) { if (this.job) this.job.preview = s; }
  /** Finished. The window shows the result, then goes away after `hold` seconds. */
  made(result: Shown | null = null, o: { hold?: number } = {}) {
    const m = this.job; if (!m || m.stage === 'done') return; if (result) { m.result = result; const w = 'videoWidth' in result ? result.videoWidth : 'naturalWidth' in result ? result.naturalWidth : result.width, h = 'videoHeight' in result ? result.videoHeight : 'naturalHeight' in result ? result.naturalHeight : result.height; if (w && h) m.aspect = clamp(w / h, .55, 2.2); }
    m.hold = o.hold ?? (result ? 5 : 2.6); m.p = 1; this.stage(m, 'done'); this.clearMood(); this.bounce(1.2); this.sparkle(18); this.quiet = 0;
  }
  /** It did not work. */
  makeFailed() { const m = this.job; if (m && m.stage !== 'failed') { this.stage(m, 'failed'); m.hold = 2.4; this.express('worried', { hold: 2.6 }); } }
  /** Put everything away at once, for example when the person cancels. */
  makeEnd() { this.job = null; }
  get making(): WorkKind | null { return this.job?.kind ?? null; }
  /** The short way: works while your promise runs, shows the result, is sorry on failure. Returns your promise's value. */
  async makeWhile<T>(kind: WorkKind, job: Promise<T>, o: WorkOptions & { show?: (v: T) => Shown | null | Promise<Shown | null>; hold?: number } = {}): Promise<T> {
    this.make(kind, o); const mine = this.job;
    try { const v = await job; let s: Shown | null = null; try { s = (await o.show?.(v)) ?? null; } catch { /* finish without a picture */ } if (this.job === mine) this.made(s, { hold: o.hold }); return v; }
    catch (e) { if (this.job === mine) this.makeFailed(); throw e; }
  }
  /** Hold up a question card until approved(), declined() or askEnd(). A running job waits behind it. Put your own buttons next to the canvas. */
  askApproval() { this.quiet = 0; this.clearMood(); this.ask = { mark: 'ask', t: 0, left: 1e9 }; this.blinkNow(); if (!this.live) this.settle(); }
  approved() { if (this.ask) { this.ask.mark = 'yes'; this.ask.left = 1.5; this.nod(); this.sparkle(8); } }
  declined() { if (this.ask) { this.ask.mark = 'no'; this.ask.left = 1.7; this.nod(); this.job = null; } }
  askEnd() { this.ask = null; }
  get waiting() { return this.ask?.mark === 'ask'; }
  /** askApproval() around a promise that settles to yes or no. */
  async askWhile(answer: Promise<boolean>) { this.askApproval(); try { const y = await answer; y ? this.approved() : this.declined(); return y; } catch (e) { this.askEnd(); throw e; } }

  /** Takes on a new size or sharpness. */
  refit() { this.fit(); }
  /** Advance by dt seconds and draw. Called by the shared clock; call it yourself to export frames. */
  private elapsed = 0;
  frame(dt: number) {
    this.elapsed += dt;
    // A tray of idle faces shares the clock and needs fewer redraws than speech.
    if (this.view === 'face' && this.canvas.width <= 240 && this.phase === 'idle' &&
        !this.mood && !this.job && !this.ask && this.elapsed < .05) return;
    this.update(this.elapsed); this.elapsed = 0; this.draw();
  }

  // ---- Behaviour -----------------------------------------------------------------------------------------------------------------
  private wake() { if (this.live && this.seen && !this.dead) start(this); else running.delete(this); }
  private stage(m: Job, s: WorkStage) { if (m.stage === s) return; m.stage = s; m.stageT = 0; m.onStage?.(s); }
  private bounce(k: number) { if (!this.reduced) this.hop.v[0] -= 190 * k; }
  /** Jump to where everything is heading, for still pictures. */
  private settle() { this.update(.001); this.f.v.snap(); this.pose.snap(); this.aim = [...this.arms.to]; this.arms.snap(); this.front = this.front.map(Math.round); this.mouthShow = this.view !== 'eyes' || this.mouthMode === 'always' || (this.mouthMode === 'talking' && this.phase === 'speaking') ? 1 : 0; this.rise = [9, 9]; this.win.snap(); this.winShow.snap(); this.tool.show = this.tool.name ? 1 : 0; this.hands = this.job && WORK[this.job.kind].hands ? 1 : 0; this.frameBox = []; this.blink = 0; this.blinkT = 9; this.hop.x[0] = this.hop.v[0] = 0; for (let i = 0; i < 40; i++) this.update(.03); this.draw(); }
  private sparkle(n: number) {
    if (this.reduced || !this.live) return; const e = this.view === 'eyes', c: Pt = e ? [0, 0] : this.view === 'face' ? [640, 440] : this.job ? [this.win.to[0], this.win.to[1]] : [650, 560], R = e ? [150, 60] : this.view === 'face' ? [290, 200] : this.job ? [170, 130] : [300, 300];
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + Math.random() * .4, k = e ? .5 : 1; this.bits.push({ x: c[0] + Math.cos(a) * R[0], y: c[1] + Math.sin(a) * R[1], vx: Math.cos(a) * (130 + Math.random() * 130) * k, vy: (Math.sin(a) * 120 - 80) * k, age: -Math.random() * .1, life: .7 + Math.random() * .5, r: (10 + Math.random() * 9) * (e ? .55 : 1), rot: Math.random() * 2, kind: i % 3 }); }
  }

  /** Puts one thing away before the next one comes out. */
  private swap(dt: number) { const want = this.l.build ? this.l.prop : null; if (this.thing !== want) { this.prop.show = Math.max(0, this.prop.show - dt * 6); if (this.prop.show === 0) this.thing = want; } }
  private update(dt: number) {
    const l = this.l, B = rig.b = l.build, fit = B ? posesFor(B) : null, PS = fit?.poses ?? POSES, up = (d: number) => fit ? fit.R(UP(d + (d < 0 ? B!.low ?? 0 : 0))) : UP(d), _ = this.swap(dt), th = this.thing, guitar = th === 'guitar' && !l.tool, calm = this.reduced ? 0 : 1, T = l.tempo; this.t += dt; this.phaseT += dt; const t = this.t;
    if (this.mood) { this.mood.age += dt; if ((this.mood.left -= dt) <= 0) this.mood = null; } if (this.gesture) { this.gesture.age += dt; if ((this.gesture.left -= dt) <= 0) this.gesture = null; }
    // voice
    const s = this.source?.(performance.now()) ?? null, m = this.mouth; m.active = !!s?.active; const o = s?.active ? clamp(s.open) : 0;
    m.open = approach(m.open, o, o > m.open ? 34 : 20, dt); m.wide = approach(m.wide, s?.wide ?? 0, 16, dt); m.round = approach(m.round, s?.round ?? 0, 16, dt); this.inLevel = approach(this.inLevel, this.inTarget, this.inTarget > this.inLevel ? 22 : 7, dt);
    this.energy = approach(this.energy, Math.max(m.open, this.phase === 'listening' ? this.inLevel : 0), 9, dt);
    const busy = !!this.job || !!this.ask || this.phase !== 'idle' || !!this.mood || m.active; this.quiet = busy ? 0 : this.quiet + dt;
    const asleep = this.phase === 'sleeping' || (this.sleepAfter > 0 && this.quiet > this.sleepAfter), p: Phase = asleep ? 'sleeping' : this.phase, chat = p === 'listening' || p === 'speaking';

    const wx = B ? B.win[0] - (B.torso ? 0 : 58 * (1 - this.turn())) : 0, wy = B?.win[1] ?? 0; // where the work window stands for this figure
    // ---- which face, which pose
    let face: ExpressionName = 'neutral', pose: Pose = PS.idle, gz: Pt | null = null;
    if (p === 'listening') pose = PS.listen;
    if (p === 'thinking') { pose = PS.think; face = 'thinking'; gz = [.35 + wobble(t * .5) * .25, -.75]; if (this.phaseT > 9 && this.phaseT % 9 < 2.4) { face = 'curious'; gz = [-.6, -.5]; } }
    if (p === 'sleeping') { pose = PS.sleep; face = 'asleep'; }
    if (p === 'speaking') { if (t > this.talkT) { this.talkUp = !this.talkUp; this.talkT = t + (this.talkUp ? 1.5 + Math.random() : 3 + Math.random() * 3) / T; } pose = this.talkUp ? PS.talk : PS.idle; }
    let L: Pt | null = pose.L ?? null, R: Pt | null = pose.R ?? null, workTool: ToolName | null = null, kitWant: 'card' | 'clapper' | null = null, two = false, tip: Pt | null = null; this.beat = 0;

    const j = this.job, body = this.view === 'body', tn = this.turn(); let show = 0;
    if (j) {
      if (p !== 'speaking') L = R = null;
      j.t += dt; j.stageT += dt; const W = WORK[j.kind], on = j.stage !== 'done' && j.stage !== 'failed'; show = 1;
      if (on) {
        const hold = this.ask ? 0 : chat && (this.inLevel > .15 || m.active) ? .45 : 1; if (j.t > .55) j.act += dt * hold * (this.reduced ? .6 : 1) * Math.min(1.25, .5 + T * .5);
        j.p = approach(j.p, j.real === null ? .94 * (1 - Math.exp(-2.1 * j.t / j.secs)) : Math.max(j.real, j.p), 3, dt); if (j.stage === 'start' && j.t > 1.4) this.stage(j, 'work'); if (j.stage === 'work' && j.p > .82) this.stage(j, 'nearly');
        // a glance at the person now and then keeps a long wait alive
        if (j.look > 0) j.look -= dt; else if ((j.next -= dt) < 0) { j.look = 1.7; j.next = 5.5 + Math.random() * 4; this.blinkNow(); }
        const icon = !chat && j.look <= 0 && !this.ask && (body ? j.t < 1.7 : true); face = icon ? W.face : chat ? 'neutral' : j.look > 0 ? 'neutral' : 'focused';
        const c = this.win.x, u = this.tipIn(j); tip = [c[0] + (u[0] - .5) * (c[2] - 26), c[1] + (u[1] - .5) * (c[3] - 26)]; if (!chat && j.look <= 0) gz = body ? [clamp((tip[0] - 560) / 340, -1, -.35), clamp((tip[1] - 700) / 260, .35, 1)] : [Math.sin(j.act * 1.3) * .22, Math.sin(j.act * .9) * .12];
        if (W.hands) { two = true; const k = j.act * (W.hands === 'type' ? 9.5 : 4.2) * calm, a = Math.max(0, Math.sin(k)), b = Math.max(0, Math.sin(k + 2.6)); L = [mix(558, 480, tn), 862 - a * 15]; R = [mix(682, 630, tn), 858 - b * 15]; tip = null; pose = { head: [-6, 5, -.03, .05, -.01], lean: -8 }; this.win.to.set([240, 918, 286, 232]); if (B?.prop === 'pad' && W.hands === 'pad') { L = padAt(B, -1, tn); R = padAt(B, 1, tn); this.thumbs = [a, b]; } else if (B && W.hands === 'pad') { L = [mix(548, 476, tn), 902 - a * 10]; R = [mix(692, 630, tn), 900 - b * 10]; } }
        else { this.win.to.set([298, 930, 312, 250]); pose = { head: [0, 5, -.05, .05, -.01], lean: -12 }; workTool = W.tool; if (j.kind === 'video') { kitWant = 'clapper'; workTool = null; L = [352, 806]; R = up(-2); tip = null; const q = (j.act + .5) % 2.2; this.beat = q < .32 ? q / .32 : q < .42 ? 1 - (q - .32) / .1 : 0; } else if (!W.tool) { L = [388, 788]; tip = null; } }
        if (guitar && j.kind === 'music') { workTool = null; tip = null; L = R = null; } if (j.kind === 'music') pose.head = [Math.sin(j.act * 3.4) * 7, 3, -.05, .03, Math.sin(j.act * 3.4) * .03];
      } else {
        const a = j.aspect, w = j.result ? Math.min(390, 300 * a) : 312, h = j.result ? w / a : 250; this.win.to.set([454 - w / 2, 1055 - h / 2, w, h]);
        if (j.stage === 'done') { face = j.stageT < 1 ? 'ticks' : 'content'; L = [366, 804]; R = j.stageT < 1.5 ? up(-36) : null; pose = { head: [0, -3, .03, -.03, .03], lean: -10 }; gz = j.stageT > 2.2 && j.result ? [-.7, .7] : [0, 0]; } else L = [360, 806]; if (j.stageT > j.hold) this.job = null;
      }
    }
    if (B && j && show) { this.win.to[0] += wx; this.win.to[1] += wy; if (L && !two) L = [L[0] + wx, L[1] + wy]; if (two && !B.torso && WORK[j.kind].hands === 'type') { L = [L![0] + 26, L![1] + 36]; R = [R![0], R![1] + 38]; } if (two && B.torso) { const dy = Math.min(0, B.torso.hem - 906) * .8; L = [L![0], L![1] + dy]; R = [R![0], R![1] + dy]; } }
    if (this.mood && !(j && (j.stage === 'start' || j.stage === 'done'))) { face = MOODS[this.mood.name].face; gz = this.mood.name === 'sad' || this.mood.name === 'worried' ? [-.1, .45] : this.mood.name === 'idea' ? [.2, -.6] : [0, 0]; }
    if (this.gesture && !two && !tip) { const q = PS[this.gesture.pose]; if (!j) { pose = q; L = q.L ?? null; R = q.R ?? null; if (this.gesture.pose === 'hello') R = up(-31 + Math.sin(Math.max(0, this.gesture.age - .3) * 7.4) * 11 * calm * clamp((this.gesture.age - .3) / .4)); } }
    if (this.ask) { const a = this.ask; a.t += dt; show = j && j.stage !== 'done' && a.mark === 'yes' ? 1 : 0; if ((a.left -= dt) < 0) this.ask = null; const lift = a.mark === 'ask' && a.t % 4 < .5 ? Math.sin(a.t % 4 / .5 * Math.PI) * 14 * calm : 0; L = null; R = B?.card ? [B.card[0], B.card[1] - lift] : [942, 736 - lift]; tip = null; two = false; workTool = null; kitWant = 'card'; pose = { head: [-4, 0, .05, 0, -.03] }; face = a.mark === 'ask' ? (a.t % 6 > 4.6 ? 'curious' : 'asking') : a.mark === 'yes' ? 'ticks' : 'calm'; gz = a.mark === 'ask' ? (a.t % 6 > 5 ? [-.8, .5] : [0, .05]) : [0, 0]; }

    // ---- weight: slowly from one leg to the other, feet planted. At work the body goes along with the hand, and the free hand has a life of its own
    const wt0 = this.weight; if ((this.weightAt -= dt) < 0) { wt0.to[0] = wt0.to[0] > 0 ? -(.55 + Math.random() * .45) : .55 + Math.random() * .45; this.weightAt = (j ? 2.4 : 3.2) + Math.random() * 2.4; } if (asleep || this.reduced) wt0.to[0] = 0; wt0.step(dt, 7, 5); const lead: Pt = tip ? [clamp((tip[0] - this.win.x[0]) / 150, -1, 1), clamp((tip[1] - this.win.x[1]) / 120, -1, 1)] : [0, 0];
    if (j && !two && !R && !this.ask && j.stage !== 'done' && j.stage !== 'failed') { this.free += dt; const c = this.free % 9; if (j.look > 0 && j.look < 1.5) R = up(38); else if (c > 3.4 && c < 7) R = B ? B.hip ?? null : HIP; } else this.free = 0;

    // ---- hands: the held tool stays in the left hand until the hand is needed
    const want: ToolName | null = two ? null : workTool ?? (j && j.stage !== 'failed' && !tip ? null : l.tool); const tl = this.tool;
    const kt = this.kit; if (kitWant !== kt.name) { kt.show = Math.max(0, kt.show - dt * 7); if (kt.show === 0) kt.name = kitWant; } else kt.show = kt.name ? Math.min(1, kt.show + dt * 6) : 0;
    if (want !== tl.name) { tl.show = Math.max(0, tl.show - dt * 7); if (tl.show === 0) tl.name = want; } else tl.show = tl.name ? Math.min(1, tl.show + dt * 6) : 0;
    const holding = tl.name && tl.name === l.tool && !workTool; const HOLDS = fit ? fit.L(HOLD) : HOLD; if (holding && !L) L = [HOLDS[0], HOLDS[1] + Math.sin(t * 1.5) * 2 * calm];
    const pi = p === 'idle' || chat || p === 'sleeping', easy = l.tool && !R && pi && !this.gesture && l.stance === 'stand'; if (easy) R = B?.hip ?? (fit ? fit.R(HIP) : HIP);
    if (holding && L && this.gesture && !j) L = [...HOLDS]; // the hand with the tool keeps holding it
    if (tip && workTool) { const [k, up, ty] = GRIP[workTool], len = Math.hypot(workTool === 'wrench' ? 38 : 0, ty - up) * k; let h: Pt; if (j!.kind === 'fix') { const a = -1.72 + swing(j!.act) * .34; h = [tip[0] + Math.cos(a) * len, tip[1] + Math.sin(a) * len]; } else { const a: Pt = [326 + wx, 742 + wy], d = Math.hypot(a[0] - tip[0], a[1] - tip[1]) || 1; h = [tip[0] + (a[0] - tip[0]) / d * len, tip[1] + (a[1] - tip[1]) / d * len]; } L = [clamp(h[0], 288 + wx, 400 + wx), Math.max(h[1], 764 + wy)]; }
    const br = Math.sin(this.wt), dn = l.stance === 'hover' ? 3 : 2; this.wt += dt * (p === 'sleeping' ? 1.1 : 1.9) * (.7 + T * .3);
    if (p === 'speaking' && !this.gesture && !j && R) R = [R[0], R[1] - this.energy * 16];
    // ---- what makes each character move like itself
    const pr = this.prop, me = this.own, has = !!B?.prop && !!th && th === l.prop && !l.tool, atWork = !!j && !(guitar && j.kind === 'music') && !(th === 'pad' && j.kind === 'game' && !this.ask), turning = this.want * this.mir < 0 && th !== 'pad'; pr.show = clamp(pr.show + (has && !atWork && !turning ? 1 : -1) * dt * 4.5);
    const mine = has && !atWork && pr.show > .25, plays = guitar && mine, music = j?.kind === 'music', still = asleep || !!this.mood || !!this.ask; let RL: Pt | undefined, RR: Pt | undefined, beat = 0; tap.L = tap.R = 0;
    if (B) {
      const free = !j && !asleep; if (free || mine) { RL = B.restL; RR = B.restR; } if (asleep && !mine) RL = RR = undefined; me.roll = me.nod = me.x = me.yaw = 0; me.open = approach(me.open, free ? 1 : 0, 8, dt); this.curl = approach(this.curl, still || j ? 0 : 1, 7, dt);
      if (B.name === 'operator' && th === 'telescope') { // has a look, turns back to you, and shows you what is up there
        const c = t % 12, look = asleep || still || j || !body ? 0 : smooth((c - 5.6) / 1) - smooth((c - 8.6) / 1), show = asleep || still || j ? 0 : smooth((c - 9.2) / .8) - smooth((c - 11.2) / .8); pr.push = approach(pr.push, Math.sin(t * .4) * .03 * calm + look * -.05, 6, dt);
        // one hand stays on the telescope, the other is on the hip until there is something to show
        if (mine && !asleep) { RL = [B.scopeL![0] - look * 6, B.scopeL![1] - look * 6 + Math.sin(t * 1.2) * 1.5 * calm]; RR = [mix(B.hip![0] - look * 40, B.scopeR![0], show), mix(B.hip![1], B.scopeR![1], show)]; } else RL = RR = undefined; me.x = look * -26; me.yaw = look * -.16 + show * .1; me.roll = look * -.05 + show * .03 + Math.sin(t * .9) * .01 * calm; me.nod = look * -.03; if (look > .3 && p === 'idle') gz = [-.9, -.35]; else if (p === 'idle' && !still && !j && c < 5.6) gz = [.25, .05];
      } else if (B.name === 'operator') { // eases the lever over, checks with you, and brings it back
        const c = t % 9, a = asleep ? 0 : (smooth(c / 1.1) - smooth((c - 4.4) / 1.3)) * .2 - .04, you = asleep || still || j ? 0 : smooth((c - 1.8) / .7) - smooth((c - 4) / .7); pr.push = approach(pr.push, a * calm, 9, dt); if (mine) RL = leverHand(pr.push); else RL = undefined; if (free && !still) { me.roll = -pr.push * .14 + you * .035; me.x = -pr.push * 36; me.yaw = you * .1; me.nod = Math.sin(Math.max(0, c - 2.3) * 7) * .022 * you * calm; if (you > .3 && p === 'idle') gz = [.3, .02]; }
      } else if (B.name === 'musician') { // plays, sways and taps a foot
        const pace = music ? 6.8 : 3.4, lively = asleep ? .15 : music ? 1 : p === 'listening' ? .4 : p === 'thinking' ? 0 : .72, ph = music ? j!.act * 6.8 : t * pace; if (plays) { const bar = Math.floor(ph / (Math.PI * 4)) % 4; this.chord.to[0] = asleep ? 0 : [0, -34, 12, -50][bar] * calm; this.chord.step(dt, 60, 15); RL = [B.restL![0] - this.chord.x[0] * .953, B.restL![1] - this.chord.x[0] * .363]; beat = Math.sin(ph) * lively * calm; RR = [B.restR![0] + beat * 9, B.restR![1] + beat * 21]; pr.beat = approach(pr.beat, Math.abs(Math.cos(ph)) * lively * calm, 12, dt); me.roll = Math.sin(ph / 2) * .035 * lively * calm; me.x = Math.sin(ph / 2) * 7 * lively * calm; this.taps[0] = Math.max(0, Math.sin(ph)) * .22 * lively * calm; if (L && (this.gesture || p === 'thinking')) L = null; } else { RR = RL = undefined; this.taps[0] = 0; }
      } else if (B.name === 'gamer') { // thumbs busy, a toe that keeps time
        const go = mine && !asleep; if (!two) this.thumbs = [Math.max(0, Math.sin(t * 2.1)) ** 6, Math.max(0, Math.sin(t * 2.9 + 2.4)) ** 6].map(v => v * calm * (go ? 1 : 0)) as [number, number]; this.taps[0] = go ? Math.max(0, Math.sin(t * 2.6)) ** 2 * .1 * calm : 0; if (go && !still) { me.roll = Math.sin(t * 1.3) * .012 * calm; me.nod = Math.max(0, Math.sin(t * 2.6)) * .016 * calm; } if (mine && L && (this.gesture || p === 'thinking' || asleep)) L = null; if (mine) { RL = padAt(B, -1, tn); RR = padAt(B, 1, tn); const c = t % 15, lift = go && !still && !j && c > 11.5 && c < 13.3; this.wave = lift ? 1 : 0; if (lift && p === 'idle') RR = [mix(882, 926, tn), 806 + Math.sin(c * 9) * 5 * calm]; } else { RL = RR = undefined; this.wave = 0; }
        const busy = go ? calm : 0; this.pads = [[Math.sin(t * 2.7) * busy, Math.cos(t * 2.1) * busy], [Math.sin(t * 3.1 + 1) * busy, Math.sin(t * 2.3) * busy]]; this.taps2 = [Math.max(0, Math.sin(t * 1.9 + 1)) ** 8 * busy, Math.max(0, Math.sin(t * 2.3 + 3)) ** 8 * busy];
      } else if (B.name === 'host') { // stands with open arms, floating a little, first one and then the other
        if (free && !still) { const u = Math.sin(t * .95) * calm, w = Math.sin(t * .95 + 1.9) * calm; RL = [B.restL![0] + u * 5, B.restL![1] - u * 15]; RR = [B.restR![0] - w * 5, B.restR![1] - w * 17]; me.roll = Math.sin(t * .95 + .9) * .022 * calm; me.x = Math.sin(t * .95 + .9) * 9 * calm; this.taps[0] = Math.max(0, Math.sin(t * .95)) ** 3 * .14 * calm; } else this.taps[0] = approach(this.taps[0], 0, 9, dt); if (p === 'speaking' && R && !this.gesture) R = [B.restR![0] - 10, B.restR![1] - 46];
      } else if (B.name === 'suit' && free && !still && p === 'idle' && th === null && !l.tool) { // now and then he straightens his tie
        const c = t % 13; if (c > 9.4 && c < 11.6) { const u = c - 9.4; RR = [650 + Math.sin(u * 9) * 5 * (u > .7 && u < 1.6 ? 1 : 0), 808]; me.nod = .03; } }
      if (B.name === 'operator' && L && this.gesture && !pose.both && mine) L = null;
      if (B.name === 'operator' && !free && !mine) RR = B.restR; if (!RL && !free) RL = undefined;
    }
    const DL = B ? B.down[0] : DOWN.L, DR = B ? B.down[1] : DOWN.R; if (B && !L && RL) L = RL; if (B && !R && RR) R = RR;
    const b = this.bodyAt(), S = this.shoulders(b), rest = br * dn - b.lean * .1, HR: Pt = R ? [R[0] - 12 * (1 - tn), R[1]] : [(B ? mix(B.torso ? (DR[0] + 1240 - DL[0]) / 2 : 934, DR[0], tn) : mix(850, DR[0], tn)) + (b.lean + b.hip) * .55, (B ? mix((DR[1] + DL[1]) / 2, DR[1], tn) : mix(846, DR[1], tn)) + rest], mirL: Pt = [1240 - HR[0], HR[1]], HL: Pt = !L ? [mix(B ? B.torso ? (DL[0] + 1240 - DR[0]) / 2 : 306 : 390, DL[0], tn) + (b.lean + b.hip) * .55, mix(B ? (DR[1] + DL[1]) / 2 : 846, DL[1], tn) + rest] : pose.both && !holding && L !== RL ? [mix(mirL[0], L[0], tn), mix(mirL[1], L[1], tn)] : L, off = (q: Pt, own: boolean): Pt => own ? q : [q[0] + b.x, q[1] + b.y]; this.tucked = pose === PS.hips; if (B) { const h = hand(S.L, this.arms.x[0], this.arms.x[1]), q = RL ?? [0, 0]; pr.held = approach(pr.held, mine && L === RL && Math.hypot(h[0] - q[0] - b.x, h[1] - q[1] - b.y) < 34 ? 1 : 0, 14, dt); }
    const x = this.arms.x, now = (s: 'L' | 'R', i: number) => liftFor(armAngle(s, S[s], hand(S[s], x[i], x[i + 1]))); const most = tip || two || holding ? .35 : 1; this.rise[0] = approach(this.rise[0], Math.min(most, now('L', 0)), 40, dt); this.rise[1] = approach(this.rise[1], now('R', 2), 40, dt);
    // aim from where the shoulder will be, so the elbow does not wobble on the way
    const from = (s: 'L' | 'R', h: Pt): Pt => { if (B) return S[s]; const r = shoulder(s, 0, b.turn), u = armAngle(s, warp(b, ...r), h) > 100 ? 0 : liftFor(armAngle(s, warp(b, ...shoulder(s, 1, b.turn)), h)); return warp(b, ...shoulder(s, s === 'L' ? Math.min(most, u) : u, b.turn)); };
    const side = (e: number) => tip || two ? -Math.sign(e) : 0, aL = reach('L', from('L', off(HL, !!tip)), off(HL, !!tip), side(this.aim[1])), aR = reach('R', from('R', off(HR, false)), off(HR, false), side(this.aim[3])); // hands ease in, travel and ease out. Only a hand that is already at work follows its tool closely
    const goal = [...aL, ...aR], quickL = tip || two ? clamp(((j?.act ?? 0) - .35) / .5) : 0, quickR = two ? clamp(((j?.act ?? 0) - .35) / .5) : 0; this.quick[0] = quickL && approach(this.quick[0], quickL, 10, dt); this.quick[1] = quickR && approach(this.quick[1], quickR, 10, dt);
    for (let i = 0; i < 4; i++) this.aim[i] = approach(this.aim[i], goal[i], mix(10 * T, 60, this.quick[i >> 1]), dt); this.arms.to.set(this.aim); for (const s of [0, 1]) { const k = mix(170 * T, 520, this.quick[s]); if (!B) { this.arms.step(dt, k, 2 * Math.sqrt(k), s * 2, s * 2 + 2); continue; }
      // the upper arm leads, the elbow and forearm follow a moment later and settle softly
      const e = mix(k * .62, k, this.quick[s]); this.arms.step(dt, k, 2 * Math.sqrt(k), s * 2, s * 2 + 1); this.arms.step(dt, e, 2 * Math.sqrt(e) * mix(.88, 1, this.quick[s]), s * 2 + 1, s * 2 + 2); }
    this.layers(S, dt); if (B) this.fingers(dt, B, p, L === RL && mine, R === RR && mine, !!tip && !!workTool, two, th, plays, music);

    // ---- body and head
    const q = this.pose.to, hd = pose.head ?? [0, 0, 0, 0, 0], g = this.gaze;
    if (g.held) gz = [g.held[0] * this.mir, g.held[1]]; else if (!gz && !asleep) { if ((g.next -= dt) < 0) { const away = p === 'idle' && Math.random() < .5; g.tx = away ? (Math.random() * 2 - 1) * .8 : 0; g.ty = away ? (Math.random() * 2 - 1) * .4 : 0; g.next = away ? .9 + Math.random() * 1.2 : 2 + Math.random() * 3; if (away && Math.random() < .5) this.blinkNow(); } gz = p === 'listening' ? [0, 0] : [g.tx, g.ty]; }
    if (asleep) gz = [0, .3]; g.x = approach(g.x, gz![0], 13, dt); g.y = approach(g.y, gz![1], 13, dt);
    q[HX] = hd[0] + lead[0] * 5 + (B ? me.x : 0); q[HY] = hd[1] + br * 2.2 * (p === 'sleeping' ? 1.8 : 1) - (p === 'listening' ? this.energy * 5 : 0) + (p === 'speaking' ? this.energy * 4 * calm : 0); q[YAW] = hd[2] + g.x * .085 + (B ? me.yaw : 0); q[NOD] = hd[3] + lead[1] * .012 + g.y * .05 + (B ? me.nod : 0); q[ROLL] = hd[4] - this.weight.x[0] * .014 + (j && j.look > 0 ? .03 : 0) + lead[0] * .012 + (B ? me.roll : 0) + (p === 'speaking' && !this.gesture ? wobble(t * 1.1) * .022 * calm : 0); const X = this.pose.x; // the chest follows the head a moment later, and the shoulders and arms ride along
    this.follow.to[0] = X[HX] * .7 + X[YAW] * 95 + X[ROLL] * 190; this.follow.to[1] = Math.max(-6, Math.min(8, (X[HY] - br * 2.2) * .45 + X[NOD] * 30)); this.follow.step(dt, 60 * T, 14.5 * Math.sqrt(T)); q[LEAN] = (pose.lean ?? 0) - this.weight.x[0] * 5 + lead[0] * 9 + this.follow.x[0]; q[SINK] = (pose.sink ?? 0) + lead[1] * 3 + br * 2.4 + this.follow.x[1]; q[STAND] = l.stance === 'stand' ? 1 : 0;
    this.turnTo(dt); this.pose.step(dt, 88 * T, 19 * Math.sqrt(T)); this.hop.step(dt, 210, 21);
    // soft parts
    const lift = clamp((this.mood?.name === 'cheer' || this.mood?.name === 'starry' ? 1 : 0) + (j?.stage === 'done' && j.stageT < 1.5 ? .8 : 0)), sad = this.mood?.name === 'sad' || this.mood?.name === 'worried' || asleep ? 1 : 0, beatW = Math.sin(t * (2.1 + lift * 7)) * (.05 + lift * .1) * calm; this.flap[0] = approach(this.flap[0], beatW + lift * .1 - sad * .2, 14, dt); this.flap[1] = approach(this.flap[1], this.flap[0] * 1.35, 7, dt); this.flap[2] = Math.sin(t * 1.4) * .07 * calm + Math.sin(t * 3.3) * .1 * lift;
    this.halo[0] = approach(this.halo[0], this.headNow.x + 60 * (1 - tn) + (this.headNow.yaw - restOf(tn).yaw) * 120, 7, dt); this.halo[1] = approach(this.halo[1], this.headNow.y + Math.sin(t * 1.7) * 4 * calm - Math.max(0, this.headNow.pitch - restOf(tn).pitch) * 280, 7, dt);
    // window
    this.winShow.to[0] = show; this.winShow.step(dt, 220, 27); this.win.step(dt, 110, 19); this.hands = approach(this.hands, two ? 1 : 0, 12, dt); if (this.job) this.ghost = this.job;
    // lights on the side of the head
    const work = j && j.stage !== 'failed', hear = p === 'listening' && this.inLevel > .03 || m.active; this.glow = approach(this.glow, work || hear || this.rings && p === 'listening' ? 1 : 0, 6, dt);
    this.bars.forEach((v, i) => { const to = hear ? this.energy * (.55 + .45 * Math.sin(t * (9 + i * 1.7) + i * 2)) : work ? (j.p * 4 > i + .5 ? .42 : 0) : .05; this.bars[i] = approach(v, clamp(to), 14, dt); });
    // blinking
    this.blinkT += dt; if ((this.blinkAt -= dt) < 0 && !asleep) { this.blinkT = 0; this.blinkAt = Math.random() < .16 ? .28 : 2.2 + Math.random() * 3.4; } const bt = this.blinkT, can = face !== 'content' && face !== 'laugh' && face !== 'asleep' && face !== 'calm' && face !== 'ticks'; this.blink = can && bt < .2 ? (bt < .07 ? bt / .07 : 1 - (bt - .07) / .13) : 0; this.wink = Math.max(0, this.wink - dt);
    if (l.glasses === 'shades' && face === 'focused') face = 'neutral'; if (face !== this.f.name) this.f.to(face); this.f.step(dt, p === 'speaking' && !this.mood); this.mouthShow = approach(this.mouthShow, this.view !== 'eyes' || this.mouthMode === 'always' ? 1 : this.mouthMode === 'never' ? 0 : m.active || p === 'speaking' ? 1 : 0, 10, dt);
    this.zz = approach(this.zz, asleep ? 1 : 0, 2, dt); for (const c of this.bits) { c.age += dt; if (c.age > 0) { c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 340 * dt; c.vx *= 1 - dt * 1.4; c.rot += dt * 2; } } this.bits = this.bits.filter(c => c.age < c.life);
    { const m = B?.arm.hand === 'leaf' ? 122 : 98, x = Math.max(HR[0], B ? hand(S.R, this.arms.x[2], this.arms.x[3])[0] : 0); this.kitX = this.ask ? 0 : kitWant ? HR[0] + 112 : B && x > (this.job ? B.workBox : this.thing === 'telescope' ? B.scopeBox! : B.box)[2] - m ? x + m : 0; } // room for the whole hand, for as long as it is out there
    this.frameTo(dt);
  }
  /** Chooses what each hand does and lets every finger move by itself: ripples, drumming, typing, plucking, pointing. The wrist trails a little behind the arm. */
  private fingers(dt: number, B: Build, p: Phase, holdsL: boolean, holdsR: boolean, tool: boolean, two: boolean, th: PropName | null, plays: boolean, music: boolean) {
    const t = this.t, j = this.job, calm = this.reduced ? 0 : 1, still = p === 'sleeping', mood = this.mood?.name, kind = j ? WORK[j.kind].hands : null; let l: HandName = 'rest', r: HandName = 'rest', ripL = 0, ripR = 0, drumR = 0, drumL = 0, speed = 3;
    if (mood) { r = MOOD_HANDS[mood] ?? 'rest'; if (!holdsL) l = r === 'point' || r === 'two' ? 'rest' : r; if (r === 'open') { ripR = ripL = .16; speed = mood === 'hello' ? 6 : 5; } }
    else if (p === 'speaking' && !j) { const c = Math.floor(t / 2.3) % 4; r = c === 1 ? 'pinch' : c === 2 ? 'point' : 'open'; ripR = r === 'open' ? .14 : .05; if (B.name === 'host') { l = c === 1 ? 'open' : c === 2 ? 'flat' : 'pinch'; ripL = .12; } }
    else if (p === 'thinking') { r = 'point'; drumR = .28; speed = 5; }
    else if (!still && !j) {
      if (B.name === 'host') { l = r = 'open'; ripL = ripR = .34; speed = 2.6; } // a slow ripple through the fingers
      else if (th === 'telescope') { const c = t % 12, look = c > 5.8 && c < 8.4; l = look ? 'pinch' : 'rest'; ripL = look ? .3 : .08; r = c > 9 && c < 11.4 ? 'open' : 'fist'; if (r === 'open') ripR = .2; else drumR = .4; speed = look ? 5 : 3; }
      else if (B.name === 'operator') { r = 'fist'; drumR = .5; speed = 7; }
    }
    if (j && !two && !this.ask) { if (j.stage === 'done') { r = j.stageT < 1.8 ? 'thumb' : 'rest'; l = 'flat'; } else if (j.stage === 'failed') r = 'rest'; else { r = j.look > 0 && j.look < 1.5 ? 'open' : this.free % 9 > 3.4 && this.free % 9 < 7 ? 'fist' : 'rest'; if (r === 'fist') { drumR = .45; speed = 7; } if (r === 'open') ripR = .16; l = 'flat'; } }
    if (two || kind) if (two) { l = r = kind === 'type' ? 'pluck' : 'grip'; }
    if (tool || this.tool.show > .5 && this.tool.name) l = 'grip'; if (this.ask) r = this.ask.mark === 'yes' ? 'grip' : 'grip'; if (this.kit.show > .3) r = 'grip';
    if (holdsL && th === 'lever') { l = 'grip'; drumL = t % 9 > 2 && t % 9 < 4 ? .4 : 0; speed = 8; } if (th === 'pad' && holdsL) l = this.gripNow[0] > .6 ? 'wrap' : 'grip'; if (th === 'pad' && holdsR) r = this.gripNow[1] > .6 ? 'wrap' : 'grip';
    if (this.wave > 0) { r = 'open'; ripR = .5; speed = 8; }
    if (plays && !mood && p !== 'thinking') r = 'pluck'; if (plays) l = 'wrap';
    for (const s of [0, 1]) {
      const d = this.digits[s], q = HANDS[s ? r : l], rip = (s ? ripR : ripL) * calm, drum = (s ? drumR : drumL) * calm, w = this.arms.v[s * 2] + this.arms.v[s * 2 + 1]; d.to.set(q);
      for (let i = 0; i < 3; i++) { if (rip) d.to[i] += rip * (.5 + .5 * Math.sin(t * speed - i * .95 + s * 1.4)) ** 2; if (drum) { const u = Math.sin(t * speed - i * .8); d.to[i] -= drum * Math.max(0, u) ** 3 * (Math.sin(t * .8) > -.2 ? 1 : 0); } if (two && kind === 'type' && j) d.to[i] += .3 * Math.sin(j.act * 13 + i * 2.1 + s * 1.3); if (plays && s && r === 'pluck') d.to[i] += .34 * Math.sin((music && j ? j.act * 6.8 : t * 3.4) * 2 - i * 1.5) * (.3 + this.prop.beat); }
      if (rip) d.to[3] += rip * .5 * (.5 + .5 * Math.sin(t * speed - 3.4)); d.to[5] = clamp(-w * .05, -.45, .45) * (s ? -1 : 1) * (tool && !s || holdsL && !s ? .2 : 1) + (rip ? Math.sin(t * speed * .5 + s) * rip * .22 : 0); d.step(dt, 190, 21);
    }
  }
  private rise = [0, 0];
  /** 1 three-quarter view, 0 from the front. The chest turns a little with the head. */
  private turn() { return clamp(this.face3.x[0]); }
  /** Turns through the front view. There the figure is symmetrical, so it can carry on to the other side as its own mirror image. */
  private turnTo(dt: number) {
    const goal = this.want * this.mir; if (goal < 0 && this.face3.x[0] < .02) this.flip(); this.face3.to[0] = this.want * this.mir < 0 ? -.12 : Math.abs(this.want); this.face3.step(dt, 46, 13.2); this.tailSide = approach(this.tailSide, 1, 5, dt);
  }
  private flip() {
    this.mir = -this.mir; const m = (a: ArrayLike<number> & { [i: number]: number }, k = 1) => { const [p, q, r, s] = [a[0], a[1], a[2], a[3]]; a[0] = (k ? Math.PI : 0) - r; a[1] = -s; a[2] = (k ? Math.PI : 0) - p; a[3] = -q; };
    m(this.arms.x); m(this.arms.v, 0); m(this.aim); for (const i of [HX, YAW, ROLL, LEAN]) { this.pose.x[i] *= -1; this.pose.v[i] *= -1; } this.follow.x[0] *= -1; this.follow.v[0] *= -1; this.face3.x[0] = Math.abs(this.face3.x[0]); this.face3.v[0] = Math.abs(this.face3.v[0]);
    this.gaze.x *= -1; this.gaze.tx *= -1; this.win.x[0] = 1240 - this.win.x[0]; this.win.v[0] *= -1; this.halo[0] *= -1; this.digits.reverse(); this.weight.x[0] *= -1; this.weight.v[0] *= -1; this.weight.to[0] *= -1; this.tailSide *= -1; this.rise.reverse(); this.tool.show = 0; this.kit.show = 0; this.prop.show = l0(this.prop.show, this.l.prop); { const q = this.front; this.front = [0, q[2], q[1]]; } for (const b of this.bits) { b.x = 1240 - b.x; b.vx *= -1; }
    const f = this.frameBox; if (f.length && this.view !== 'eyes') this.frameBox = [1240 - f[2], f[1], 1240 - f[0], f[3]];
  }
  /** The working point in the window, 0..1. The window's content is never mirrored, so text still reads from left to right. */
  private tipIn(j: Job): Pt { const u = tipAt(j.kind, j.act, j.p); return this.mir < 0 ? [1 - u[0], u[1]] : u; }
  /** Which hand lies in front of what. Changes fade. */
  private layers(S: { L: Pt; R: Pt }, dt: number) {
    const a = this.arms.x, l = hand(S.L, a[0], a[1]), r = hand(S.R, a[2], a[3]), near = this.turn() < .5, at = (k: number, on: number, off: number) => this.front[k] > .5 ? off : on;
    const reach = l[0] > at(0, 440, 430) && !this.tucked, inL = l[0] > at(1, 474, 462) && !this.tucked, inR = r[0] < at(2, 766, 778) && !this.tucked, down = armAngle('R', S.R, r) > RAISED + (this.front[2] > .5 ? -3 : 3);
    const B = rig.b; if (B) { const q = B.torso, u = q ? 620 - q.w1 + 14 : 0, on = !q || l[0] > u + (this.front[0] > .5 ? -8 : 6) && l[1] < q.hem + 20 && !this.tucked, go = [!!q && !near && on, !q || near, true]; for (let i = 0; i < 3; i++) this.front[i] = clamp(this.front[i] + (go[i] ? 1 : -1) * dt * 14); return; }
    const to = [!near && reach, near && inL, near ? inR : down || inR]; for (let i = 0; i < 3; i++) this.front[i] = clamp(this.front[i] + (to[i] ? 1 : -1) * dt * (i === 2 ? 20 : 14));
  }
  /** Draws a layer, see-through while it fades in or out. The layer is flattened first, so nothing shines through it. */
  private fade(g: Ctx, k: number, draw: (g: Ctx) => void) {
    if (k <= 0) return; if (k >= 1) { g.save(); draw(g); g.restore(); return; }
    const c = g.canvas, p = (this.pad2 ??= document.createElement('canvas')); if (p.width !== c.width || p.height !== c.height) { p.width = c.width; p.height = c.height; } const q = p.getContext('2d')!; q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, p.width, p.height); q.setTransform(g.getTransform()); q.save(); draw(q); q.restore();
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = k * k * (3 - 2 * k); g.drawImage(p, 0, 0); g.restore();
  }
  /** The head as it stands on the body right now. */
  private headAt(b: BodyAt) { const x = this.pose.x, tn = this.turn(), q = restOf(tn), o = headShift(tn); return { x: x[HX] + o[0] + x[LEAN] + b.hip, y: x[HY] + o[1] + b.y + x[SINK], yaw: posedYaw(q.yaw, x[YAW]), pitch: q.pitch + x[NOD], roll: q.roll + x[ROLL] }; }
  private shoulders(b: BodyAt) { const B = rig.b; hold.at = null; if (B?.collar) { hold.at = collarOn(B, headView(this.headAt(b)), b.turn); return { L: chestAt(B, b, mix(-.86, -.8, b.turn), .16), R: chestAt(B, b, mix(.86, .8, b.turn), .16) }; } if (B && !B.torso) { const x = this.pose.x, tn = this.turn(), q = restOf(tn), o = headShift(tn), v = headView({ x: x[HX] + o[0] + x[LEAN], y: x[HY] + o[1] + b.y + x[SINK], yaw: posedYaw(q.yaw, x[YAW]), pitch: q.pitch + x[NOD], roll: q.roll + x[ROLL] * .4 }), w = B.head.w / 2; return { L: v.P(-w * .98, 128, 280), R: v.P(w * .97, mix(128, 62, tn), 280) }; } return { L: warp(b, ...shoulder('L', this.rise[0], b.turn)), R: warp(b, ...shoulder('R', this.rise[1], b.turn)) }; }
  private bodyAt(): BodyAt { const x = this.pose.x, s = x[STAND], air = 1 - s, calm = this.reduced ? 0 : 1, up = Math.min(0, this.hop.x[0]), bob = (Math.sin(this.t * 1.55) * 7 * calm - 0) * air, kick = Math.sin(this.t * 1.55 - .9) * 5 * air * calm; return { hip: this.weight.x[0] * (rig.b ? rig.b.torso ? 13 : 0 : 10) * (1 - air * .6), turn: clamp(this.turn() * (1 - x[YAW] * .9)), x: 0, y: bob + up, lean: x[LEAN], sink: x[SINK], stand: s, footL: [kick * .8, kick * .5], footR: [kick * .5, -kick * .5] }; }

  // ---- Drawing --------------------------------------------------------------------------------------------------------------------
  private fit() { const c = this.canvas, d = Math.min(sharp, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1), w = Math.max(1, Math.round((c.clientWidth || 1) * d)), h = Math.max(1, Math.round((c.clientHeight || 1) * d)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
  /** The part of the drawing to show. It opens up smoothly when wings, tools or the window need room. */
  private frameTo(dt: number) {
    const l = this.l, v = this.view, hov = l.stance === 'hover'; let b: number[];
    if (v === 'eyes') b = [-215, -124, 215, 118];
    else { b = v === 'face' ? [296, 178, 922, 716] : [222, 172, this.ask ? 1050 : 1018, hov ? 1186 : 1106]; const B = rig.b; if (B) { const w = !!this.job && !(this.prop.show > .5); b = v === 'face' ? this.faceFrame() : [...(w ? B.workBox : this.thing === 'telescope' ? B.scopeBox! : B.box)]; if (v === 'body') { if (hov) b[3] = Math.max(b[3], 1186); if (w && !B.torso) b[0] -= 185 * (1 - this.turn()); if (this.ask) b[2] = Math.max(b[2], (B.card?.[0] ?? 942) + 108); } } if (v === 'body' && this.kitX) b[2] = Math.max(b[2], this.kitX); if (this.rings) b = [b[0] - 80, b[1] - 80, b[2] + 80, b[3] + (v === 'face' ? 80 : 0)]; if (l.halo) b[1] = B ? b[1] - 130 : Math.min(b[1], 54); if (l.horns) b[1] = B ? b[1] - 96 : Math.min(b[1], 74); if (v === 'body') { if (l.wings === 'feather') { b[0] = 50; b[2] = 1172; } if (l.wings === 'bat') { b[0] = 72; b[2] = 1182; } if (l.tail) b[2] = Math.max(b[2], 1060); if (l.tool === 'wrench') { b[0] = Math.min(b[0], 104); } else if (l.tool) b[0] = Math.min(b[0], 220); if (this.job) b[0] = Math.min(b[0], (this.job.result ? 50 : WORK[this.job.kind].hands ? 82 : 124) + (B?.win[0] ?? 0)); }
      if (v === 'face' && !B) { const t = this.turn(); b[0] = mix(312, b[0], t); b[2] = mix(928, b[2], t); } if (this.zz > .3) { b[1] -= 70; b[2] += 40; if (v === 'face') b[3] += 26; } }
    const f = this.frameBox; if (!f.length) this.frameBox = b; else for (let i = 0; i < 4; i++) f[i] = approach(f[i], b[i], (i < 2 ? b[i] < f[i] : b[i] > f[i]) ? 11 : 6, dt); // opens up faster than it closes
  }
  /** The head at rest with room to move, whatever its shape and angle. */
  private faceFrame(): number[] { const t = this.turn(), q = restOf(t), o = headShift(t), v = headView({ x: o[0], y: o[1], ...q }), xs = v.edge.map(p => p[0]), ys = v.edge.map(p => p[1]), g = this.l.glasses === 'shades' ? 22 : 0; return [Math.min(...xs) - 34 - g, Math.min(...ys) - 34, Math.max(...xs) + 34 + g * (1 - t), Math.max(...ys) + 34]; }
  draw() {
    const c = this.canvas, W = c.width, H = c.height; this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.clearRect(0, 0, W, H); if (!this.frameBox.length) this.frameTo(0);
    if (this.view !== 'eyes' && this.onDark) { // a light edge around the whole figure
      const p = (this.pad ??= document.createElement('canvas')); if (p.width !== W || p.height !== H) { p.width = W; p.height = H; } const k = p.getContext('2d')!; k.setTransform(1, 0, 0, 1, 0, 0); k.clearRect(0, 0, W, H); this.paint(k, W, H); k.setTransform(1, 0, 0, 1, 0, 0); const r = 9 * this.scale(W, H), g = this.g; for (let i = 0; i < 16; i++) g.drawImage(p, Math.cos(i * .3927) * r, Math.sin(i * .3927) * r); g.globalCompositeOperation = 'source-in'; g.fillStyle = this.l.colors.paper; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; g.drawImage(p, 0, 0);
    } else this.paint(this.g, W, H);
  }
  private scale(W: number, H: number) { const b = this.frameBox; return Math.min(W / (b[2] - b[0]), H / (b[3] - b[1])); }
  private paint(g: Ctx, W: number, H: number) {
    rig.b = this.l.build; const B = rig.b;
    const b = this.frameBox, k = this.scale(W, H); g.setTransform(k, 0, 0, k, W / 2 - (this.view !== 'eyes' && this.mir < 0 ? 1240 - (b[0] + b[2]) / 2 : (b[0] + b[2]) / 2) * k, H / 2 - (b[1] + b[3]) / 2 * k);
    light.x = this.view === 'eyes' ? 1 : this.mir; if (light.x < 0) { g.translate(1240, 0); g.scale(-1, 1); }
    const mir = this.mir, tn = this.turn(), l = this.l, f: FaceNow = { blink: this.blink, wink: this.wink > 0 ? Math.sin(Math.min(1, this.wink / .45) * Math.PI) : 0, gx: this.gaze.x, gy: this.gaze.y, open: this.mouth.open, wide: this.mouth.wide, round: this.mouth.round, mouthShow: this.mouthShow };
    if (this.view === 'eyes') {
      const ink = this.onDark ? l.colors.paper : l.colors.ink, listen = this.phase === 'listening' ? 1 + this.energy * .16 : 1, j = this.job, pr = this.winShow.x[0] * (this.job || this.ghost?.stage === 'done' ? 1 : 0), up = pr > .02 ? -10 * pr : 0, tilt = this.pose.x[ROLL] * 1.5 * mir;
      g.save(); g.translate(0, up + this.hop.x[0] * .5); g.rotate(tilt); const fe = (l.glasses === 'shades' ? .6 : l.glasses ? .8 : B?.face.eyes ?? 1) * listen, up2 = l.glasses ? 26 * this.mouthShow : 0, em = (x: number, y: number): Pt => [x * fe, y * fe - up2]; this.f.drop = l.glasses === 'shades' ? 116 : l.glasses ? 92 : 0; this.f.glint = this.onDark ? l.colors.ink : '#fff'; const flat = l.glasses ? 139 * (this.f.base.apart ?? 1) : B ? 128 : this.f.base.brow ? 104 : 116; if (l.glasses) { const big = l.glasses === 'shades', u = fe * flat / (big ? 146 : 84); drawGlasses(g, l.glasses, (x, y) => [x * u + f.gx * 5 * mir * fe, y * u - up2], u, l, ink, this.onDark && !big ? l.colors.ink : l.colors.paper, this.f.plain); }
      this.f.draw(g, em, fe, { ...f, gx: f.gx * 1.5 * mir, gy: f.gy * 1.1 }, ink, l.colors.tongue, flat, l.finish === 'clay' && !this.onDark, 1, 1, l.glasses === 'shades' ? (this.onDark ? l.colors.ink : l.colors.paper) : null); g.restore();
      if (pr > .02 && (j ?? this.ghost)) { const p = (j ?? this.ghost)!.p, w = 170; g.globalAlpha = clamp(pr); line(g, 'rgba(128,128,136,.35)', 11, -w / 2, 94, w / 2, 94); if (p > .01) line(g, l.colors.accent, 11, -w / 2, 94, -w / 2 + w * p, 94); g.globalAlpha = 1; }
      if (this.ask) this.badge(g, 178, -66, .62); this.drawBits(g); this.drawZ(g, 150, -40, .55); return;
    }
    const x = this.pose.x, body = this.bodyAt(), face = this.view === 'face', by = face ? this.hop.x[0] * .4 : body.y; const q0 = restOf(tn), h = this.headNow = { x: x[HX] + headShift(tn)[0] + (face ? 0 : x[LEAN] + body.hip), y: x[HY] + headShift(tn)[1] + by + (face ? 0 : x[SINK]), yaw: posedYaw(q0.yaw, x[YAW]), pitch: q0.pitch + x[NOD], roll: q0.roll + x[ROLL] * (B && !B.torso ? .4 : 1) }, v = headView(h);
    if (this.rings) this.drawRings(g, v);
    if (face) { this.headParts(g, v, l, f, h.roll, tn); const F = this.frameBox; if (this.ask) { const k = B ? (F[2] - F[0]) / 640 : 1; this.badge(g, B ? F[2] - 58 * k : 872, B ? F[1] + 60 * k : 246, 1.1 * k); }; this.drawBits(g); this.drawZ(g, B ? F[2] - 90 : 850, B ? F[1] + 130 : 262, 1); return; }

    const lift = -body.y, air = 1 - x[STAND]; g.globalAlpha = 1; if (air > .01) { const s = 1 - lift * .006; g.globalAlpha = air; drawShadow(g, mix(620, 652, tn), 1163, 157 * s, 10 * s, l.colors.ink, l.finish === 'clay'); g.globalAlpha = 1; } if (air < .99) { g.globalAlpha = 1 - air; const s = 1 - lift * .004; drawShadow(g, mix(620, 628, tn), 1088, (B?.shadow ?? 238) * s, 9, l.colors.ink, l.finish === 'clay'); if (B) drawGround(g, l, B.name); g.globalAlpha = 1; }
    g.save(); g.translate(0, body.y); if (l.tail) { g.save(); g.translate(620 + body.hip * .8, 0); g.scale(this.tailSide || .01, 1); g.translate(-620 - 14 * (1 - tn), 0); drawTail(g, l, this.flap[2] * .6, this.flap[2]); g.restore(); } if (l.wings) { g.save(); g.translate(x[LEAN] * .8, x[SINK]); if (B) { g.translate(620, 700 + B.wings[1]); g.scale(B.wings[0], B.wings[0]); g.translate(-620, -700); } g.translate(body.hip, 0); drawWing(g, 'L', l, this.flap[0], this.flap[1], tn); drawWing(g, 'R', l, this.flap[0], this.flap[1], tn); g.restore(); } g.restore();

    if (B) { this.paintCast(g, B, body, v, f, h.roll, tn); return; }
    const a = this.arms.x, S = this.shoulders(body), t = body.turn, hl = hand(S.L, a[0], a[1]), hr = hand(S.R, a[2], a[3]), [mitt, overL, overR] = this.front, busy = !!this.job && !this.ask && this.tool.show > .02;
    const arm = (c: Ctx, s: 'L' | 'R', part: Part = 'arm') => s === 'L' ? drawArm(c, 'L', S.L, a[0], a[1], l, t, part) : drawArm(c, 'R', S.R, a[2], a[3], l, t, part);
    const chest = (c: Ctx, inside: boolean) => { const q = bodyPaths(body); c.beginPath(); if (!inside) c.rect(-400, -400, 2200, 2200); beziersTo(c, q); c.clip('evenodd'); };
    const shade = (s: 'L' | 'R', k: number) => { if (l.finish !== 'clay' || k <= 0) return; g.save(); g.globalAlpha = k; chest(g, true); s === 'L' ? drawArmShade(g, 'L', S.L, a[0], a[1], l, t) : drawArmShade(g, 'R', S.R, a[2], a[3], l, t); g.restore(); };
    drawBody(g, body, l);
    if (this.winShow.x[0] > .01) this.fade(g, clamp(this.winShow.x[0] * 1.6), c => this.drawWindow(c, l));
    const pads = this.hands > .02 && this.ghost, held = pads ? WORK[pads.kind].hands : null, inHands = (draw: () => void, y: number, k: number) => { g.save(); g.translate(mix(620, 552, t), y + (1 - this.hands) * 60 + body.y); g.transform(1, -.045 * t, 0, 1, 0, 0); g.scale(mix(.55, k, this.hands), mix(.55, k, this.hands)); g.globalAlpha = clamp(this.hands * 1.5); draw(); g.restore(); };
    if (pads && held === 'pad') inHands(() => drawPad(g, l, Math.floor(pads.act * 2.6) % 3), 922, .94);
    // An arm either comes from behind the side of the body, and the body line runs on over it, or it lies in front with its shoulder up under the head.
    const winTop = this.winShow.x[0] > .3 ? this.win.x[1] - this.win.x[3] / 2 - 10 : 1000;
    const side = (c: Ctx, s: 'L' | 'R', draw: () => void) => { c.save(); chest(c, false); draw(); c.restore(); c.save(); c.beginPath(); c.rect(-400, 560, 2200, (s === 'L' ? winTop : 1000) - 560); c.clip(); drawSide(c, s, body, l); c.restore(); };
    const left = (c: Ctx, over: boolean) => { const put = (d: () => void) => over ? d() : side(c, 'L', d); if (!busy) this.drawHeld(c, hl); put(() => arm(c, 'L')); if (busy) { this.drawHeld(c, hl); put(() => arm(c, 'L', 'fist')); } };
    { if (overL < 1) left(g, false); this.fade(g, mitt, c => { c.save(); chest(c, true); arm(c, 'L', 'mitt'); c.restore(); arm(c, 'L', 'skin'); }); shade('L', overL); this.fade(g, overL, c => left(c, true)); }
    { if (overR < 1) side(g, 'R', () => arm(g, 'R')); shade('R', overR); this.fade(g, overR, c => arm(c, 'R')); }
    if (pads && held === 'type') inHands(() => drawLaptop(g, l, .5 + .5 * Math.sin(pads.act * 3)), 948, .94); // in front of the hands: its screen faces the mascot
    this.headParts(g, v, l, f, h.roll, tn);
    if (this.kit.show > .02) { this.drawKit(g, hr); arm(g, 'R', 'fist'); } // the card is held up beside the face
    this.drawBits(g); this.drawZ(g, 840, 196, 1);
  }
  /** The same order of layers for the characters in cast.ts. */
  private paintCast(g: Ctx, B: Build, body: BodyAt, v: HeadView, f: FaceNow, roll: number, tn: number) {
    const hangs = !!B.collar;
    const l = this.l, a = this.arms.x, S = this.shoulders(body), t = body.turn, hl = hand(S.L, a[0], a[1]), hr = hand(S.R, a[2], a[3]), mitt = this.front[0], near = this.front[1], box = !B.torso, busy = !!this.job && !this.ask && this.tool.show > .02, pr = this.prop, thing = this.thing, j = this.job ?? this.ghost, first = this.taps[0];
    if (B.name === 'musician') { tap.R = 0; tap.L = first; } else if (B.name === 'host') { tap.L = first; tap.R = 0; } else { tap.L = first; tap.R = 0; }
    const path = chestPath(B, body), clip = (c: Ctx, inside: boolean) => { if (box) return; c.beginPath(); if (!inside) c.rect(-400, -400, 2200, 2200); trace(c, path); c.clip('evenodd'); };
    const arm = (c: Ctx, s: 'L' | 'R', part: Part = 'arm') => { const [P, i] = s === 'L' ? [S.L, 0] as const : [S.R, 2] as const; drawLimb(c, B, s, P, a[i], a[i + 1], l, t, part, this.digits[s === 'L' ? 0 : 1].x); };
    if (thing === 'telescope') this.fade(g, clamp(pr.show * 1.3), k => drawTelescope(k, l, pr.show, this.t, pr.push));
    if (hangs) { // the collar comes out of the underside: everything of the body may cover that, but never the face or the dark side
      this.headParts(g, v, l, f, roll, tn); const y = B.head.h / 2, w = B.head.w / 2, k = v.P(w, 0, 0)[0] > v.P(w, 0, 280)[0] ? 1 : -1, sidePoly = soften([v.P(k * w, -y, 280), v.P(k * w, -y, B.head.back), v.P(k * w, y, B.head.back), v.P(k * w, y, 280)], [0, 60, 60, 24]);
      g.save(); for (const q of [v.front, sidePoly]) { g.beginPath(); g.rect(-900, -900, 3200, 3200); trace(g, q); g.clip('evenodd'); }
    }
    if (box) { this.headParts(g, v, l, f, roll, tn); if (pr.show > .02 && thing === 'pad') { drawCurl(g, l, tn, this.t, smooth(pr.show) * this.curl); g.save(); g.globalAlpha = clamp(pr.show * 1.6); drawCable(g, l, tn); g.restore(); } drawSitting(g, B, body, l); } else { drawLegs(g, B, body, l); drawChest(g, B, body, l); }
    if (this.winShow.x[0] > .01) this.fade(g, clamp(this.winShow.x[0] * 1.6), c => this.drawWindow(c, l));
    if (thing === 'lever' && pr.show > .02) this.fade(g, clamp(pr.show * 1.6), c => { c.translate(0, (1 - smooth(pr.show)) * 60); drawLever(c, l, pr.push, false); });
    const pads = this.hands > .02 && j, held = pads ? WORK[pads.kind].hands : null, low = box ? 14 : Math.min(0, B.torso!.hem - 906) * .8, inHands = (draw: () => void, y: number, k: number) => { g.save(); g.translate(mix(620, 552, t), y + low + (1 - this.hands) * 60 + body.y); g.transform(1, -.045 * t, 0, 1, 0, 0); g.scale(mix(.55, k, this.hands), mix(.55, k, this.hands)); g.globalAlpha = clamp(this.hands * 1.5); draw(); g.restore(); };
    if (pads && held === 'pad' && thing !== 'pad') inHands(() => drawPad(g, l, Math.floor(pads.act * 2.6) % 3), 922, .94);
    const left = (c: Ctx, over: boolean) => { const put = (d: () => void) => { if (over) { d(); return; } c.save(); clip(c, false); d(); c.restore(); }; if (!busy) this.drawHeld(c, hl); put(() => arm(c, 'L')); if (busy) { this.drawHeld(c, hl); put(() => arm(c, 'L', 'fist')); } };
    const gt = smooth(pr.show), gx = body.lean * .75 + body.hip, gy = body.y + body.sink;
    if (thing === 'guitar' && pr.show > .02) { const c = pr.held > .92; if (near < 1) left(g, false); this.fade(g, near, k => left(k, true)); this.fade(g, clamp(pr.show * 1.3), k => drawGuitar(k, l, pr.show, gx, gy, pr.beat, this.t, c ? 1 : pr.held, this.chord.x[0], [0, 1, 2].map(i => this.fret(i)))); }
    else { if (near < 1) left(g, false); this.fade(g, mitt, c => arm(c, 'L', 'fist')); this.fade(g, near, c => left(c, true)); }
    const grip = this.gripNow = this.grip(hl, hr, B, body), padOn = thing === 'pad' && pr.show > .02;
    if (padOn) { if (grip[1] > .02 || grip[0] > .02) { if (grip[1] > .5) arm(g, 'R'); } drawGamepad(g, l, mix(620, 562, t) + body.lean * .8, G_Y + body.y + body.sink, mix(.7, 1, gt) * clamp(pr.show * 1.6), .03 * t + this.own.roll, grip, this.thumbs, this.job?.kind === 'game' ? Math.floor(this.job.act * 2.6) % 4 : this.thumbs[1] > .4 ? Math.floor(this.t / 2.17) % 4 : -1, this.mir, this.pads, this.taps2); if (grip[1] <= .5) arm(g, 'R'); } else arm(g, 'R');
    if (thing === 'lever' && pr.show > .02) { this.fade(g, clamp(pr.show * 1.6), c => { c.translate(0, (1 - smooth(pr.show)) * 60); drawLever(c, l, pr.push, true); }); if (pr.held > .3) this.fade(g, clamp(pr.held * 1.4), c => { c.beginPath(); c.rect(-400, -400, 2200, 2200); c.clip(); arm(c, 'L', 'fist'); }); }
    if (pads && held === 'type') inHands(() => drawLaptop(g, l, .5 + .5 * Math.sin(pads.act * 3)), 948, .94);
    if (hangs) g.restore(); else if (!box) this.headParts(g, v, l, f, roll, tn);
    if (this.kit.show > .02) { this.drawKit(g, hr); arm(g, 'R', 'fist'); }
    const top = v.P(B.head.w / 2, -B.head.h / 2, 200); this.drawBits(g); this.drawZ(g, top[0] - 20, top[1] + 30, 1);
  }
  /** How far each finger presses the strings. They lift and land again when the chord changes. */
  private fret(i: number) { const v = Math.abs(this.chord.v[0]) / 60; return clamp(1 - v * (1 + i * .3) - Math.max(0, Math.sin(this.t * 1.7 + i * 2.2)) ** 10 * .9 * (this.reduced ? 0 : 1)); }
  /** How firmly each hand holds the game pad: 1 when it is in its place. */
  private grip(hl: Pt, hr: Pt, B: Build, b: BodyAt): [number, number] { const near = (h: Pt, p: Pt) => smooth(3 - Math.hypot(h[0] - p[0], h[1] - p[1] - b.y) / 13), k = this.turn(); return this.prop.show > .6 && B.restL && B.restR ? [near(hl, padAt(B, -1, k)), near(hr, padAt(B, 1, k))] : [0, 0]; }
  private headParts(g: Ctx, v: HeadView, l: FullLook, f: FaceNow, roll: number, tn: number) {
    this.f.glint = '#fff';
    const B = rig.b, Q = headDims(), r0 = restOf(tn), tilt = roll - r0.roll; if (l.halo) { if (B) { const p = v.P(0, -Q.h / 2, B.head.back < -50 ? 90 : 170); drawHalo(g, p[0], p[1] - 92 + Math.sin(this.t * 1.7) * 4, tilt * .7 + r0.roll * .6, l); } else drawHalo(g, mix(620, 612, tn) + this.halo[0], 141 + this.halo[1], tilt * .7, l); }
    const ht = tilt + (B ? r0.roll : 0); if (l.horns) { drawHorns(g, v, l, ht, 'L', tn); if (tn < .5) drawHorns(g, v, l, ht, 'R', tn); } drawHead(g, v, l, this.bars, this.glow); if (l.horns && tn >= .5) drawHorns(g, v, l, ht, 'R', tn); if (l.bolts) drawBolts(g, v, l);
    const z = 561 / 2, k = B?.face.k ?? 1, fy = B?.face.y ?? 0, map = (x: number, y: number) => v.P(x * k, y * k + fy, z), scale = v.scale * k, shades = l.glasses === 'shades';
    if (l.glasses) { // the lenses sit a little in front of the face, the arms run back along its sides
      const u = (this.f.base.apart ?? 1) * 139 * k / (shades ? 146 : 84), edge = (shades ? 284 : 147) * u, side = v.P(Q.w / 2, 0, 0)[0] > v.P(Q.w / 2, 0, z)[0] ? 1 : -1; if (l.finish === 'clay') { g.save(); g.globalAlpha = .16; g.translate(-4 * light.x, 9); drawGlasses(g, l.glasses, (x, y) => v.P(x * u, y * u + fy, z), v.scale * u, { ...l, finish: 'flat', colors: { ...l.colors, paper: '#584896', ink: '#584896' } }, '#584896', shades ? '#584896' : 'rgba(0,0,0,0)', 0); g.restore(); }
      drawTemples(g, l.glasses, v, Q.w / 2, Q.back, fy, u, edge, l, side, tn); drawGlasses(g, l.glasses, (x, y) => v.P(x * u, y * u + fy, z + 12), v.scale * u, l, l.colors.ink, l.colors.paper, this.f.plain);
    }
    this.f.draw(g, map, scale, { ...f, gy: f.gy - (this.phase === 'listening' ? this.energy * .12 : 0) }, l.colors.ink, l.colors.tongue, 0, l.finish === 'clay', tn, this.mir, shades ? l.colors.paper : null);
  }
  /** The tool in the left hand. At work its end is always exactly on the spot being worked on. */
  private drawHeld(g: Ctx, h: Pt) {
    const T = this.tool, n = T.name, l = this.l; if (!n || T.show < .02) return; const j = this.job, on = j && j.stage !== 'done' && j.stage !== 'failed' && !this.ask && WORK[j.kind].tool === n, idle = !on && n === l.tool && !this.ask; g.save(); g.translate(h[0], h[1]);
    if (on) { const [k, up, ty] = GRIP[n], c = this.win.x, u = this.tipIn(j), tx = n === 'wrench' ? -38 : 0, P: Pt = [c[0] + (u[0] - .5) * (c[2] - 26) - h[0], c[1] + (u[1] - .5) * (c[3] - 26) - h[1]], len = Math.hypot(tx, ty - up) * k, slide = clamp(Math.hypot(...P) - len, -120, 90) / k, a = Math.atan2(P[1], P[0]) - Math.atan2(ty - up - slide, tx); g.rotate(a); T.rot = a; g.scale(k * T.show, k * T.show); g.translate(0, -up - slide); drawTool(g, n, l, { wet: l.colors.accent }); }
    else { const a = idle ? -.31 + clamp((h[1] - 750) / 400, -.35, .35) : -.2, k = idle ? 1 : GRIP[n][0]; T.rot = mix(T.rot, a, .2); g.rotate(T.rot); g.scale(k * T.show, k * T.show); drawTool(g, n, l); }
    g.restore();
  }
  private mark: 'ask' | 'yes' | 'no' = 'ask';
  /** What the near hand holds up: the question card or the clapperboard. */
  private drawKit(g: Ctx, h: Pt) { const K = this.kit; if (!K.name || K.show < .02) return; if (this.ask) this.mark = this.ask.mark; const k = GRIP[K.name][0] * K.show; g.save(); g.translate(h[0], h[1]); g.rotate(.1); g.scale(k, k); drawTool(g, K.name, this.l, { clap: this.beat, mark: this.mark, pulse: Math.sin(this.t * 4), flip: this.mir }); g.restore(); }
  /** The work window: a slab with a dark side, like the head. */
  private drawWindow(g: Ctx, l: FullLook) {
    const j = this.job ?? this.ghost; if (!j) return; const [cx, cy, w, h] = this.win.x, s = this.winShow.x[0], { ink, paper, accent } = l.colors; g.save(); g.translate(cx, cy + (1 - s) * 50); g.scale(.7 + .3 * s, .7 + .3 * s);
    poly(g, [...box(w, h, 34)].map(p => [p[0] + 13, p[1] + 9] as Pt)); g.fillStyle = ink; g.fill(); poly(g, box(w, h, 34)); g.fill(); poly(g, box(w - 30, h - 30, 22)); g.fillStyle = paper; g.fill(); g.clip(); g.scale(this.mir, 1); g.translate(-w / 2 + 13, -h / 2 + 13); const W = w - 26, H = h - 26, pic = j.stage === 'done' ? j.result : j.preview;
    if (pic) { const pw = 'videoWidth' in pic ? pic.videoWidth : 'naturalWidth' in pic ? pic.naturalWidth : pic.width, ph = 'videoHeight' in pic ? pic.videoHeight : 'naturalHeight' in pic ? pic.naturalHeight : pic.height; if (pw && ph) { const k = Math.max(W / pw, H / ph); try { g.drawImage(pic, (W - pw * k) / 2, (H - ph * k) / 2, pw * k, ph * k); } catch { /* not ready yet */ } } }
    else if (j.stage === 'done') { const k = clamp(j.stageT / .35), a = clamp(k * 2.2), b = clamp(k * 2.2 - 1); line(g, accent, 30, W / 2 - 58, H / 2 + 28, W / 2 - 58 + 38 * a, H / 2 + 28 + 36 * a); if (b) line(g, accent, 30, W / 2 - 20, H / 2 + 64, W / 2 - 20 + 76 * b, H / 2 + 64 - 80 * b); }
    else if (j.stage === 'failed') { line(g, ink, 30, W / 2 - 40, H / 2 - 40, W / 2 + 40, H / 2 + 40); line(g, ink, 30, W / 2 + 40, H / 2 - 40, W / 2 - 40, H / 2 + 40); } else drawWork(g, j.kind, W, H, { t: j.act, p: j.p, l }); g.restore();
  }
  private badge(g: Ctx, x: number, y: number, k: number) { const a = this.ask!, s = Math.min(1, a.t * 5) * (1 + (a.mark === 'ask' ? Math.sin(this.t * 4) * .05 : 0)) * k, { accent, paper } = this.l.colors; g.save(); g.translate(x, y); g.scale(s * (this.view === 'eyes' ? 1 : this.mir), s); g.fillStyle = accent; g.beginPath(); g.arc(0, 0, 50, 0, 7); g.fill(); g.fillStyle = paper; if (a.mark === 'yes') line(g, paper, 14, -20, 2, -5, 17, 22, -15); else if (a.mark === 'no') { line(g, paper, 14, -15, -15, 15, 15); line(g, paper, 14, 15, -15, -15, 15); } else { g.strokeStyle = paper; g.lineWidth = 12; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.arc(0, -11, 14, -2.9, .75); g.quadraticCurveTo(0, 4, 0, 11); g.stroke(); g.beginPath(); g.arc(0, 28, 7.5, 0, 7); g.fill(); } g.restore(); }
  private drawRings(g: Ctx, v: HeadView) { if (this.phase === 'idle' || this.phase === 'sleeping') return; let y = 0; const xs = v.edge.map(p => p[0]), x = (Math.min(...xs) + Math.max(...xs)) / 2; for (const p of v.edge) { y += p[1] / v.edge.length; } for (let i = 0; i < 3; i++) { const u = (this.t * .35 + i / 3) % 1, k = 1.06 + u * (.14 + this.energy * .3); g.globalAlpha = (1 - u) * (.18 + this.energy * .6); g.strokeStyle = this.l.colors.accent; g.lineWidth = 11; g.lineJoin = 'round'; poly(g, v.edge.map(p => [x + (p[0] - x) * k, y + (p[1] - y) * k] as Pt)); g.stroke(); } g.globalAlpha = 1; }
  private drawBits(g: Ctx) { const { accent, ink, paper } = this.l.colors; for (const b of this.bits) { if (b.age < 0) continue; const u = b.age / b.life, r = b.r * Math.min(1, u * 7) * (1 - u * u); g.save(); g.translate(b.x, b.y); g.rotate(b.rot); if (b.kind === 0) { poly(g, box(r * 2, r * 2, r * .6)); g.fillStyle = accent; g.fill(); } else if (b.kind === 1) { line(g, this.onDark && this.view === 'eyes' ? paper : ink, r * .6, -r, 0, r, 0); line(g, this.onDark && this.view === 'eyes' ? paper : ink, r * .6, 0, -r, 0, r); } else { g.fillStyle = accent; g.beginPath(); g.arc(0, 0, r * .7, 0, 7); g.fill(); } g.restore(); } }
  private drawZ(g: Ctx, x: number, y: number, k: number) { if (this.zz < .05) return; for (let i = 0; i < 3; i++) { const u = (this.t * .22 + i / 3) % 1, s = (12 + u * 20) * k, X = x + (u * 90 + Math.sin(u * 6) * 8) * k, Y = y - u * 130 * k; const m = this.view === 'eyes' ? 1 : this.mir; g.globalAlpha = this.zz * Math.min(1, u * 5) * (1 - u); line(g, this.onDark ? this.l.colors.paper : this.l.colors.accent, 10 * k, X - s * m, Y - s, X + s * m, Y - s, X - s * m, Y + s, X + s * m, Y + s); } g.globalAlpha = 1; }
}
