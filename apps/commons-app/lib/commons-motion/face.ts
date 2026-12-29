import { Springs, approach, mix } from './springs';
import { gloss, light } from './clay';
import { box, curve, even, poly, ribbon, soften, trace, type Ctx, type Pt } from './geo';

/** Shapes an eye can take. All of them share one layout, so any shape can turn into any other at any moment. */
export type EyeShape = 'pill' | 'bean' | 'square' | 'oval' | 'round' | 'arch' | 'closed' | 'flat' | 'heart' | 'star' | 'spark' | 'cross' | 'swirl' | 'tick' | 'half'
  | 'lens' | 'lines' | 'page' | 'less' | 'more' | 'play' | 'reel' | 'picture' | 'brush' | 'pad' | 'buttons' | 'bars' | 'nut' | 'note' | 'link' | 'pencil';

const N = 96, H = 40;
const ellipse = (rx: number, ry: number, e = 2, n = 60, x = 0, y = 0): Pt[] => Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832, c = Math.cos(a), s = Math.sin(a); return [x + Math.sign(c) * Math.abs(c) ** (2 / e) * rx, y + Math.sign(s) * Math.abs(s) ** (2 / e) * ry]; });
const stroke = (w: number, ...q: Pt[]) => ribbon(q.length > 2 ? curve(q.map(p => [...p, w]), 8) : q.map(p => [...p, w]));
/** A line with one corner: sharp inside, round outside. */
const bent = (w: number, A: Pt, B: Pt, C: Pt): Pt[] => {
  const r = w / 2, ang = (p: Pt, q: Pt) => Math.atan2(q[1] - p[1], q[0] - p[0]), a = ang(A, B), c = ang(B, C), side = Math.sin(c - a) > 0 ? 1 : -1;
  const arc = (p: Pt, t0: number, t1: number): Pt[] => Array.from({ length: 13 }, (_, i) => { const t = t0 + (t1 - t0) * i / 12; return [p[0] + Math.cos(t) * r, p[1] + Math.sin(t) * r]; }), q = -side * Math.PI / 2; let d = c - a; while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832;
  const h = r / Math.cos(d / 2), m = a + d / 2, inner: Pt = [B[0] - Math.sin(m) * h * side, B[1] + Math.cos(m) * h * side];
  return [...arc(B, a + q, a + d + q), ...arc(C, c + q, c + q + side * Math.PI), inner, ...arc(A, a - q, a - q + side * Math.PI)];
};
const heart = (): Pt[] => Array.from({ length: 80 }, (_, i) => { const t = i / 80 * 6.2832; return [Math.sin(t) ** 3 * 56, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 3.5 - 4]; });
const starry = (n: number, R: number, r: number): Pt[] => curve(Array.from({ length: n * 2 }, (_, i) => { const a = i * Math.PI / n, q = i % 2 ? r : R; return [Math.sin(a) * q, -Math.cos(a) * q]; }).flatMap((p, i, all) => { const b = all[(i + 1) % all.length]; return [p, [p[0] + (b[0] - p[0]) * .3, p[1] + (b[1] - p[1]) * .3], [p[0] + (b[0] - p[0]) * .7, p[1] + (b[1] - p[1]) * .7]] as Pt[]; }), 3, true) as Pt[];
const spiral = () => ribbon(Array.from({ length: 60 }, (_, i) => { const a = i / 59 * 14.5, r = 6 + i / 59 * 44; return [Math.cos(a) * r, Math.sin(a) * r, 13]; }));
const lens = (): Pt[] => { const o: Pt[] = []; for (let i = 0; i <= 50; i++) { const a = .785 + .2 + i / 50 * (6.2832 - .4); o.push([-10 + Math.cos(a) * 44, -10 + Math.sin(a) * 44]); } o.push([54, 42], [54, 52], [48, 58], [40, 58]); return o; };
const plus: Pt[] = [[-17, -52], [17, -52], [17, -17], [52, -17], [52, 17], [17, 17], [17, 52], [-17, 52], [-17, 17], [-52, 17], [-52, -17], [-17, -17]];
const stairs: Pt[] = [[-54, 6], [-28, 6], [-28, 40], [-13, 40], [-13, -20], [13, -20], [13, 40], [28, 40], [28, -56], [54, -56], [54, 56], [-54, 56]];
const text: Pt[] = [[-26, -32], [26, -32], [26, -20], [-20, -20], [-20, -6], [18, -6], [18, 6], [-20, 6], [-20, 20], [26, 20], [26, 32], [-26, 32]];
const hexa: Pt[] = Array.from({ length: 6 }, (_, i) => [Math.cos(i * 1.0472) * 56, Math.sin(i * 1.0472) * 56]);
const brushy: Pt[] = [[44, -58], [56, -46], [2, 22], [-2, 40], [-22, 54], [-52, 54], [-38, 40], [-34, 20], [-16, 6]];
const pencil: Pt[] = [[34, -58], [56, -36], [-26, 46], [-54, 54], [-46, 26]];
const SHAPES: Record<EyeShape, { o: Pt[]; h?: Pt[] }> = {
  oval: { o: ellipse(29, 61, 2.25) }, round: { o: ellipse(43, 47) }, half: { o: ellipse(31, 36, 2.4) }, bean: { o: ellipse(39, 48, 2.1) }, square: { o: box(94, 94, 12) }, pill: { o: box(64, 122, 32) },
  arch: { o: stroke(21, [-39, 22], [-29, -8], [0, -22], [29, -8], [39, 22]) }, closed: { o: stroke(19, [-38, -8], [-24, 10], [0, 17], [24, 10], [38, -8]) }, flat: { o: stroke(17, [-36, 6], [0, 9], [36, 6]) },
  heart: { o: heart() }, star: { o: starry(5, 62, 30) }, spark: { o: starry(4, 66, 20) },
  cross: { o: (() => { const c = Math.SQRT1_2; return plus.map(([x, y]) => { const f = 1.05, u = Math.abs(x) === 17 ? x * .62 : x, v = Math.abs(y) === 17 ? y * .62 : y; return [(u - v) * c * f, (u + v) * c * f] as Pt; }); })() },
  swirl: { o: spiral() }, tick: { o: bent(23, [-44, 4], [-14, 36], [44, -34]) },
  lens: { o: lens(), h: ellipse(25, 25, 2, 40, -10, -10) }, page: { o: box(78, 104, 14), h: text }, lines: { o: box(78, 104, 14), h: text },
  less: { o: bent(22, [26, -46], [-26, 0], [26, 46]) }, more: { o: bent(22, [-26, -46], [26, 0], [-26, 46]) },
  play: { o: curve([[-34, -50], [-40, -44], [-40, 44], [-34, 50], [-26, 49], [46, 6], [48, 0], [46, -6], [-26, -49]], 4, true) as Pt[] }, reel: { o: ellipse(52, 52), h: ellipse(19, 19, 2, 40) },
  picture: { o: box(112, 88, 16), h: [[-40, 28], [-14, -8], [4, 14], [18, 0], [40, 28]] }, brush: { o: curve(brushy, 4, true) as Pt[] },
  pad: { o: plus }, buttons: { o: ellipse(48, 48), h: ellipse(22, 22, 2, 40) }, bars: { o: stairs }, nut: { o: hexa, h: ellipse(24, 24, 2, 40) },
  note: { o: [[4, -58], [18, -58], [25, -40], [46, -26], [46, -8], [18, -20], [18, 42], ...Array.from({ length: 24 }, (_, i) => { const a = i / 23 * 5.1; return [-7 + Math.cos(a) * 25, 42 + Math.sin(a) * 19] as Pt; }), [4, 24]] },
  link: { o: [...box(112, 84, 26).map(p => [p[0], p[1] - 8] as Pt)].flatMap((p, i, q) => i === 38 ? [[6, 34], [-14, 58], [-20, 34]] as Pt[] : [p]), h: box(60, 14, 7).map(p => [p[0], p[1] - 8] as Pt) }, pencil: { o: pencil },
};
const READY = Object.fromEntries(Object.entries(SHAPES).map(([k, s]) => { const o = even(s.o, N), h = s.h ? even(s.h, H) : Array.from({ length: H }, () => [0, 0] as Pt); return [k, [...o, ...h].flat()]; })) as Record<EyeShape, number[]>;

/** mouth: half width, sag of the top lip, sag of the bottom lip, x, y, line width. brow: inner height, outer height, inner reach, line width. Heights are from the middle of the eye, up is negative. */
export interface Expression { L: EyeShape; R?: EyeShape; eye?: [number, number]; eyeR?: [number, number]; mouth?: [number, number, number, number?, number?, number?]; brow?: [number, number, number?, number?]; browR?: [number, number, number?, number?]; tongue?: number }
const E = <T extends Record<string, Expression>>(x: T) => x;
export const EXPRESSIONS = E({
  neutral: { L: 'oval' },
  content: { L: 'arch', mouth: [51, 46, 46] },
  laugh: { L: 'arch', mouth: [56, 6, 66, 0, -4], tongue: 1 },
  love: { L: 'heart', mouth: [44, 38, 38] },
  starry: { L: 'star', mouth: [50, 4, 56, 0, 4], tongue: 1 },
  idea: { L: 'oval', eye: [1.12, 1.1], mouth: [46, 6, 44, 0, 6], brow: [-96, -92, 34, 13], tongue: 1 },
  wow: { L: 'round', eye: [1.1, 1.18], mouth: [23, -24, 30, 0, 22] },
  curious: { L: 'oval', R: 'oval', eye: [.98, .9], eyeR: [1.12, 1.12], mouth: [30, 20, 20, 12, 14], browR: [-92, -88, 34, 13] },
  silly: { L: 'arch', R: 'round', mouth: [44, 4, 52, 0, 4], tongue: 1.5 },
  surprised: { L: 'round', eye: [.8, .9], mouth: [15, -16, 18, 0, 24], brow: [-88, -80, 32, 13] },
  worried: { L: 'oval', eye: [.95, .88], mouth: [32, -14, -14, 0, 40], brow: [-90, -62, 34, 13] },
  sad: { L: 'oval', eye: [.95, .8], mouth: [38, -26, -26, 0, 48], brow: [-88, -52, 36, 13] },
  dizzy: { L: 'swirl', mouth: [34, 0, 0, 0, 26] },
  grumpy: { L: 'oval', mouth: [36, -18, -18, 0, 46], brow: [-6, -44, 62, 13] },
  annoyed: { L: 'oval', mouth: [36, -3, -3, 4, 30], brow: [-18, -20, 40, 13] },
  alert: { L: 'round', eye: [.92, 1.12], mouth: [26, -2, -2, 0, 30], brow: [-92, -92, 36, 13] },
  calm: { L: 'closed', mouth: [40, 32, 32] },
  asleep: { L: 'closed', mouth: [18, 12, 12, 0, 22] },
  thinking: { L: 'oval', R: 'half', eye: [1, .95], mouth: [24, 3, 3, 26, 26], browR: [-44, -56, 42, 13] },
  focused: { L: 'half', eye: [1, 1.12], mouth: [30, 22, 22, 0, 10] },
  asking: { L: 'oval', eye: [1.1, 1.08], mouth: [30, 20, 20, 0, 12], brow: [-96, -88, 34, 13] },
  ticks: { L: 'tick', mouth: [51, 48, 48] },
  oops: { L: 'cross', mouth: [32, -14, -14, 0, 40] },
  // eyes for each kind of work
  search: { L: 'lens', mouth: [36, 26, 26] }, read: { L: 'page', R: 'lines', mouth: [30, 20, 20] }, write: { L: 'pencil', R: 'lines', mouth: [36, 26, 26] },
  code: { L: 'less', R: 'more', mouth: [36, 26, 26] }, image: { L: 'picture', R: 'brush', mouth: [44, 36, 36] }, video: { L: 'play', R: 'reel', mouth: [44, 36, 36] },
  game: { L: 'pad', R: 'buttons', mouth: [44, 36, 36] }, data: { L: 'bars', mouth: [36, 26, 26] }, fix: { L: 'nut', mouth: [36, 26, 26] },
  check: { L: 'lens', R: 'tick', mouth: [36, 26, 26] }, music: { L: 'note', mouth: [44, 36, 36] }, team: { L: 'link', mouth: [44, 36, 36] },
});
export type ExpressionName = keyof typeof EXPRESSIONS;

/** How a look changes the face it starts from. */
export type FaceName = 'sweet' | 'sly' | 'bolt' | 'cool' | 'square' | 'singer' | 'clever';
export interface FaceBase {
  eye: [number, number]; y: number; mouth: number[]; brow: number[] | null;
  /** The shape of the open eye, how far apart the eyes are, and how big the other eye shapes are. */ shape?: EyeShape; apart?: number; fit?: number;
  /** Size, height and line width of the mouth in every other expression. */ k?: number; my?: number; lw?: number;
  /** A white dot in the eye, little marks under the eyes, teeth, and short fat brows. */ glint?: 'dot' | 'corner'; cheeks?: boolean; teeth?: 'gap' | 'top'; dots?: boolean; /** lens: a wide tongue that fills the bottom of the mouth. */ tongue?: 'lens'; /** No tongue while the face is at rest. */ bare?: boolean; /** The mouth never sits lower than this. */ cap?: number;
}
export const FACES: Record<FaceName, FaceBase> = {
  sweet: { eye: [1, 1], y: 0, mouth: [51, 48, 48, 0, 0, 21], brow: null },
  sly: { eye: [1.12, 1.2], y: 14, mouth: [37, 22, 22, 0, 70, 14], brow: [6, -48, 72, 12] },
  bolt: { eye: [1, 1], y: 0, mouth: [92, 16, 96, 0, 62, 26], brow: null, shape: 'bean', apart: 1.07, fit: 1.1, k: 1.15, my: 52, lw: 22, glint: 'dot', cheeks: true, teeth: 'gap', bare: true },
  cool: { cap: 100, eye: [1.1, .94], y: 0, mouth: [134, 0, 108, 0, 101, 7], brow: null, apart: 1.22, fit: 1.04, k: 1.2, my: 106, lw: 22, teeth: 'top', bare: true },
  square: { eye: [1, 1], y: 0, mouth: [66, 23, 23, 0, 40, 20], brow: null, shape: 'square', apart: 1.065, my: 26, lw: 20, glint: 'corner' },
  singer: { eye: [1, 1], y: 0, mouth: [150, 34, 122, 0, 80, 40], brow: null, shape: 'pill', apart: .82, fit: .9, k: 1.2, my: 70, lw: 22, dots: true, tongue: 'lens' },
  clever: { eye: [.44, .4], y: 0, mouth: [58, 2, 62, 0, 74, 10], brow: null, apart: .975, fit: .78, k: .95, my: 78, lw: 21, teeth: 'top', bare: true },
};
const EL = [-132, 2], ER = [146, 5], ML = [8, 2], HIDE = [-150, -150, 34, 0], PER = (N + H) * 2;
/** Slots after the two eyes: sizes, brows, mouth, tongue. */
const S0 = PER * 2, SIZE = S0 + 4 + 8 + 6 + 1;

export interface FaceNow { blink: number; wink: number; gx: number; gy: number; open: number; wide: number; round: number; mouthShow: number }
/** Every point of the face, each on its own spring. */
export class Face {
  v = new Springs(new Float32Array(SIZE)); name: ExpressionName = 'neutral'; base: FaceBase = FACES.sweet; /** 1 while the eyes are the plain open ones. */ plain = 1; talk = 0; /** The colour of the dot in the eye, and how far the mouth moves down to clear a pair of glasses in the eyes view. */ glint = '#fff'; drop = 0;
  constructor() { this.to('neutral'); this.v.snap(); }
  to(n: ExpressionName) {
    this.name = n; const e: Expression = EXPRESSIONS[n], b = this.base, t = this.v.to, own = n === 'neutral';
    const form = (s: EyeShape) => READY[(s === 'oval' || s === 'half' && b.shape === 'square') && b.shape ? b.shape : s], fit = b.fit ?? 1; t.set(form(e.L), 0); t.set(form(e.R ?? e.L), PER); const ey = e.eye ?? [1, 1], er = e.eyeR ?? ey, plainEye = (s: EyeShape) => s === 'oval' || (s === 'half' && !b.shape) ? b.eye : s === 'half' && b.shape === 'square' ? [.84, .72] : [fit, fit], a = plainEye(e.L), c = plainEye(e.R ?? e.L);
    t.set([ey[0] * a[0], ey[1] * a[1], er[0] * c[0], er[1] * c[1]], S0);
    const br = (q?: readonly (number | undefined)[]): (number | undefined)[] | null => q ? [q[0], q[1], q[2] ?? 34, q[3] ?? 13] : null, sly = b.brow && (own || (e.L === 'half' && !e.brow) || n === 'curious' || n === 'thinking') ? b.brow : null;
    t.set((br(e.brow) ?? sly ?? HIDE) as number[], S0 + 4); t.set((br(e.browR) ?? br(e.brow) ?? sly ?? HIDE) as number[], S0 + 8);
    const m = own ? b.mouth : (() => { const q = e.mouth ?? [51, 48, 48], k = b.k ?? (b.brow ? .8 : 1); return [q[0] * k, q[1] * k, q[2] * k, q[3] ?? 0, Math.min(b.cap ?? 999, (q[4] ?? 0) + (b.my ?? (b.brow ? 44 : 0))), q[5] ?? b.lw ?? (b.brow ? 16 : 21)]; })();
    t.set(m, S0 + 12); t[S0 + 18] = e.tongue ?? 0;
  }
  step(dt: number, talking = false) { this.v.step(dt, 300, 32); this.plain = approach(this.plain, EXPRESSIONS[this.name].L === 'oval' && this.name === 'neutral' ? 1 : 0, 16, dt); this.talk = approach(this.talk, talking ? 1 : 0, 12, dt); }
  /** P puts a point of the flat face on the screen. mid: distance from the centre line to each eye in the flat views. */
  draw(g: Ctx, P: (x: number, y: number) => Pt, scale: number, f: FaceNow, ink: string, accent: string, flat = 0, shiny = true, turn = 1, mir = 1, lens: string | null = null) {
    const B = this.base, ap = B.apart ?? 1, x = this.v.x, map = (X: number, Y: number) => P(X, Y), oy = this.base.y;
    for (let k = 0; k < 2; k++) {
      const n = mir < 0 ? 1 - k : k, c = flat ? [k ? flat : -flat, 0] : [mix(k ? 139 : -139, (k ? ER : EL)[0], turn) * ap, mix(3.5, (k ? ER : EL)[1], turn)], o = n * PER, sx = x[S0 + n * 2], shut = Math.max(f.blink, n ? 0 : f.wink), sy = x[S0 + n * 2 + 1] * (1 - shut * .9), cx = c[0] + f.gx * 24, cy = c[1] + oy * (flat ? 0 : 1) + f.gy * 20 + shut * 8;
      const sp = 1 + shut * .22, pt = (i: number) => map(cx + x[o + i * 2] * sx * sp * mir, cy + x[o + i * 2 + 1] * sy);
      const b = S0 + 4 + n * 4, side = k ? -1 : 1, th = x[b + 3], xo = -38 * side, xi = x[b + 2] * side, yo = lens && x[b + 1] > -110 ? Math.max(-60, x[b + 1] * .74) : x[b + 1], yi = lens && x[b + 1] > -110 ? Math.max(-60, x[b] * .74) : x[b], tilt = (yi - yo) / (xi - xo), lineY = (X: number) => yo + (X - xo) * tilt;
      const eyeInk = lens ?? ink; g.save(); if (lens) g.globalAlpha *= 1 - this.plain; if (yo > -110) { g.beginPath(); trace(g, [map(cx - 110, cy + lineY(-110)), map(cx + 110, cy + lineY(110)), map(cx + 110, cy + 150), map(cx - 110, cy + 150)]); g.clip(); }
      g.beginPath(); trace(g, Array.from({ length: N }, (_, i) => pt(i))); trace(g, Array.from({ length: H }, (_, i) => pt(N + i))); const e0 = map(cx - 34 * mir, cy - 66 * sy), e1 = map(cx + 26 * mir, cy + 60 * sy); g.fillStyle = shiny && !lens && sy > .3 ? gloss(g, eyeInk, e0[0], e0[1], e1[0], e1[1], .26, .4) : eyeInk; g.fill('evenodd');
      if (B.glint && !lens && this.plain > .05 && sy > .4) { const [px, py] = map(cx - 11 * light.x, cy - 18 * sy); g.globalAlpha *= this.plain; g.fillStyle = this.glint; if (B.glint === 'corner') { const L = light.x, X = cx - 24 * L, Y = cy - 25 * sy, q = [[-13, -10], [14, -12], [12, 2], [3, 12], [-13, 13]].map(p => map(X + p[0] * L, Y + p[1] * sy)); poly(g, soften(q, 5 * scale)); g.fill(); } else { g.beginPath(); g.ellipse(px, py, 11.5 * scale, 13.5 * scale * Math.min(1, sy), 0, 0, 7); g.fill(); } } g.restore();
      if (B.cheeks) { g.strokeStyle = ink; g.lineCap = 'round'; g.lineWidth = 8 * scale; const at = cx - f.gx * 24 + (k ? 1 : -1) * 8, ay = cy - f.gy * 20 - shut * 8 + 70; for (let i = 0; i < 3; i++) { const X = at + (k ? 1 : -1) * (10 + i * 19); g.beginPath(); g.moveTo(...map(X + 3, ay - 5)); g.lineTo(...map(X - 3, ay + 5)); g.stroke(); } }
      if (B.dots) { const away = Math.max(0, 1 - x[b + 3] / 10); if (away > .05) { const [px, py] = map(cx - side * 4 - f.gx * 10, cy - (flat ? 106 : 108) - f.gy * 6 + shut * 6), [qx, qy] = map(cx - side * 4 + 20, cy - (flat ? 106 : 108) - side * 13); g.save(); g.translate(px, py); g.rotate(Math.atan2(qy - py, qx - px) * 1.3); g.fillStyle = ink; g.beginPath(); g.ellipse(0, 0, 31 * scale * away, 21 * scale * away, 0, 0, 7); g.fill(); g.restore(); } }
      if (th > .6) { const lift = shut * 6, a = map(cx + xo, cy + yo + lift), d = map(cx + xi, cy + yi + lift); g.strokeStyle = lens ?? ink; g.lineCap = 'round'; g.lineWidth = th * scale; g.beginPath(); g.moveTo(...a); g.lineTo(...d); g.stroke(); }
    }
    // the mouth: one line that opens into a shape
    const m = S0 + 12, show = f.mouthShow; if (show < .02) return;
    const op = f.open, big = flat ? Math.min(.84, (this.drop ? 88 : 52) / Math.max(1, x[m])) : 1, up0 = x[m + 1], rest = 1 - this.talk * .62, lo0 = up0 + (x[m + 2] - up0) * rest, gap = Math.max(0, lo0 - up0), w = x[m] * big * (1 + (.12 * f.wide - .4 * f.round) * Math.min(1, op * 1.6)), top = up0 + (Math.min(up0, 6) - f.round * 16 - up0) * Math.min(1, op * 1.5), low = lo0 + (Math.max(top + gap, Math.max(18, Math.min(lo0, 34)) + op * 34 * (1 - f.wide * .25)) - lo0) * Math.min(1, op * 2.2);
    const mx = (flat ? 0 : ML[0] * turn) + x[m + 3] * mir + f.gx * 18, my = ML[1] + (flat && B.my !== undefined ? (x[m + 4] - B.my) * .6 + 12 + this.drop : x[m + 4]) + f.gy * 16, q: Pt[] = [], n = 26;
    const wob = this.name === 'worried' || this.name === 'dizzy' ? 5 : 0;
    const lip = (t: number, s: number) => map(mx - Math.cos(t * Math.PI) * w * show, my + (Math.sin(t * Math.PI) * s + Math.sin(t * 12.5) * wob * (1 - op)) * big * show);
    for (let i = 0; i <= n; i++) q.push(lip(i / n, top)); for (let i = n; i >= 0; i--) q.push(lip(i / n, low));
    poly(g, q); g.fillStyle = g.strokeStyle = ink; g.lineWidth = x[m + 5] * scale * show; g.lineJoin = 'round'; if (low - top > 3) g.fill(); g.stroke();
    const calmly = B.bare ? 1 - this.plain * (1 - this.talk) : 1, gapY = low - top;
    if (gapY > 26 && calmly > .05) { const k = Math.min(1, (gapY - 26) / 22) * scale * calmly; g.save(); poly(g, q); g.clip(); g.fillStyle = accent; g.beginPath();
      if (B.tongue === 'lens' && gapY > 50) { const z: Pt[] = [], u = Math.min(1, (gapY - 50) / 30); for (let i = 0; i <= 12; i++) { const t = .2 + .56 * i / 12; z.push(lip(t, low + 9)); } const a = z[0], b = z[12], [ox, oy] = map(0, 0), [dx, dy] = map(0, -34 * u); g.moveTo(...a); for (const p of z) g.lineTo(...p); g.quadraticCurveTo((a[0] + b[0]) / 2 + (dx - ox) * 2.1, (a[1] + b[1]) / 2 + (dy - oy) * 2.1, ...a); g.fill(); }
      else { const [tx, ty] = map(mx, my + low * 1.02 * big); g.ellipse(tx, ty, w * .58 * scale, 19 * k * (1 + x[S0 + 18] * .25), 0, 0, 7); g.fill(); } g.restore(); }
    if (B.teeth && gapY > 26) { const gap2 = B.teeth === 'gap', d = Math.min(gap2 ? 34 : 27, gapY * .36), [ox, oy] = map(0, 0), a: Pt[] = [], z: Pt[] = [], t0 = gap2 ? .23 : .17, t1 = gap2 ? .8 : .83, off = map(0, (B.teeth === 'top' ? 7 : 1) * big); for (let i = 0; i <= 16; i++) { const u = i / 16, p = lip(t0 + (t1 - t0) * u, top), e = gap2 ? Math.min(1, u * 5, (1 - u) * 5) ** .6 : Math.sin(Math.PI * u) ** .7, [dx, dy] = map(0, d * big * e); const P0: Pt = [p[0] + off[0] - ox, p[1] + off[1] - oy]; a.push(P0); z.push([P0[0] + dx - ox, P0[1] + dy - oy]); }
      g.save(); poly(g, q); g.clip(); poly(g, [...a, ...z.reverse()]); g.fillStyle = '#fff'; g.fill(); if (gap2) { const p = lip(.67, top), [dx, dy] = map(4, d * big); g.lineWidth = 8 * scale; g.lineCap = 'butt'; g.beginPath(); g.moveTo(p[0] - (dx - ox) * .2, p[1] - (dy - oy) * .2); g.lineTo(p[0] + (dx - ox) * 1.1, p[1] + (dy - oy) * 1.1); g.stroke(); } g.restore(); }
  }
}
