import { clamp, mix } from './springs';
import { box, curve, hull, limb, poly, shrink, soften, ribbon, trace, type Ctx, type Pt } from './geo';
import { clay, gloss, light, streak, surface, tone } from './clay';
import { rig } from './cast';
import type { FullLook } from './look';

// Everything is in the units of the supplied drawings, 1254 by 1254. Left and right are as you see them on screen.

// ---- Head: a real box with depth, so it can turn ----------------------------------------------------------------------------
/** D is the depth of the drawn box. BACK is where our box ends: much closer to the face than in the drawings, so the head stays compact. */
const W = 504, H = 403.4, D = 561, BACK = 84, CAM = 1985.5, CX = 679.9, CY = 477.9, NECK: Pt = [628, 690];
export const REST = { yaw: -0.359, pitch: 0.072, roll: -0.014 };
export interface HeadAt { x: number; y: number; yaw: number; pitch: number; roll: number }
export interface HeadView { P: (x: number, y: number, z: number) => Pt; edge: Pt[]; front: Pt[]; /** The light area of the face. */ inner: Pt[]; scale: number }
interface Dims { w: number; h: number; back: number; cx: number; cy: number; neck: Pt; cube: boolean; side: 'ink' | 'hatch'; dark: boolean; dots: boolean; front: Pt[]; rear: Pt[]; face: (k: number) => Pt[] }
const dims = (w: number, h: number, back: number, r: number, cx: number, cy: number, neck: Pt, H0?: { side: 'ink' | 'hatch'; under: string; dots?: number }): Dims => ({ w, h, back, cx, cy, neck, cube: !!H0 && H0.under !== 'none', side: H0?.side ?? 'ink', dark: H0?.under === 'dark', dots: !!H0?.dots, front: box(w, h, r), rear: box(w, h - 4, Math.max(8, r - 12)), face: k => box(w - 36 * k, h - 36 * k, Math.max(6, r - 16)) });
const BASE = dims(W, H, BACK, 84, CX, CY, NECK), made = new Map<object, Dims>();
/** Measurements of the head in hand. */
export const headDims = (): Dims => { const b = rig.b; if (!b) return BASE; let d = made.get(b); if (!d) { const q = b.head; made.set(b, d = dims(q.w, q.h, q.back, q.r, q.cx, q.cy, q.neck, q)); } return d; };
/** How the head sits when nothing moves it. */
export const restOf = (turn: number) => { const r = rig.b?.rest; return r ? { yaw: r.yaw * turn, pitch: mix(r.front, r.pitch, turn), roll: r.roll * turn } : { yaw: REST.yaw * turn, pitch: REST.pitch, roll: REST.roll * turn }; };
export function headView(h: HeadAt): HeadView {
  const Q = headDims(), CX = Q.cx, CY = Q.cy, NECK = Q.neck;
  const cy = Math.cos(h.yaw), sy = Math.sin(h.yaw), cp = Math.cos(h.pitch), sp = Math.sin(h.pitch), r0 = rig.b ? rig.b.rest.roll : REST.roll, a = h.roll - r0, c0 = Math.cos(r0), s0 = Math.sin(r0), ca = Math.cos(a), sa = Math.sin(a);
  const P = (x: number, y: number, z: number): Pt => {
    const X = x * cy + z * sy, Z0 = -x * sy + z * cy, Y = y * cp - Z0 * sp, Z = y * sp + Z0 * cp, s = CAM / (CAM - Z), u = CX + (X * c0 - Y * s0) * s - NECK[0], v = CY + (X * s0 + Y * c0) * s - NECK[1];
    return [NECK[0] + u * ca - v * sa + h.x, NECK[1] + u * sa + v * ca + h.y];
  };
  const front = Q.front.map(p => P(p[0], p[1], D / 2)), back = Q.rear.map(p => P(p[0], p[1] - 2, Q.back));
  return { P, front, inner: Q.face(1).map(p => P(p[0], p[1], D / 2)), edge: hull([...front, ...back]), scale: CAM / (CAM - D / 2) };
}
/** Brings the head to the middle of the stage as the character turns to the front. */
export const headShift = (turn: number): Pt => { const b = rig.b; if (!b) return [-60 * (1 - turn), 0]; const q = b.head, r = b.rest.roll, x = q.cx - q.neck[0], y = q.cy - q.neck[1], c = Math.cos(-r), s = Math.sin(-r); return [(620 - (q.neck[0] + x * c - y * s)) * (1 - turn), (q.front - (q.neck[1] + x * s + y * c)) * (1 - turn)]; };
export function drawHead(g: Ctx, v: HeadView, l: FullLook, bars: number[] | null, glow: number) {
  const Q = headDims(), W = Q.w, H = Q.h, BACK = Q.back, { ink, paper, lights: accent, shade } = l.colors, k = l.line, front = v.front;
  const soft = l.finish === 'clay', [a, b, c] = [v.P(W / 2, -H / 2, D / 2), v.P(W / 2, H / 2, D / 2), v.P(W / 2, 0, BACK)];
  poly(g, v.edge); g.fillStyle = ink; g.fill();
  const m0 = (a[0] + b[0]) / 2, seen = Q === BASE ? clamp((Math.abs(c[0] - m0) - 8) / 26) : clamp((Math.abs(c[0] - m0) - (Q.cube ? 26 : 12)) / (Q.cube ? 40 : 22)); glow *= seen;
  if (soft && seen > 0) { g.save(); poly(g, v.edge); g.clip(); const m = (a[0] + b[0]) / 2, w = Math.max(24, Math.abs(c[0] - m)), s = c[0] > m ? 1 : -1; g.fillStyle = gloss(g, ink, m - s * w * .25, 0, m + s * w * 1.15, 0, .58, .3 * seen); const top = g.createLinearGradient(0, a[1], 0, b[1]); top.addColorStop(0, 'rgba(0,0,0,0)'); top.addColorStop(1, ink); g.fillRect(m - 600, a[1] - 400, 1200, b[1] - a[1] + 1000); g.globalAlpha = .75; g.fillStyle = top; g.fillRect(m - 600, a[1] - 400, 1200, b[1] - a[1] + 1000); g.restore(); }
  if (Q.side === 'hatch') sidePanel(g, v, l, Q, seen); else if (Q.dots && soft && seen > 0) { const m = c[0] > m0 ? 1 : -1; g.save(); g.globalAlpha = .55 * seen; for (const [z, y, n] of [[-60, -.42, 30], [60, -.5, 62], [40, 0, 54], [20, .42, 58], [10, .72, 34]]) { const p = v.P(m * W / 2, y * H / 2 + 12, z), q = v.P(m * W / 2, y * H / 2 - 14, z + n); poly(g, ribbon([[...p, 1], [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 2, 5], [...q, 1]])); g.fillStyle = tone(ink, .75); g.fill(); } g.restore(); }
  if (Q.cube) underside(g, v, l, Q);
  // little lights on the dark side: loudness while listening, progress while working
  if (bars && glow > .02) { const s = v.P(W / 2, 0, 0)[0] > v.P(0, 0, D / 2)[0] ? 1 : -1; g.save(); g.globalAlpha = glow; g.fillStyle = accent; bars.forEach((b, i) => { const z = 246 - i * Math.min(38, (246 - Q.back) / 4.4), hh = (13 + b * 62) * H / 403; poly(g, [v.P(s * W / 2, -hh, z), v.P(s * W / 2, -hh, z - 9), v.P(s * W / 2, hh, z - 9), v.P(s * W / 2, hh, z)]); g.lineJoin = 'round'; g.lineWidth = Math.min(7, Math.abs(v.P(s * W / 2, 0, z)[0] - v.P(s * W / 2, 0, z - 38)[0]) * .42); g.strokeStyle = accent; g.fill(); g.stroke(); }); g.restore(); }
  poly(g, front); g.fillStyle = ink; g.fill();
  const face = (dx: number, dy: number) => Q.face(k).map(p => v.P(p[0] + dx, p[1] + dy, D / 2)); const white = face(0, 0); poly(g, white);
  if (soft) { const p = v.P(-W / 2, -H / 2, D / 2), q = v.P(W / 2, H / 2, D / 2); surface(g, c => trace(c, white), paper, p, q, Q === BASE ? 1 : .8);
    const X = light.x, w2 = W / 2 - 18, h2 = H / 2 - 18; streak(g, curve([[-w2 + 25, -h2 + 128], [-w2 + 25, -h2 + 74], [-w2 + 37, -h2 + 43], [-w2 + 68, -h2 + 27], [-w2 + 128, -h2 + 24]].map(c => v.P(c[0] * X, c[1], D / 2)), 8), 7); }
  else { g.fillStyle = shade || paper; g.fill(); }
  if (shade && !soft) { g.save(); g.clip(); poly(g, face(-15, -17)); g.fillStyle = paper; g.fill(); g.restore(); }
}
/** A light side with pen hatching, for the drawings that have one. */
function sidePanel(g: Ctx, v: HeadView, l: FullLook, Q: Dims, seen: number) {
  if (seen < .05) return; const m = v.P(Q.w / 2, 0, Q.back)[0] > v.P(Q.w / 2, 0, D / 2)[0] ? 1 : -1, x = m * Q.w / 2, at = (z: number, y: number): Pt => v.P(x, y * Q.h / 2, D / 2 + (Q.back - D / 2) * z), w = LINE * l.line, deep = Q.back < -100, q = [at(0, -1), at(1, -1), at(1, 1), at(0, 1)], big = Math.abs(q[1][0] - q[0][0]); if (big < w * 2.2) return;
  const p = soften(shrink(q, [w * (deep ? 1.5 : 2.1), w * (deep ? 1.6 : .95), w * (deep ? 1.5 : 1.6), w * (deep ? .9 : .62)]), deep ? 34 : 12), ys = p.map(c => c[1]), xs = p.map(c => c[0]), base = tone(l.colors.paper, -.3), { ink } = l.colors; if (Math.max(...xs) - Math.min(...xs) < 13) return;
  g.save(); poly(g, v.edge); g.clip(); poly(g, p); const c = g.createLinearGradient(0, Math.min(...ys), 0, Math.max(...ys)); c.addColorStop(0, tone(l.colors.paper, deep ? -.14 : -.1)); c.addColorStop(1, tone(l.colors.paper, deep ? -.5 : -.28)); g.fillStyle = l.finish === 'clay' ? c : base; g.fill(); if (deep) { g.strokeStyle = l.colors.paper; g.lineWidth = 4; g.stroke(); }
  g.save(); g.clip(); const s = (z0: number, y0: number, z1: number, y1: number, t: number) => { const a = at(z0, y0), b = at(z1, y1); poly(g, ribbon([[...a, t * .3], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, t], [...b, t * .3]])); g.fillStyle = ink; g.fill(); };
  g.globalAlpha = Math.min(1, seen); if (deep) { for (let i = 0; i < 27; i++) { const y = .0 + i * .047, k = i % 4; s(.07 + k * .03, y + .36, .66 + ((i * 3) % 5) * .065, y - .28, 4.4); } for (let i = 0; i < 9; i++) s(.16 + i * .085, .3 + (i % 3) * .06, .26 + i * .085, .9, 3.4); } else for (let i = 0; i < 19; i++) { const y = -.92 + i * .105; s(.04, y + .2, .96, y - .16, 6); }
  g.restore(); g.restore();
}
/** The bottom of a cube, seen when the head leans back. */
function underside(g: Ctx, v: HeadView, l: FullLook, Q: Dims) {
  const x = Q.w / 2 - 4, y = Q.h / 2, q: Pt[] = [v.P(-x, y, D / 2), v.P(x, y, D / 2), v.P(x, y, Q.back), v.P(-x, y, Q.back)], drop = Math.max(q[2][1] - q[1][1], q[3][1] - q[0][1]); if (drop < 16) return; const { ink, paper } = l.colors, soft = l.finish === 'clay';
  g.save(); poly(g, v.edge); g.clip(); if (Q.dark) { poly(g, q); const c = g.createLinearGradient(0, q[0][1], 0, Math.max(q[2][1], q[3][1])); c.addColorStop(0, tone(ink, .16)); c.addColorStop(1, ink); g.fillStyle = soft ? c : ink; g.fill(); g.restore(); return; }
  const w = LINE * l.line, p = shrink(q, [w * .4, w * 1.05, w * 1.1, w * 1.05]); if (p[3][1] - p[0][1] < 3 && p[2][1] - p[1][1] < 3) { g.restore(); return; } poly(g, p); g.clip(); const c = g.createLinearGradient(0, q[0][1], 0, Math.max(q[2][1], q[3][1])); c.addColorStop(0, tone(paper, -.44)); c.addColorStop(1, tone(paper, -.16)); g.fillStyle = soft ? c : tone(paper, -.22); poly(g, p); g.fill();
  const at = (u: number, z: number): Pt => v.P(u * x, y, D / 2 + (Q.back - D / 2) * z), k = Math.min(1, (drop - 16) / 60); g.fillStyle = ink; g.globalAlpha = k; for (const [u, z, n] of [[-.86, .1, .2], [-.8, .12, .26], [-.72, .08, .22], [-.62, .1, .16], [-.12, .07, .1], [-.04, .06, .12], [.5, .2, .3], [.6, .24, .34], [.7, .3, .3], [.8, .42, .26], [.36, .1, .16]]) { const a = at(u, z), b = at(u + .06, z + n); poly(g, ribbon([[...a, 2], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 6], [...b, 2]])); g.fill(); } g.restore();
}
/** Rivets near the corners of the face, a big one and a small one each. */
export function drawBolts(g: Ctx, v: HeadView, l: FullLook) { const Q = headDims(), x = Q.w / 2 - 47, y = Q.h / 2 - 47; g.fillStyle = l.colors.ink; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (const [k, r] of [[0, 8], [1, 5.2]]) { const p = v.P(a * (x - k * 10), b * (y - k * 25), D / 2); g.beginPath(); g.arc(p[0], p[1], r * 1.12, 0, 7); g.fill(); } }

// ---- Parts on the head --------------------------------------------------------------------------------------------------------
const HORN = {
  L: { at: v3(-W / 2 + 84, -H / 2, D / 2 - 40), o: [[362, 300], [350, 215], [363, 168], [392, 134], [398, 168], [418, 206], [462, 262]] as Pt[] },
  R: { at: v3(W / 2 - 6, -H / 2, D / 2 - 100), o: [[768, 222], [808, 188], [830, 150], [838, 101], [867, 126], [884, 172], [879, 224], [858, 262], [818, 252]] as Pt[] },
};
function v3(x: number, y: number, z: number) { return [x, y, z] as const; }
const REST_VIEW = headView({ x: 0, y: 0, ...REST });
const LOCAL = (s: 'L' | 'R') => { const a = REST_VIEW.P(...HORN[s].at); return HORN[s].o.map(p => [p[0] - a[0], p[1] - a[1]] as Pt); };
const HL = LOCAL('L'), HR = LOCAL('R'), HM = [...HL].reverse().map(p => [-p[0], p[1]] as Pt), HR0: Pt[] = [...HM, [HM[6][0] + 4, HM[6][1] + 4], [HM[0][0], HM[0][1] + 8]];
/** turn: 1 three-quarter view, 0 seen from the front, where the right horn mirrors the left one. */
export function drawHorns(g: Ctx, v: HeadView, l: FullLook, roll: number, s: 'L' | 'R', turn = 1) {
  const Q = headDims(), fit = (a: readonly number[]) => [a[0] * Q.w / W, a[1] * Q.h / H, a[2]] as const, L = fit(HORN.L.at), R = fit(HORN.R.at), b = s === 'L' ? v.P(...L) : v.P(mix(-L[0], R[0], turn), L[1], mix(L[2], R[2], turn)), o = s === 'L' ? HL : HR.map((p, i) => [mix(HR0[i][0], p[0], turn), mix(HR0[i][1], p[1], turn)] as Pt), q = [...curve(o.slice(0, 4), 16), ...curve(o.slice(3), 16).slice(1)];
  g.save(); g.translate(b[0], b[1]); g.rotate(roll); poly(g, q); if (l.finish === 'clay') { surface(g, c => trace(c, q), l.colors.horns, [-50, -140], [45, 20], .55); poly(g, q); } else { g.fillStyle = l.colors.horns; g.fill(); } g.strokeStyle = l.colors.ink; g.lineWidth = LINE * l.line; g.lineJoin = g.lineCap = 'round'; if (s === 'L') poly(g, q, false); g.stroke(); g.restore();
}
export function drawHalo(g: Ctx, x: number, y: number, rot: number, l: FullLook) {
  g.save(); g.translate(x, y); g.rotate(rot); g.beginPath(); g.ellipse(0, 0, 182, 47, 0, 0, 7); g.ellipse(0, 1, 157, 30, 0, 0, 7); g.fillStyle = l.finish === 'clay' ? gloss(g, l.colors.ink, -182, -47, 182, 47, .3, .42) : l.colors.ink; g.fill('evenodd');
  if (l.colors.halo !== l.colors.ink) { g.beginPath(); g.ellipse(0, .5, 169.5, 38.5, 0, 0, 7); g.strokeStyle = l.colors.halo; g.lineWidth = 9; g.stroke(); } g.restore();
}

// ---- Wings and tail -------------------------------------------------------------------------------------------------------------
// Traced from the drawings: [x, y, pen width]. The widths taper to nothing inside each feather.
const FEATHERS: number[][][] = [
  [[382, 552, 16], [345, 536, 16], [300, 520, 16], [255, 504, 16], [215, 485, 16], [180, 462, 16], [152, 436, 16], [130, 411, 16], [109, 403, 16], [91, 414, 16], [85, 440, 16], [92, 470, 16], [109, 502, 19], [135, 530, 17], [166, 550, 9], [203, 564, 0]],
  [[116, 511, 15], [98, 512, 16], [89, 527, 16], [95, 553, 16], [112, 584, 16], [136, 609, 17], [165, 624, 13], [192, 631, 7], [220, 634, 0]],
  [[146, 613, 15], [131, 618, 16], [130, 634, 16], [143, 656, 16], [166, 677, 16], [193, 691, 16], [220, 696, 11], [245, 695, 5], [265, 692, 0]],
  [[204, 696, 15], [191, 703, 16], [194, 719, 16], [212, 736, 16], [240, 746, 16], [267, 747, 16], [294, 741, 10], [324, 727, 0]],
  [[271, 746, 15], [272, 760, 16], [287, 773, 16], [318, 779, 15], [342, 774, 11], [362, 764, 6], [380, 751, 0]],
  [[340, 776, 14], [355, 784, 14], [376, 782, 14], [404, 762, 14], [436, 730, 14]],
];
const FEATHER_FILL: Pt[] = [...curve(FEATHERS[0].slice(0, 13), 10), ...curve(FEATHERS[1].slice(1, 6), 10), ...curve(FEATHERS[2].slice(1, 6), 10), ...curve(FEATHERS[3].slice(1, 6), 10), ...curve(FEATHERS[4].slice(1, 4), 10), ...curve(FEATHERS[5], 10)].map(p => [p[0], p[1]] as Pt);
const F_LINES = FEATHERS.map(f => curve(f, 12));
/** The inner edge of the right wing, tucked behind the head. */
const FEATHER_FRONT: Pt[] = curve([[988, 505], [950, 522], [920, 548], [905, 585], [898, 630], [880, 668], [850, 706]], 12) as Pt[];
const BAT = {
  L: { fill: [...curve([[101, 797], [128, 746], [172, 700], [220, 668], [281, 634]], 12), ...curve([[281, 634], [297, 682], [330, 719], [372, 745], [440, 760], [505, 768]], 12), [505, 860], ...curve([[440, 856], [400, 842], [368, 820], [335, 800], [300, 791], [262, 804], [235, 832]], 12), ...curve([[235, 832], [224, 806], [200, 781], [163, 768], [130, 776], [101, 797]], 12)] as Pt[], rib: curve([[273, 646], [252, 706], [242, 762], [237, 815]], 12) },
  R: { fill: [...curve([[1154, 805], [1136, 762], [1104, 716], [1062, 678], [1015, 650]], 12), ...curve([[1015, 650], [985, 690], [945, 722], [903, 744], [850, 757], [745, 768]], 12), [745, 860], ...curve([[800, 856], [840, 850], [880, 832], [916, 808], [953, 796], [988, 808], [1014, 838]], 12), ...curve([[1014, 838], [1032, 812], [1060, 789], [1095, 779], [1126, 787], [1154, 805]], 12)] as Pt[], rib: curve([[1016, 660], [1023, 722], [1021, 780], [1014, 825]], 12) },
};
/** Turns a wing around its root. The far end moves a little later and a little more, so it bends instead of swinging like a board. */
const flap = (p: readonly number[], c: Pt, a: number, late: number, m: boolean) => { const x = m ? 1266 - p[0] : p[0], dx = x - c[0], dy = p[1] - c[1], k = Math.min(1.2, Math.hypot(dx, dy) / 330), r = (a * (.55 + .45 * k) + (late - a) * k * k * .6) * (c[0] > 620 ? -1 : 1), co = Math.cos(r), si = Math.sin(r); return [c[0] + dx * co - dy * si, c[1] + dx * si + dy * co, p[2]]; };
export function drawWing(g: Ctx, s: 'L' | 'R', l: FullLook, a: number, late: number, turn = 1) {
  const { ink } = l.colors, R = s === 'R', wings = l.finish === 'clay' ? clay(g, l.colors.wings, R ? 900 : 90, 400, R ? 1120 : 380, 800, .1) : l.colors.wings, soft = (q: number[][]) => { if (l.finish === 'clay') surface(g, c => trace(c, q), l.colors.wings, [R ? 860 : 60, 420], [R ? 1180 : 400, 800], .62); }; g.lineJoin = g.lineCap = 'round';
  if (l.wings === 'feather') {
    if (R) g.translate(mix(-26, -44, turn), 0);
    const c: Pt = R ? [846, 640] : [420, 640], f = (p: readonly number[]) => flap(p, c, a, late, R);
    const whole = [...FEATHER_FILL.map(f), ...(R ? [...FEATHER_FRONT].reverse().slice(1, -1).map(p => flap(p, c, a, late, false)) : [])]; poly(g, whole); g.fillStyle = wings; g.fill(); soft(whole);
    for (const [i, q] of F_LINES.entries()) { let z = q.map(f); poly(g, ribbon(z.map(p => [p[0], p[1], p[2] * l.line * LINE / 16.5]))); g.fillStyle = ink; g.fill(); }
  } else {
    const c: Pt = R ? [mix(825, 860, turn), 780] : [415, 780], b = R ? { fill: BAT.R.fill.map((p, i) => [mix(1240 - BAT.L.fill[i][0], p[0], turn), mix(BAT.L.fill[i][1], p[1], turn)] as Pt), rib: BAT.R.rib.map((p, i) => [mix(1240 - BAT.L.rib[i][0], p[0], turn), mix(BAT.L.rib[i][1], p[1], turn)]) } : BAT.L, f = (p: readonly number[]) => flap(p, c, a, late, false);
    const skin = b.fill.map(f); poly(g, skin); g.fillStyle = wings; g.fill(); soft(skin); poly(g, skin); g.strokeStyle = ink; g.lineWidth = LINE * l.line; g.stroke(); poly(g, b.rib.map(f), false); g.lineWidth = 14 * l.line; g.stroke();
  }
}
const TAIL = curve([[748, 905], [768, 948], [800, 990], [846, 1016], [886, 1018], [928, 1000], [972, 954]], 12), TIP: Pt[] = [[960, 951], [926, 925], [972, 911], [1022, 905], [1013, 955], [995, 1001], [976, 969]];
/** sway: turn at the root. curl: extra turn that builds up along the tail. */
export function drawTail(g: Ctx, l: FullLook, sway: number, curl: number) {
  const c: Pt = [775, 960], f = (p: readonly number[]): number[] => { const dx = p[0] - c[0], dy = p[1] - c[1], k = Math.hypot(dx, dy) / 250, r = sway + curl * k, co = Math.cos(r), si = Math.sin(r); return [c[0] + dx * co - dy * si, c[1] + dx * si + dy * co]; }, w = 20 * l.line, col = l.finish === 'clay' ? clay(g, l.colors.tail, 820, 900, 960, 1050, .2) : l.colors.tail, q = TAIL.map(f);
  g.lineCap = 'butt'; g.lineJoin = 'round'; poly(g, q, false); g.strokeStyle = l.colors.ink; g.lineWidth = 35 + w; g.stroke(); poly(g, TIP.map(f)); g.fillStyle = col; g.lineWidth = w; g.fill(); g.stroke(); poly(g, q, false); g.strokeStyle = col; g.lineWidth = 35 - w; g.stroke();
  poly(g, [[960, 951], [976, 969], [995, 975], [970, 935]].map(f)); g.fill();
}

// ---- Arms: two bones of a fixed length ---------------------------------------------------------------------------------------------
export const BONE = 82;
const bone = () => rig.b?.arm.bone ?? BONE;
/** Where the arms join the body: up under the head, so the lines of a hanging arm run on behind it. In three-quarter view the left arm is the far one.
 *  lift: 0..1. As an arm goes up, its shoulder slides out until its inner edge lies exactly on the side line of the body and its top just under the head. There the arm can pass behind the body line without any line appearing or vanishing. Arms always stay behind the head, so nothing ever covers the face. */
export const shoulder = (s: 'L' | 'R', lift: number, turn: number): Pt => {
  const B = rig.b; if (!B) return softShoulder(s, lift, turn); const a = B.arm, w = ((620 - a.L[0]) + (a.R[0] - 620)) / 2, y = (a.L[1] + a.R[1]) / 2; return s === 'L' ? [mix(620 - w, a.L[0], turn), mix(y, a.L[1], turn)] : [mix(620 + w, a.R[0], turn), mix(y, a.R[1], turn)];
};
const softShoulder = (s: 'L' | 'R', lift: number, turn: number): Pt => s === 'L' ? [mix(490 - 50 * lift, 500, turn), mix(682 + 54 * lift, 706, turn)] : [mix(750, 760, turn) + (800 - mix(750, 760, turn)) * lift, 682 + 54 * lift];
/** Angle of the whole arm in degrees, the same for both sides: 90 hangs down, 0 points sideways, below 0 is raised. */
export const armAngle = (s: 'L' | 'R', S: Pt, h: Pt) => { const a = Math.atan2(h[1] - S[1], s === 'R' ? h[0] - S[0] : S[0] - h[0]) * 180 / Math.PI; return a < -100 ? a + 360 : a; };
/** The angle at which an arm changes from hanging to raised. */
export const RAISED = 14;
export const liftFor = (deg: number) => { const u = clamp((56 - deg) / (56 - RAISED - 4)); return u * u * (3 - 2 * u); };
/** One weight for every outer line, the head included. */
export const LINE = 21;
const OUT = { L: Math.PI - .55, R: .55 };
/** Shoulder and elbow angles that put the hand on a point. Out of reach, the arm points at it as far as it goes. It never grows. keep: the side the elbow bends to now (1 or -1), held until the other side is clearly better. */
export function reach(s: 'L' | 'R', S: Pt, p: Pt, keep = 0): Pt {
  const dx = p[0] - S[0], dy = p[1] - S[1], N = bone(), d = clamp(Math.hypot(dx, dy), N * (rig.b ? rig.b.torso ? .6 : .3 : .95), rig.b ? N * 1.955 : N * 2 - 1.5), b = Math.atan2(dy, dx), c = Math.acos(d / 2 / N), hi = rig.b ? clamp(-dy / N) : 0, o = s === 'R' ? mix(OUT.R, 1.05, hi) : Math.PI - mix(.55, 1.05, hi), up = (a: number) => Math.cos(a) * Math.cos(o) + Math.sin(a) * Math.sin(o), gain = up(b + c) - up(b - c), k = keep && gain * keep > -.5 ? keep : gain > 0 ? 1 : -1;
  let a = b + c * k; while (a - o > Math.PI) a -= 2 * Math.PI; while (a - o < -Math.PI) a += 2 * Math.PI; return [a, -2 * c * k];
}
export const hand = (S: Pt, a: number, e: number): Pt => [S[0] + (Math.cos(a) + Math.cos(a + e)) * bone(), S[1] + (Math.sin(a) + Math.sin(a + e)) * bone()];
/** The middle line of an arm: [x, y, radius], from the shoulder to the hand. */
export function armLine(s: 'L' | 'R', S: Pt, a: number, e: number, l: FullLook, turn: number): number[][] {
  const BONE = bone(), E: Pt = [S[0] + Math.cos(a) * BONE, S[1] + Math.sin(a) * BONE], h = hand(S, a, e), r = (s === 'L' ? mix(55, 50, turn) : 55) - LINE / 2 * l.line, q: Pt[] = [], k = rig.b ? mix(.8, .4, clamp((Math.abs(e) - .35) / 1.5)) : /* a long soft bow when the arm reaches, a clear elbow when it folds */ .72 + .22 * clamp((Math.abs(e) - .7) / 1.4);
  const A: Pt = [mix(E[0], S[0], k), mix(E[1], S[1], k)], B: Pt = [mix(E[0], h[0], k), mix(E[1], h[1], k)]; for (let i = 0; i < 4; i++) q.push([mix(S[0], A[0], i / 4), mix(S[1], A[1], i / 4)]);
  for (let i = 0; i <= 18; i++) { const t = i / 18, u = 1 - t; q.push([u * u * A[0] + 2 * u * t * E[0] + t * t * B[0], u * u * A[1] + 2 * u * t * E[1] + t * t * B[1]]); } for (let i = 1; i <= 5; i++) q.push([mix(B[0], h[0], i / 5), mix(B[1], h[1], i / 5)]);
  const n = q.length - 1; if (rig.b) return q.map(p => [p[0], p[1], rig.b!.arm.r]); return q.map((p, i) => [p[0], p[1], r - (1 - i / n) ** 2 * 7]);
}
export type Part = 'arm' | 'fist' | 'mitt' | 'skin';
/** The colour of a sleeve: the jacket for whoever wears one. */
const cloth = (l: FullLook) => l.build ? l.colors.jacket : l.colors.shirt;
/** arm: the whole arm with an even outline. fist: only the hand, to close it over a tool. mitt: a hand that comes round from behind the body. skin: the same hand without its outline. */
export function drawArm(g: Ctx, s: 'L' | 'R', S: Pt, a: number, e: number, l: FullLook, turn: number, part: Part = 'arm') {
  const { ink, shade } = l.colors, shirt = cloth(l), lw = LINE * l.line, full = armLine(s, S, a, e, l, turn), n = full.length - 1, i1 = part === 'arm' ? 0 : part === 'fist' ? n - 10 : n - 6, flesh = full.slice(i1);
  const pen = (i: number) => { const u = part === 'fist' ? clamp((i - i1) / (n - 3 - i1)) : 1; return lw * u - 1.6 * (1 - u); };
  if (part !== 'skin') { limb(g, full.map((p, i) => [p[0], p[1], p[2] + pen(i)]).slice(i1)); g.fillStyle = ink; g.fill(); } limb(g, flesh);
  if (l.finish === 'clay') {
    const line = ribbon(full.map(p => [p[0], p[1], p[2] * 2])), a0 = full[0], h = full[n], x0 = Math.min(a0[0], h[0]) - 40, x1 = Math.max(a0[0], h[0]) + 40, y0 = Math.min(a0[1], h[1]) - 40, y1 = Math.max(a0[1], h[1]) + 40;
    surface(g, c => trace(c, line), shirt, [x0, y0], [x1, y1], .72, c => limb(c, flesh, .5, false));
    if (part === 'arm') { const X = light.x, o = full[Math.ceil(n * .7)], sd = (o[1] - h[1]) * X + (h[0] - o[0]) * 1.2 > 0 ? -1 : 1, m = full.slice(Math.ceil(n * .5), n - 1).map((p, i, all) => { const u = all[Math.max(0, i - 1)], w = all[Math.min(all.length - 1, i + 1)], d = Math.hypot(w[0] - u[0], w[1] - u[1]) || 1; const nx = -(w[1] - u[1]) / d * sd, ny = (w[0] - u[0]) / d * sd; return [p[0] + nx * p[2] * .52, p[1] + ny * p[2] * .52]; }); streak(g, m, 5.5); }
  } else {
    g.fillStyle = shade || shirt; g.fill();
    if (shade) { g.save(); limb(g, flesh); g.clip(); limb(g, full.map(p => [p[0] - 5, p[1] - 16, p[2] - 1])); g.fillStyle = shirt; g.fill(); g.restore(); }
  }
}
/** The soft shadow a near arm throws on the body. Clip to the body first. */
export function drawArmShade(g: Ctx, s: 'L' | 'R', S: Pt, a: number, e: number, l: FullLook, turn: number) {
  const q = armLine(s, S, a, e, l, turn); g.save(); g.fillStyle = 'rgba(88,72,150,.026)'; for (let k = .5; k < 6; k += .5) { limb(g, q.map(p => [p[0] + (s === 'R' ? -2.6 : 2.6) * k, p[1] + 3.4 * k, p[2] + 7 + k * 2.6])); g.fill(); } g.restore();
}

// ---- Dungarees ------------------------------------------------------------------------------------------------------------------------
/** turn: 1 three-quarter view, 0 seen from the front. hip: how far the hips have shifted over the feet, which stay where they are. */
export interface BodyAt { hip: number; turn: number; x: number; y: number; lean: number; sink: number; stand: number; footL: Pt; footR: Pt }
// From the front the body is symmetrical around x = 620, so it can turn through to the other side without a jump.
const FRONT = (() => { const make = (a: Pt[]) => { const c = a[15], m = (p: Pt): Pt => [1240 - p[0], p[1]], w = 1240 - 2 * c[0]; return { a, b: [c, [c[0] + w / 3, c[1]] as Pt, [c[0] + w * 2 / 3, c[1]] as Pt, m(c), ...a.slice(0, 15).reverse().map(m)] }; };
  return { stand: make([[489, 672], [485, 715], [476, 752], [470, 780], [463, 830], [465, 880], [473, 930], [479, 978], [488, 1030], [497, 1066], [502, 1080], [540, 1079], [584, 1078], [597, 1072], [597, 1000], [597, 937]]), hover: make([[489, 672], [485, 715], [476, 752], [470, 780], [462, 830], [463, 885], [471, 945], [479, 995], [490, 1040], [510, 1062], [530, 1084], [566, 1082], [582, 1060], [597, 1036], [605, 985], [609, 926]]) }; })();
// Two drawings of the same trousers, point for point: hovering (angel, devil) and standing (skill auditor).
const LEGS = {
  hover: { a: [[482, 672], [477, 715], [470, 752], [464, 780], [457, 822], [459, 872], [481, 942], [504, 1000], [556, 1064], [611, 1065], [634, 1065], [650, 1052], [656, 1043], [636, 1003], [622, 966], [611, 917]], b: [[611, 917], [611, 917], [611, 917], [611, 917], [628, 985], [650, 1038], [676, 1062], [690, 1075], [706, 1080], [724, 1080], [766, 1080], [789, 1050], [788, 1002], [787, 940], [772, 880], [766, 800], [763, 760], [755, 715], [745, 672]] },
  stand: { a: [[482, 672], [477, 715], [470, 752], [464, 780], [458, 830], [464, 880], [474, 930], [482, 978], [496, 1030], [508, 1075], [540, 1078], [566, 1078], [594, 1076], [595, 1030], [595, 985], [595, 937]], b: [[595, 937], [612, 937], [630, 937], [648, 937], [660, 985], [672, 1032], [683, 1068], [686, 1078], [700, 1079], [735, 1079], [790, 1079], [788, 1072], [788, 1020], [787, 940], [774, 880], [767, 800], [763, 760], [755, 715], [745, 672]] },
} as const;
const beziers = (g: Ctx, q: Pt[], from: boolean) => { if (from) g.moveTo(...q[0]); else g.lineTo(...q[0]); let i = 1; for (; i + 2 < q.length; i += 3) g.bezierCurveTo(...q[i], ...q[i + 1], ...q[i + 2]); for (; i < q.length; i++) g.lineTo(...q[i]); };
/** The whole outline of the body as one shape. */
export const beziersTo = (g: Ctx, q: { left: Pt[]; right: Pt[] }) => { beziers(g, q.left, true); beziers(g, q.right, false); g.closePath(); };
/** Draws one side line of the body again, over an arm that comes from behind it, so the line is never broken. */
export function drawSide(g: Ctx, s: 'L' | 'R', b: BodyAt, l: FullLook) {
  const q = bodyPaths(b), [a, c] = sideTop(b, s); g.beginPath(); g.moveTo(...c); g.lineTo(...a); beziers(g, s === 'L' ? q.left : q.right, true); g.strokeStyle = l.colors.ink; g.lineWidth = LINE * l.line; g.lineJoin = 'round'; g.lineCap = 'butt'; g.stroke();
}
/** The top of a side line, and where it would run on to behind the head. */
export function sideTop(b: BodyAt, s: 'L' | 'R'): [Pt, Pt] { const q = bodyPaths(b), p = s === 'L' ? q.left : q.right, n = p.length, a = s === 'L' ? p[0] : p[n - 1], d = s === 'L' ? p[1] : p[n - 2], k = 110 / (d[1] - a[1] || 1); return [a, [a[0] + (a[0] - d[0]) * k, a[1] - 110]]; }
export const warp = (b: BodyAt, x: number, y: number): Pt => { const u = clamp((1050 - y) / 320), k = u * u * (3 - 2 * u); const h = clamp((1070 - y) / 170), m = h * h * (3 - 2 * h); return [x + b.x + b.lean * k + b.hip * m, y + b.y + b.sink * k]; };
export function bodyPaths(b: BodyAt): { left: Pt[]; right: Pt[] } {
  const put = (s: 'a' | 'b', f: Pt): Pt[] => LEGS.hover[s].map((h, i): Pt => { const t = LEGS.stand[s][i], h0 = FRONT.hover[s][i], t0 = FRONT.stand[s][i], x = mix(mix(h0[0], t0[0], b.stand), mix(h[0], t[0], b.stand), b.turn), y = mix(mix(h0[1], t0[1], b.stand), mix(h[1], t[1], b.stand), b.turn), k = clamp((y - 915) / 150), w = warp(b, x, y); return [w[0] + f[0] * k, w[1] + f[1] * k]; });
  return { left: put('a', b.footL), right: put('b', b.footR) };
}
export function drawBody(g: Ctx, b: BodyAt, l: FullLook) {
  const soft = l.finish === 'clay', { ink } = l.colors, shade = soft ? '' : l.colors.shade, shirt = soft ? clay(g, l.colors.shirt, 470 + b.x, 620, 790 + b.x, 860, .1) : l.colors.shirt, suit = soft ? clay(g, l.colors.suit, 470 + b.x, 690 + b.y, 800 + b.x, 1090 + b.y, .1) : l.colors.suit, { left, right } = bodyPaths(b), lw = LINE * l.line, thin = 14 * (l.line > 1 ? .85 : 1), w = (x: number, y: number, x0 = x) => warp(b, mix(x0, x, b.turn), y), T = b.turn;
  const whole = () => { g.beginPath(); beziers(g, left, true); beziers(g, right, false); g.closePath(); };
  const shine = () => { const X = light.x, q = X > 0 ? left : right, i = X > 0 ? 3 : q.length - 4, j = X > 0 ? 6 : q.length - 7, k = X > 0 ? 9 : q.length - 10; streak(g, curve([q[i], q[j], [(q[j][0] + q[k][0]) / 2, (q[j][1] + q[k][1]) / 2] as Pt].map((c, n) => [c[0] + 30 * X, c[1] + (n ? -10 : 34)]), 10), 6.5); };
  g.lineJoin = 'round'; g.lineCap = 'round'; whole(); g.fillStyle = suit; g.fill();
  if (shade) { g.save(); g.clip(); g.fillStyle = shade; poly(g, [w(748, 780), [752 + b.x, 1080 + b.y], [800 + b.x, 1080 + b.y], w(790, 780)]); g.fill(); poly(g, [[545 + b.x, 1080 + b.y], [558 + b.x, 940 + b.y], [610 + b.x, 940 + b.y], [610 + b.x, 1080 + b.y]]); g.fill(); g.restore(); }
  // shirt above the bib, with straps in the colour of the dungarees
  g.save(); whole(); g.clip(); g.fillStyle = shirt; poly(g, [w(440, 660), w(440, 771), w(703, 771, 790), w(703, 803, 790), w(800, 803), w(800, 660)]); g.fill(); g.fillStyle = suit; poly(g, [w(497, 660, 492), w(482, 771, 470), w(521, 771, 528), w(537, 690, 541), w(540, 660, 545)]); g.fill(); poly(g, [w(675, 660, 695), w(652, 771, 712), w(703, 771, 770), w(722, 690, 752), w(728, 660, 748)]); g.fill();
  if (shade) { g.fillStyle = shade; poly(g, [w(440, 660), w(440, 735), w(800, 735), w(800, 660)]); g.fill(); poly(g, [w(703, 700), w(703, 803), w(800, 803), w(800, 700)]); g.fill(); } g.restore();
  if (soft) { // the head throws a soft shadow on the chest
    g.save(); whole(); g.clip(); const d = g.createLinearGradient(0, 690 + b.y + b.sink, 0, 772 + b.y + b.sink); d.addColorStop(0, 'rgba(88,72,150,.42)'); d.addColorStop(1, 'rgba(88,72,150,0)'); g.fillStyle = d; g.fillRect(420, 640, 420, 160); g.restore(); surface(g, c => { beziers(c, left, true); beziers(c, right, false); c.closePath(); }, l.colors.suit, [470, 690], [800, 1090], .9, undefined, false); g.save(); whole(); g.clip(); shine(); g.restore(); }
  g.strokeStyle = ink; g.lineWidth = lw; g.beginPath(); beziers(g, left, true); g.stroke();
  // the leg in front
  const s0 = b.stand; g.beginPath(); beziers(g, right, true); g.closePath(); g.save(); g.clip(); g.fillStyle = suit; const cr = right[0], over = s0 < .5 && T > .3; if (!soft || over) g.fillRect(cr[0] - 60, cr[1] + 14, 300, 260); if (soft && over) { g.restore(); g.save(); g.beginPath(); g.rect(0, right[0][1] + 14, 1300, 400); g.clip(); surface(g, c => { beziers(c, right, true); c.closePath(); }, l.colors.suit, [600, 760], [800, 1090], .9, undefined, false); } if (shade) { g.fillStyle = shade; poly(g, [[752 + b.x, 900 + b.y], [752 + b.x, 1090 + b.y], [820 + b.x, 1090 + b.y], [800 + b.x, 900 + b.y]]); g.fill(); } g.restore();
  g.beginPath(); beziers(g, right, true); g.stroke();
  // the fold where the legs meet
  g.fillStyle = ink; const c = right[0], s = b.stand;
  if (T > .05) { const o = (x: number, y: number): Pt => [c[0] + x * T, c[1] + y * T]; g.beginPath(); g.moveTo(...o(mix(6, 40, s), mix(-16, -9.5, s))); g.quadraticCurveTo(...o(-34, mix(-16, -9, s)), ...o(mix(-74, -35, s), mix(-24, -9.5, s))); g.quadraticCurveTo(...o(mix(-46, -20, s), mix(4, 3, s)), ...o(mix(-7, 0, s), mix(14, 10, s))); g.closePath(); g.fill(); }
  if (s > .5) { g.globalAlpha = (s - .5) * 2; poly(g, ribbon(curve([[...w(606, 778, 620), 7], [...w(603, 830, 620), 8], [...w(608, 880, 620), 6], [...w(622, 925, 620), 0]], 6))); g.fill(); g.globalAlpha = 1; }
  // bib, straps and shirt hem
  g.lineWidth = thin; g.lineCap = 'butt'; const bend = (x0: number, x1: number, f0: number, f1: number) => { const p = w(x0, 672, f0), q = w(x1, 771, f1), m = w(x1 + (x0 - x1) * .28, 721, f1 + (f0 - f1) * .28); g.beginPath(); g.moveTo(...p); g.quadraticCurveTo(...m, ...q); g.stroke(); };
  g.beginPath(); trace(g, [w(464, 772, 470), w(703, 771, 770)], false); g.stroke(); bend(543, 521, 542, 528); bend(676, 652, 698, 712);
  if (T > .08) { g.lineJoin = 'miter'; g.beginPath(); g.moveTo(...w(727, 672, 750)); g.quadraticCurveTo(...w(705, 725, 762), ...w(703, 771, 770)); g.lineTo(...w(703, 803, 768)); g.lineTo(...w(764, 803, 768)); g.stroke(); }
  if (l.buckles) { g.lineWidth = 9; for (const [a, c1, a0, c0] of [[486, 531, 476, 534], [662, 705, 706, 764]]) { g.beginPath(); trace(g, [w(a, 742, a0), w(c1, 740, c0)], false); g.stroke(); } }
}
/** The flat shadow, pointed at both ends. */
export function drawShadow(g: Ctx, x: number, y: number, rx: number, ry: number, ink: string, soft = false) { if (soft) { const a = g.globalAlpha; g.fillStyle = ink; for (const [k, o] of [[1.3, .025], [1.22, .03], [1.15, .035], [1.08, .04], [1.03, .04]]) { g.globalAlpha = a * o; g.beginPath(); g.ellipse(x, y + 2, rx * k, ry * k + 7, 0, 0, 7); g.fill(); } g.globalAlpha = a; } g.fillStyle = ink; g.beginPath(); g.moveTo(x - rx, y); g.quadraticCurveTo(x - rx * .72, y - ry, x, y - ry); g.quadraticCurveTo(x + rx * .72, y - ry, x + rx, y); g.quadraticCurveTo(x + rx * .72, y + ry, x, y + ry); g.quadraticCurveTo(x - rx * .72, y + ry, x - rx, y); g.fill(); }
