import { clamp, mix } from './springs';
import { box, curve, dot, even, limb, line, poly, ribbon, shrink, soften, trace, type Ctx, type Pt } from './geo';
import { clay, gloss, light, streak, surface, tone } from './clay';
import { LINE, armLine, warp, type BodyAt, type HeadView, type Part } from './body';
import type { Build } from './cast';
import type { FullLook } from './look';

// Clothes, limbs and glasses for the characters in cast.ts, traced from their drawings. The clay, the light and the rules for lines are those of the first mascot.
const SOFT = 'rgba(88,72,150,';
const lw = (l: FullLook) => LINE * l.line;
const fillOf = (g: Ctx, l: FullLook, c: string, x0: number, y0: number, x1: number, y1: number) => l.finish === 'clay' ? clay(g, c, x0, y0, x1, y1, .1) : c;
/** An outlined shape with the clay inside. */
export function shape(g: Ctx, l: FullLook, q: Pt[], c: string, size = .7, w = lw(l)) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of q) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  if (l.finish === 'clay' && c !== l.colors.ink && (size <= .45 || x1 - x0 < 34)) { poly(g, q); g.fillStyle = clay(g, c, x0, y0, x1, y1, .24); g.fill(); } // small parts need no soft shadow
  else if (l.finish === 'clay' && c !== l.colors.ink) surface(g, k => trace(k, q), c, [x0, y0], [x1, y1], size); else { poly(g, q); g.fillStyle = l.finish === 'clay' ? gloss(g, c, x0, y0, x1, y1, .25, .3) : c; g.fill(); }
  if (w > 0) { poly(g, q); g.lineJoin = 'round'; g.strokeStyle = l.colors.ink; g.lineWidth = w; g.stroke(); }
}
export const smoothed = (q: Pt[], per = 7) => curve(q, per, true) as Pt[];
/** Pen strokes: each is x, y, x, y and thins out at both ends. */
export function pen(g: Ctx, c: string, w: number, ...s: number[][]) { g.fillStyle = c; for (const q of s) { const p: number[][] = []; for (let i = 0; i <= 8; i++) { const t = i / 8; p.push([mix(q[0], q[2], t), mix(q[1], q[3], t), w * (.35 + .65 * Math.sin(Math.PI * t))]); } poly(g, ribbon(p)); g.fill(); } }

// ---- Chest --------------------------------------------------------------------------------------------------------------------
/** A point on the chest. u: -1 left side to 1 right side, v: 0 top to 1 hem. */
/** The two ends of the collar on the screen, for a chest that hangs from the underside of the head. Set before the body is measured or drawn. */
export const hold: { at: [Pt, Pt] | null } = { at: null };
export const collarOn = (B: Build, v: HeadView, turn: number): [Pt, Pt] | null => { const c = B.collar; if (!c) return null; const w = B.torso!.w0 * .92, y = B.head.h / 2; return [v.P(mix(-w, c.L[0], turn), y, mix(60, c.L[1], turn)), v.P(mix(w, c.R[0], turn), y, mix(60, c.R[1], turn))]; };
export const chestAt = (B: Build, b: BodyAt, u: number, v: number): Pt => { const q = B.torso!;
  if (hold.at && B.collar) { const [L, R] = hold.at, k = (u + 1) / 2, h = warp(b, 620 + u * q.w1, q.hem + u * B.collar.tilt * b.turn), t: Pt = [mix(L[0], R[0], k), mix(L[1], R[1], k) + 7 * (1 - u * u)]; return [mix(t[0], h[0], v), mix(t[1], h[1], v)]; }
  return warp(b, 620 + u * mix(q.w0, q.w1, v), mix(q.top, q.hem, v) + (q.wear === 'vest' ? u * v * 9 * b.turn : 0)); };
export function chestPath(B: Build, b: BodyAt): Pt[] {
  const q = B.torso; if (!q) return []; const sag = q.wear === 'jacket' ? .012 : q.wear === 'vest' ? .045 : .02, side = (u: number) => [0, .25, .5, .75, 1].map(v => chestAt(B, b, u, v));
  const pts = [...side(-1), chestAt(B, b, -.5, 1 + sag * .75), chestAt(B, b, 0, 1 + sag), chestAt(B, b, .5, 1 + sag * .75), ...side(1).reverse()]; return soften(pts, pts.map((_, i) => i === 4 || i === 8 ? q.r : 0));
}
export function drawChest(g: Ctx, B: Build, b: BodyAt, l: FullLook) {
  const q = B.torso; if (!q) return; const { ink, jacket, tie, shirt, paper } = l.colors, T = b.turn, path = chestPath(B, b), P = (u: number, v: number) => chestAt(B, b, u, v), W = lw(l), thin = Math.max(6, W * .5), x0 = 620 - q.w1, x1 = 620 + q.w1, soft = l.finish === 'clay';
  const lineTo = (w: number, ...p: Pt[]) => { poly(g, p, false); g.strokeStyle = ink; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.stroke(); }, area = (c: string | CanvasGradient, ...p: Pt[]) => { poly(g, p); g.fillStyle = c; g.fill(); };
  g.save(); poly(g, path); g.clip(); g.fillStyle = fillOf(g, l, shirt, x0, q.top, x1, q.hem); g.fillRect(x0 - 160, q.top - 160, x1 - x0 + 320, q.hem - q.top + 240);
  if (q.wear === 'vest') {
    const mid = -.23 * T, half = .47, e = (s: number, v: number) => mid + s * half * (1.06 - .1 * v);
    // the shirt ends in a hem, with the trousers showing under it
    area(tone(paper, -.17), P(-1.2, .79), P(0, .84), P(1.2, .79), P(1.2, 1.3), P(-1.2, 1.3)); lineTo(W * .72, P(-1.1, .79), P(mid, .835), P(1.1, .79));
    pen(g, ink, 6, ...[-.24, -.1, .02, .2, .33].map((u, i) => [...P(mid + u + .05, .87 + (i % 2) * .02), ...P(mid + u - .06, .985 - (i % 3) * .02)]));
    for (const s of [-1, 1]) {
      const edge = [-.06, .2, .5, .8, 1.15].map(v => P(e(s, v), v)); area(fillOf(g, l, jacket, x0, q.top, x1, q.hem), ...edge, P(s * 1.4, 1.2), P(s * 1.4, -.1)); lineTo(W * .82, ...edge);
      const a = e(s, .5) + s * .05, z = s * .99, wide = Math.abs(z - a) > .3; lineTo(6, P(a, .37), P(z, .34)); lineTo(6, P(a, .43), P(z, .40)); lineTo(6, P(a + s * .06, .83), P(wide ? mix(a, z, .45) : z, .82)); if (wide) { lineTo(5, P(a + s * .04, .92), P(mix(a, z, .5), .915)); dot(g, ...P(mix(a, z, .5), .6), 7.5, ink); dot(g, ...P(mix(a, z, .74), .91), 6.5, ink); pen(g, ink, 4.5, [...P(z - s * .08, .52), ...P(z - s * .16, .6)], [...P(z - s * .05, .57), ...P(z - s * .15, .67)]); } else dot(g, ...P(mix(a, z, .55), .9), 6, ink);
    }
  } else if (q.wear === 'jacket') {
    const mid = -.04 * T, half = .33, e = (s: number, v: number) => mid + s * half * (1 + .22 * v);
    area(fillOf(g, l, l.colors.suit, x0, q.top, x1, q.hem), P(-1.1, .97), P(1.1, .97), P(1.1, 1.2), P(-1.1, 1.2)); area(ink, P(-1.1, .895), P(1.1, .895), P(1.1, .975), P(-1.1, .975)); area(paper, P(mid - .12, .9), P(mid + .12, .9), P(mid + .12, .972), P(mid - .12, .972));
    for (const s of [-1, 1]) {
      const edge = [-.06, .25, .55, .8, 1.02].map(v => P(e(s, v), v)); area(fillOf(g, l, jacket, x0, q.top, x1, q.hem), ...edge, P(s * 1.4, 1.02), P(s * 1.4, -.1)); lineTo(W * .7, ...edge); lineTo(W * .6, P(e(s, 1), 1), P(s * 1.05, 1));
      // lapel with its notch
      const c = [P(e(s, 0) + s * .06, -.05), P(e(s, .1) + s * .4, .1), P(e(s, .2) + s * .24, .19), P(e(s, .23) + s * .38, .25), P(e(s, .52), .54)]; area(tone(jacket, -.16), P(e(s, 0), -.05), ...c); lineTo(W * .46, ...c);
      pen(g, ink, 6, ...[0, 1, 2, 3, 4].map(i => { const v = .55 + i * .085, u = s * .93; return [...P(u, v), ...P(u - s * (.24 + .03 * (i % 2)), v + s * .055)]; }));
    }
  }
  if (q.wear === 'tee') { const y = .1, w = .62; area(tone(paper, -.16), P(-w, -.2), P(w, -.2), P(.08, y + .04), P(-.06, y + .04)); lineTo(W * .6, P(-w, -.1), P(-.02, y + .05), P(w, -.1)); }
  else {
    // tie and collar
    const vest = q.wear === 'vest', shirtly = q.wear === 'shirt', mid = vest ? -.23 * T : shirtly ? -.16 * T : -.04 * T, dark = tie === ink, o = (u: number, v: number) => P(mid + u, v), w = shirtly ? .3 : vest ? .17 : .2, y0 = shirtly ? .2 : vest ? .23 : .16, y1 = shirtly ? .68 : vest ? .7 : .74, col = dark && soft ? gloss(g, tie, 575, q.top, 650, q.hem, .35, .3) : fillOf(g, l, tie, 570, q.top, 670, mix(q.top, q.hem, y1));
    const blade: Pt[] = [o(-w * .38, y0), o(w * .38, y0), o(w * .92, y1 - .11), o(0, y1), o(-w * .92, y1 - .11)], knot: Pt[] = [o(-w * .72, .02), o(w * .72, .02), o(w * .42, y0 + .01), o(-w * .42, y0 + .01)];
    g.lineJoin = 'round'; poly(g, blade); g.strokeStyle = ink; g.lineWidth = W * (dark ? .2 : .9); g.stroke(); g.fillStyle = col; g.fill(); if (!dark) { poly(g, [o(-w * .1, y0 + .05), o(w * .16, y0 + .05), o(w * .3, y1 - .16), o(0, y1 - .06)]); g.fillStyle = 'rgba(255,255,255,.28)'; g.fill(); }
    poly(g, knot); g.lineWidth = W * .8; g.stroke(); g.fillStyle = vest || dark ? ink : col; g.fill(); if (q.wear === 'jacket') pen(g, ink, 4.5, [...o(-.12, .3), ...o(.1, .26)], [...o(-.14, .38), ...o(.12, .33)], [...o(-.15, .46), ...o(.13, .41)], [...o(-.15, .54), ...o(.12, .5)]);
    for (const s of [-1, 1]) { const a: Pt[] = shirtly ? [o(s * .16, -.06), o(s * .74, -.06), o(s * .5, .14), o(s * .24, .06)] : vest ? [o(s * .1, -.06), o(s * .47, -.06), o(s * .36, .2), o(s * .13, .085)] : [o(s * .1, -.06), o(s * .34, -.06), o(s * .3, .16), o(s * .16, .05)]; area(fillOf(g, l, shirt, x0, q.top, x1, q.hem), ...a); lineTo(shirtly ? 6 : W * .55, ...a.slice(1)); }
  }
  if (soft) { const y = hold.at ? (hold.at[0][1] + hold.at[1][1]) / 2 + 4 : Math.max(q.top + 22, B.name === 'suit' ? 664 : 0) + b.y + b.sink, d = g.createLinearGradient(0, y, 0, y + 66); d.addColorStop(0, SOFT + '.3)'); d.addColorStop(1, SOFT + '0)'); g.fillStyle = d; g.fillRect(x0 - 80, y - 90, x1 - x0 + 160, 170); }
  g.restore();
  if (soft) { if (shirt === ink) { g.save(); poly(g, path); g.clip(); g.fillStyle = gloss(g, 'rgba(0,0,0,0)', x0, 0, x1, 0, .24, .3); g.globalAlpha = .5; const s = g.createLinearGradient(x0, 0, x1, 0); s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(light.x > 0 ? .22 : .78, 'rgba(255,255,255,.3)'); s.addColorStop(light.x > 0 ? .5 : .5, 'rgba(255,255,255,0)'); g.fillStyle = s; g.fillRect(x0 - 40, q.top + 70, x1 - x0 + 80, q.hem); g.restore(); } else { surface(g, c => trace(c, path), paper, [x0, q.top], [x1, q.hem], .7, undefined, false); if (q.wear === 'shirt') streak(g, curve([.36, .55, .78].map(v => P(-light.x * .72, v)), 8), 5.5); } }
  poly(g, path); g.strokeStyle = ink; g.lineWidth = W; g.lineJoin = 'round'; g.stroke();
}

// ---- Limbs ------------------------------------------------------------------------------------------------------------------------
/** One smooth limb made of several lines of [x, y, radius], in ink with a soft shine or in a colour with an outline. */
export function tube(g: Ctx, l: FullLook, lines: number[][][], c: string, part: Part = 'arm') {
  const w = lw(l), all = (add: number) => { g.beginPath(); for (const q of lines) limb(g, q, add, false); }, I = l.colors.ink, main = lines[0], X = light.x, soft = l.finish === 'clay', small = Math.abs(g.getTransform().a) < .35;
  if (c === I) {
    all(0); g.fillStyle = I; g.fill(); if (!soft || small) return; g.save(); all(0); g.clip();
    for (const [k, o] of [[.5, .07], [.36, .08], [.24, .1], [.13, .14]]) { limb(g, main.map(p => [p[0] - p[2] * .36 * X, p[1] - p[2] * .32, p[2] * k])); g.fillStyle = tone(I, .6); g.globalAlpha = o; g.fill(); } g.restore(); return;
  }
  if (part !== 'skin') { all(w); g.fillStyle = I; g.fill(); } all(0); g.fillStyle = soft ? tone(c, -.26) : c; g.fill(); if (!soft) return;
  g.save(); all(0); g.clip(); const N = small ? 4 : 9; for (let k = 1; k <= N; k++) { const u = k / N; g.beginPath(); for (const q of lines) limb(g, q.map(p => [p[0] - p[2] * .3 * u * X, p[1] - p[2] * .44 * u, p[2] * (1 - .13 * u)]), 0, false); g.fillStyle = tone(c, -.26 * (1 - u) ** 1.5 - .015); g.fill(); }
  if (part === 'arm' && main.length > 8 && !small) streak(g, main.slice(Math.ceil(main.length * .42), -3).map(p => [p[0] - p[2] * .38 * X, p[1] - p[2] * .42]), 3.4); g.restore();
}
/** How far each toe is lifted, for tapping along. */
export const tap = { L: 0, R: 0 };
export function drawLegs(g: Ctx, B: Build, b: BodyAt, l: FullLook) {
  const L = B.leg, q = B.torso, T = b.turn, ink = L.color === 'ink', c = ink ? l.colors.ink : l.colors.suit; if (L.kind === 'sit' || !q) return;
  if (L.kind === 'trousers') {
    const o = (x: number, y: number, f: Pt = [0, 0]): Pt => { const k = clamp((y - 940) / 130), w = warp(b, x, y); return [w[0] + f[0] * k, w[1] + f[1] * k]; }, A = b.footL, Z = b.footR, s = 6 * T;
    const p = soften([o(462, 880), o(466, 960), o(478, 1078, A), o(566 - s, 1078, A), o(586, 962), o(656, 962), o(676 + s, 1078, Z), o(764, 1078, Z), o(774, 960), o(778, 880)], [0, 20, 6, 6, 12, 12, 6, 6, 20, 0]); shape(g, l, p, l.colors.suit, .75);
    g.save(); poly(g, p); g.clip(); pen(g, l.colors.ink, 6, ...[0, 1, 2, 3, 4].map(i => [486 + i * 5, 1046 - i * 24, 540 - i * 3, 1004 - i * 24]), ...[0, 1, 2, 3, 4].map(i => [700 - i * 3, 1056 - i * 25, 752, 1010 - i * 24])); g.restore(); return;
  }
  const avg = (i: number): Pt => [((620 - L.L[i][0]) + (L.R[i][0] - 620)) / 2, (L.L[i][1] + L.R[i][1]) / 2], hang = 1 - b.stand, W = lw(l);
  for (const s of ['L', 'R'] as const) {
    const m = s === 'L' ? -1 : 1, f = s === 'L' ? b.footL : b.footR, at = (i: number): Pt => { const a = avg(i), h0 = avg(0), F: Pt = i === 1 ? [620 + m * ((h0[0] + L.gap) / 2 + 5), (h0[1] + avg(2)[1]) / 2] : [620 + m * (i === 2 ? L.gap : a[0]), a[1]], D = L[s][i]; return [mix(F[0], D[0], T), mix(F[1], D[1], T)]; };
    const h = warp(b, ...at(0)), k0 = at(1), k1 = warp(b, ...k0), ease = Math.max(0, -m * b.hip) * .5, k: Pt = [k1[0] + m * ease, k1[1] - ease * .3], a0 = at(2), a: Pt = [a0[0] + f[0], a0[1] + b.y + f[1] - hang * 34], leg = curve([[...h, L.r], [k[0], k[1] - hang * 14, L.r], [...a, L.r]], 14), G = 1085 + (hang ? b.y - hang * 26 : 0), foot = footShape(B, s, a, G, T);
    g.save(); g.beginPath(); g.rect(-400, -400, 2200, (b.stand > .5 ? 1090 : 2200) + 400); g.clip(); const t = tap[s] * (b.stand > .5 ? 1 : 0), heel: Pt = [a[0] - foot.dir * 12, G]; const turnFoot = () => { if (t) { g.translate(...heel); g.rotate(-t * foot.dir); g.translate(-heel[0], -heel[1]); } };
    if (ink) { tube(g, l, [leg], c); if (foot.q.length) { g.save(); turnFoot(); poly(g, foot.q); g.fillStyle = c; g.fill(); if (l.finish === 'clay') { const u = foot.q; streak2(g, u, l); } g.restore(); } }
    else { g.save(); turnFoot(); shape(g, l, foot.q, l.colors.paper, .5); g.restore(); tube(g, l, [leg], c); g.save(); limb(g, leg.slice(-9)); g.clip(); g.restore(); g.save(); turnFoot(); const p = foot.q; g.beginPath(); g.rect(a[0] - L.r + 1, a[1] - 24, L.r * 2 - 2, 200); g.clip(); poly(g, p); g.fillStyle = l.finish === 'clay' ? tone(l.colors.paper, -.06) : l.colors.paper; g.fill(); g.restore(); line(g, l.colors.ink, W * .9, a[0] - 60 * 0 - L.r - W * .4, G - 1, a[0] + L.r + W * .4, G - 1); }
    g.restore();
  }
}
const streak2 = (g: Ctx, q: Pt[], l: FullLook) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9; for (const p of q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); } const w = x1 - x0; if (w < 34) return; g.save(); poly(g, q); g.clip(); g.fillStyle = tone(l.colors.ink, .5); g.globalAlpha = .3; g.beginPath(); g.ellipse(x0 + w * (.5 - .12 * light.x), y0 + 12, w * .24, 5.5, 0, 0, 7); g.fill(); g.restore(); };
/** The shoe at the end of a leg, traced from each drawing. dir: the way the toe points. */
function footShape(B: Build, s: 'L' | 'R', a: Pt, G: number, T: number): { q: Pt[]; dir: number } {
  const m = s === 'L' ? -1 : 1, k = B.leg.foot, put = (d: number, len: number, q: [number, number][]): Pt[] => smoothed(q.map(p => [a[0] + p[0] * d * (p[0] > 0 ? len : 1), G + p[1]])); // x along the toe, y up from the ground
  if (k === 'dome') { const d = mix(m, m < 0 ? -1 : 1, T), r = 26; return { q: soften([[a[0] - d * r, G], [a[0] - d * r, G - 34], [a[0] + d * 14, G - 40], [a[0] + d * 48, G - 33], [a[0] + d * 78, G - 14], [a[0] + d * 88, G]], [6, 10, 26, 26, 20, 8]), dir: d }; }
  if (k === 'slim') { const up = s === 'L' ? T : 0; if (up > .5) { const p = [[8, 0], [-18, -10], [-44, -30], [-66, -52], [-74, -46], [-72, -30], [-54, -8], [-30, 4], [6, 4]] as Pt[]; return { q: smoothed(p.map(c => [a[0] + c[0] * 1.05, G + c[1] * 1.05 - 2])), dir: -1 }; } const d = s === 'L' ? -1 : mix(1, -1, T), len = Math.max(.7, Math.abs(d)); return { q: put(Math.sign(d) || 1, len, [[-15, -4], [-13, -20], [10, -22], [40, -17], [58, -7], [54, 0], [20, 1], [-10, 1]]), dir: Math.sign(d) || 1 }; }
  if (k === 'stub') return { q: put(s === 'L' ? -1 : mix(1, -1, T) > 0 ? 1 : -1, 1, [[-19, -4], [-18, -16], [4, -18], [22, -12], [30, -3], [22, 1], [-12, 1]]), dir: -1 };
  const d = s === 'L' ? -1 : mix(1, -1, T), sg = d >= 0 ? 1 : -1; return { q: put(sg, mix(.6, 1, Math.abs(d)), [[-21, -5], [-22, -26], [-6, -40], [22, -43], [50, -38], [68, -22], [66, -5], [54, 1], [-12, 1]]), dir: sg };
}

// ---- Arms and hands ------------------------------------------------------------------------------------------------------------------
/** What a hand is doing: how far the index, middle and ring finger and the thumb are curled (0 straight, 1 closed), how far the fingers are spread, and the turn of the wrist. */
export type Digits = ArrayLike<number>;
/** Every finger has a knuckle on the palm, two joints and its own curl. up: the side the thumb is on. */
function handLines(B: Build, h: Pt, dir0: number, d: Digits, up: number): { palm: number[][]; fingers: number[][][]; thumb: number[][] } {
  const r = B.arm.r * B.arm.taper[1], k = B.arm.hand, slim = k === 'leaf', glove = k === 'glove', dir = dir0 + d[5] * up, R = r * (slim ? 1.42 : glove ? 1.5 : 1.36), F = r * (slim ? .66 : glove ? .66 : .62), long = r * (slim ? 4 : glove ? 2.75 : 2.3), fan = glove ? 1.3 : 1;
  const at = (o: Pt, a: number, l: number): Pt => [o[0] + Math.cos(a) * l, o[1] + Math.sin(a) * l], c = at(h, dir, R * .72), palm = [[...at(h, dir, -3), r], [...c, R], ...(slim ? [[...at(c, dir, R * .7), R * .94]] : [])], m: Pt = slim ? at(c, dir, R * .7) : c;
  const fingers = [0, 1, 2].map(i => { const curl = clamp(d[i], 0, 1), side = up * (1 - i), a0 = dir + side * .62 * fan, base = at(m, a0, R * .62), a = dir + side * fan * mix(.12, .5, clamp(d[4], 0, 1.2)) * (1 - curl * .6), L = long * [.94, 1.05, .9][i] * (1 - curl * .5), knee = at(base, a - up * curl * .15, L * .52), tip = at(knee, a + up * curl * 1.9, L * .52); return curve([[...base, F * 1.02], [...knee, F * (1 + curl * .1)], [...tip, F * .92]], 6); });
  const tc = clamp(d[3], 0, 1), ta = dir + up * mix(1.32, .5, tc), tb = at(c, dir + up * 1.5, R * .55), T = r * (slim ? 2.5 : glove ? 2.3 : 1.85), tk = at(tb, ta, T * .5), tt = at(tk, ta - up * mix(.12, .9, tc), T * .46);
  return { palm, fingers, thumb: curve([[...tb, F * 1.12], [...tk, F * 1.06], [...tt, F * .94]], 6) };
}
export function drawLimb(g: Ctx, B: Build, s: 'L' | 'R', S: Pt, a: number, e: number, l: FullLook, turn: number, part: Part, digits: Digits) {
  const A = B.arm, full = armLine(s, S, a, e, l, turn).map((p, i, q) => [p[0], p[1], A.r * mix(A.taper[0], A.taper[1], i / (q.length - 1))]), n = full.length - 1, dir = Math.atan2(full[n][1] - full[n - 3][1], full[n][0] - full[n - 3][0]), up = s === 'L' ? 1 : -1;
  if (A.hand === 'cuff') { // a jacket sleeve with a square hand
    const cx = Math.cos(dir), cy = Math.sin(dir), h = full[n], R = A.r * A.taper[1] + 3, at = (x: number, y: number): Pt => [h[0] + cx * x - cy * y, h[1] + cy * x + cx * y], fist = soften([at(-8, -R), at(42, -R * .98), at(42, R * .98), at(-8, R)], [2, 14, 14, 2]);
    if (part === 'arm') { tube(g, l, [full.slice(0, n - 1)], l.colors.jacket, 'arm'); const q = full.slice(Math.round(n * .35), n - 3); g.save(); limb(g, full.slice(0, n - 1)); g.clip(); pen(g, l.colors.ink, 5.5, ...[0, 1, 2, 3].map(i => { const p = q[Math.round((q.length - 1) * (.1 + i * .27))]; return [p[0] - 20 * up, p[1] + 14, p[0] - 2 * up, p[1] - 4]; })); g.restore(); }
    shape(g, l, fist, l.colors.paper, .5); return;
  }
  const H = handLines(B, [full[n][0], full[n][1]], dir, digits, up), { ink } = l.colors, c = A.color === 'ink' ? ink : l.colors.paper, body = part === 'arm' ? full : full.slice(n - 2), order = digits[4] < -.5 ? [] : [H.fingers[2], H.fingers[1], H.fingers[0], H.thumb], curls = [digits[2], digits[1], digits[0], digits[3]], small = Math.abs(g.getTransform().a) < .33;
  if (c === ink) {
    tube(g, l, [body, H.palm, ...order], ink, part); if (small || l.finish !== 'clay') return;
    // fine lit lines where one finger lies on another or on the palm, and a glint on every fingertip
    const done: number[][][] = [H.palm]; order.forEach((q, i) => { const k = clamp(Math.max(curls[i] * 1.1, i < 3 ? .75 - digits[4] : 0), 0, 1); if (k > .08) { const m = q.slice(4); g.save(); g.beginPath(); for (const p of done) limb(g, p, 0, false); g.clip(); limb(g, m, 2.1); g.fillStyle = tone(ink, .5); g.globalAlpha = k * .85; g.fill(); g.restore(); limb(g, q); g.fillStyle = ink; g.fill(); } done.push(q); });
    g.save(); g.fillStyle = tone(ink, .62); for (const q of order) { const e = q[q.length - 2]; g.globalAlpha = .5; g.beginPath(); g.ellipse(e[0] - e[2] * .3 * light.x, e[1] - e[2] * .34, e[2] * .34, e[2] * .22, -.5 * light.x, 0, 7); g.fill(); } g.restore(); return;
  }
  // a glove: one clean silhouette, with a line only where a curled finger lies on the hand
  tube(g, l, [body, H.palm, ...order], c, part); if (part === 'skin') return; const w = lw(l) * .62, done: number[][][] = [H.palm], fill = (q: number[][]) => { limb(g, q); const e = q[q.length - 1], b = q[0]; g.fillStyle = l.finish === 'clay' ? clay(g, c, Math.min(e[0], b[0]) - e[2], Math.min(e[1], b[1]) - e[2], Math.max(e[0], b[0]) + e[2], Math.max(e[1], b[1]) + e[2], .2) : c; g.fill(); };
  order.forEach((q, i) => { const k = clamp((curls[i] - .2) / .3, 0, 1); if (k > .05) { const m = q.slice(i === 3 ? 5 : 4); g.save(); g.beginPath(); for (const p of done) limb(g, p, 1, false); g.clip(); limb(g, m, w * k); g.fillStyle = ink; g.fill(); g.restore(); fill(m); } done.push(q); });
  if (l.finish === 'clay' && !small) for (const q of order) { const e = q[q.length - 2]; g.save(); g.globalAlpha = .85; g.fillStyle = '#fff'; g.beginPath(); g.ellipse(e[0] - e[2] * .3 * light.x, e[1] - e[2] * .34, e[2] * .3, e[2] * .2, -.5 * light.x, 0, 7); g.fill(); g.restore(); }
}

// ---- The gamer sits: soles towards us, legs coming out from under the box ------------------------------------------------------------
const Gd = (q: number[][]): Pt[] => q.map(p => [620 + (p[0] - 440) * .88, 345.8 + p[1] * .88]);
const SHOE = {
  L: { upper: [[45, 582], [75, 567], [98, 582], [118, 622], [142, 692], [160, 768], [166, 802], [156, 828], [134, 840], [110, 838], [70, 790], [30, 690], [16, 630], [24, 596]], rim: [[45, 584], [64, 596], [80, 625], [105, 692], [128, 764], [139, 816], [135, 836], [118, 841], [98, 833], [78, 798], [48, 725], [26, 665], [18, 628], [27, 595]], sole: [[35, 600], [50, 610], [66, 645], [88, 702], [110, 768], [124, 814], [121, 830], [108, 826], [86, 790], [52, 712], [30, 652], [25, 616]] },
  R: { upper: [[512, 639], [545, 638], [572, 656], [583, 692], [576, 740], [552, 800], [520, 842], [492, 872], [455, 882], [424, 878], [410, 850], [432, 768], [458, 698], [486, 656]], rim: [[511, 641], [530, 651], [541, 682], [536, 722], [512, 780], [482, 840], [456, 875], [430, 881], [410, 868], [406, 838], [431, 770], [457, 700], [486, 656]], sole: [[514, 656], [526, 678], [523, 716], [500, 774], [471, 838], [450, 869], [432, 872], [420, 860], [422, 834], [446, 770], [471, 706], [495, 667]] },
};
const N = 56, R0 = 121, ready = (q: number[][]) => even(smoothed(Gd(q)), N), PARTS = ['upper', 'rim', 'sole'] as const, SL = PARTS.map(k => ready(SHOE.L[k])), SR = PARTS.map(k => ready(SHOE.R[k])), SR0 = SR.map(q => q.map(p => [p[0] + R0, p[1]] as Pt)), SL0 = SR0.map(q => even(q.map(p => [1240 - p[0], p[1]] as Pt), N));
export function drawSitting(g: Ctx, B: Build, b: BodyAt, l: FullLook) {
  const T = b.turn, { ink, paper } = l.colors; for (const s of ['L', 'R'] as const) {
    const m = s === 'L' ? -1 : 1, d = B.leg[s], f0 = (p: Pt): Pt => s === 'R' ? [p[0] + R0, p[1]] : [1240 - (B.leg.R[d.indexOf(p)][0] + R0), B.leg.R[d.indexOf(p)][1]], at = (p: Pt): Pt => { const z = f0(p); return [mix(z[0], p[0], T), mix(z[1], p[1], T) + b.y * .4]; }, A = at(d[2]);
    tube(g, l, [curve([[...at(d[0]), B.leg.r * .92], [...at(d[1]), B.leg.r], [...A, B.leg.r * 1.05]], 12)], paper);
    // the thigh is in the shade of the box
    const th = curve([at(d[0]), at(d[1])], 8).slice(0, 5); g.save(); limb(g, th.map(p => [...p, B.leg.r])); g.clip(); const sh = g.createRadialGradient(...at(d[0]), 0, ...at(d[0]), 74); sh.addColorStop(0, ink); sh.addColorStop(.35, 'rgba(24,18,38,.85)'); sh.addColorStop(1, SOFT + '0)'); g.fillStyle = sh; g.fillRect(-200, 700, 2000, 500); g.restore();
    const q = (s === 'L' ? SL : SR).map((v, i) => v.map((p, k) => { const z = (s === 'L' ? SL0 : SR0)[i][k]; return [mix(z[0], p[0], T), mix(z[1], p[1], T)] as Pt; })), t = tap[s] * m; g.save(); g.translate(A[0], 1085); g.rotate(t); g.translate(-A[0], -1085);
    shape(g, l, q[0], paper, .55); shape(g, l, q[1], paper, .3, 7); poly(g, q[2]); g.fillStyle = l.finish === 'clay' ? clay(g, tone(paper, -.2), q[2][0][0], q[2][0][1], q[2][N / 2][0], q[2][N / 2][1], .16) : tone(paper, -.2); g.fill(); g.strokeStyle = ink; g.lineWidth = 5.5; g.stroke();
    // heel line and a few strokes on the sole
    const c = (u: number, v: number): Pt => { const a = q[2], i = Math.round(v * N / 2), x = a[(N - i) % N], y = a[i]; return [mix(x[0], y[0], u), mix(x[1], y[1], u)]; }; g.save(); poly(g, q[2]); g.clip(); poly(g, curve([c(0, .62), c(.5, .68), c(1, .66)], 6), false); g.lineWidth = 4.5; g.stroke(); pen(g, ink, 3, ...[.74, .8, .86, .92].map(v => [...c(.2, v + .04), ...c(.75, v - .04)])); g.restore(); g.restore();
  }
}

// ---- Glasses ---------------------------------------------------------------------------------------------------------------------------
// The right half of each pair, traced. x from the middle of the bridge, y from the line of the eyes. Eyes sit at 146 (shades) or 84 (square).
const SHADES = {
  frame: [[0, -72], [44, -76], [92, -84], [150, -86], [212, -82], [264, -71], [290, -62], [293, -40], [287, -27], [264, -15], [257, 10], [245, 42], [226, 65], [197, 78], [146, 81], [98, 74], [71, 52], [54, 14], [42, -20], [30, -31], [0, -32]] as Pt[],
  lens: [[62, -48], [82, -56], [150, -58], [214, -52], [231, -41], [233, -12], [226, 25], [212, 47], [186, 56], [138, 57], [100, 51], [80, 35], [66, 5], [59, -28]] as Pt[],
};
const M_ = (q: Pt[]) => [...q].reverse().map(p => [-p[0], p[1]] as Pt), SH_FRAME = (() => { const r = curve(SHADES.frame, 5) as Pt[]; return [...r, ...M_(r).slice(1, -1)]; })(), SH_LENS = [M_(smoothed(SHADES.lens, 6)), smoothed(SHADES.lens, 6)];
export type Place3 = (x: number, y: number) => Pt;
/** at: puts a point (x from the bridge, y from the eye line, in the units above) on the screen. scale: size of a unit. glare: 1 full reflection, 0 none, when a feeling lights up on the lenses. */
export function drawGlasses(g: Ctx, kind: 'square' | 'shades', at: Place3, scale: number, l: FullLook, ink: string, glass: string, glare: number) {
  const to = (q: Pt[]) => q.map(p => at(p[0], p[1])), soft = l.finish === 'clay'; g.lineJoin = g.lineCap = 'round';
  if (kind === 'shades') {
    const f = to(SH_FRAME); poly(g, f); g.fillStyle = ink; g.fill(); const beam = ink === l.colors.paper ? l.colors.ink : '#fff';
    if (soft) { const a = at(0, -86), b = at(0, -30); g.save(); poly(g, f); g.clip(); const q = g.createLinearGradient(...a, ...b); q.addColorStop(0, tone(ink, .3)); q.addColorStop(1, tone(ink, 0)); g.globalAlpha = .4; g.fillStyle = q; g.fill(); poly(g, f); g.fill(); g.restore(); }
    for (const s of [0, 1]) {
      const m = s ? 1 : -1, q = to(SH_LENS[s]), a = at(m * 146 - 90 * light.x, -58), b = at(m * 146 + 80 * light.x, 58); poly(g, q); g.fillStyle = soft ? gloss(g, ink, ...a, ...b, .12, .34) : ink; g.fill();
      // the fine lit edge of the lens, stronger along the top and the bottom
      g.save(); g.strokeStyle = beam; g.lineWidth = 3.4 * scale; g.globalAlpha = .28; g.stroke(); const n = SH_LENS[s].length, top = SH_LENS[s].filter(p => p[1] < -40), low = SH_LENS[s].filter(p => p[1] > 40); g.globalAlpha = .92; g.fillStyle = beam; for (const [e, w] of [[top, 5], [low, 6.5]] as const) { const e2 = [...e].sort((p, r) => p[0] - r[0]); poly(g, ribbon(to(e2).map((p, i) => [...p, w * scale * Math.sin(Math.PI * (i + .5) / e2.length) ** .7]))); g.fill(); } void n;
      poly(g, q); g.clip(); const X = light.x; g.globalAlpha = .93 * glare; for (const [x, w] of [[-14, 25], [26, 7]]) { poly(g, to([[m * 146 + (x + 36 + w) * X, -62], [m * 146 + (x + 36 - w) * X, -62], [m * 146 + (x - 50 - w) * X, 64], [m * 146 + (x - 50 + w) * X, 64]])); g.fill(); }
      g.restore(); g.save(); g.fillStyle = beam; g.globalAlpha = .9; const h = at(m * 271, -45), h2 = at(m * 283, -46); g.translate(...h); g.rotate(Math.atan2(h2[1] - h[1], h2[0] - h[0])); g.beginPath(); g.ellipse(0, 0, 10 * scale, 3.6 * scale, 0, 0, 7); g.fill(); g.restore();
    }
    g.save(); g.globalAlpha = .9; poly(g, soften(to([[-26, -62], [22, -64], [14, -50], [-24, -44]]), 5)); g.fillStyle = beam; g.fill(); g.restore(); return;
  }
  const w = 63, h = 45, W = 13 * scale; g.strokeStyle = ink; poly(g, to([[-22, -9], [0, -11], [22, -9]]), false); g.lineWidth = 12 * scale; g.stroke();
  for (const m of [-1, 1]) {
    const q = soften(to([[m * 84 - w, -h], [m * 84 + w, -h - 1], [m * 84 + w * .98, h], [m * 84 - w * .97, h]]), 11 * scale); poly(g, q); g.fillStyle = glass; g.fill(); g.save(); g.clip(); const X = light.x; for (const [x, t] of [[-24, 13], [4, 4]]) { poly(g, to([[m * 84 + (x + 26 + t) * X, -h], [m * 84 + (x + 26 - t) * X, -h], [m * 84 + (x - 26 - t) * X, h], [m * 84 + (x - 26 + t) * X, h]])); g.fillStyle = glass === l.colors.ink ? 'rgba(255,255,255,.16)' : 'rgba(120,105,180,.13)'; g.fill(); } g.restore();
    poly(g, q); g.lineWidth = W; g.lineJoin = 'round'; g.stroke(); if (soft && ink === l.colors.ink) { g.save(); g.globalAlpha = .4; g.strokeStyle = tone(ink, .7); g.lineWidth = 3 * scale; poly(g, to([[m * 84 - w * .7, -h - 2], [m * 84 + w * .5, -h - 2]]), false); g.stroke(); g.restore(); }
  }
}
/** The arms of the glasses on the sides of the box. eye: height of the eye line, u: size of a unit on this head. */
export function drawTemples(g: Ctx, kind: 'square' | 'shades', v: HeadView, half: number, back: number, eye: number, u: number, edge: number, l: FullLook, side: number, turn: number) {
  const { ink } = l.colors, Z = 290, deep = (Z - back) / 500, y = (n: number) => eye + n * u; g.strokeStyle = g.fillStyle = ink; g.lineCap = g.lineJoin = 'round';
  for (const m of [-1, 1]) {
    const x = m * (half + 5), z = (n: number) => Z - (290 - n) * deep;
    if (m !== side || turn < .12) { if (kind === 'square') { poly(g, [v.P(m * edge, y(-9), Z), v.P(m * Math.max(edge + 4, half + 12), y(-6), Z - 26)], false); g.lineWidth = 13 * u; g.stroke(); } continue; }
    if (kind === 'square') { poly(g, [v.P(m * edge, y(-9), Z), v.P(x, y(-7), Z - 20), v.P(x, y(0), Math.max(back + 26, 60))], false); g.lineWidth = 12 * u; g.stroke(); if (l.finish === 'clay') { g.save(); g.strokeStyle = tone(ink, .45); g.lineWidth = 3.4; poly(g, [v.P(x, y(-14), Z - 40), v.P(x, y(-7), Math.max(back + 34, 70))], false); g.stroke(); g.restore(); } continue; }
    const q = [[290, -65], [120, -66], [-62, -64], [-104, -30], [-126, 4], [-112, 24], [-76, 34], [-44, 30], [-22, -2], [16, -14], [140, -16], [290, -13]].map(p => v.P(x, y(p[1]), z(p[0]))), p = soften(q, 9); poly(g, [v.P(m * edge, y(-62), Z), ...q.slice(0, 1), ...q.slice(-1), v.P(m * edge, y(-14), Z)]); g.fill(); poly(g, p); g.fill();
    if (l.finish === 'clay') { g.save(); poly(g, p); g.clip(); g.strokeStyle = tone(ink, .5); g.globalAlpha = .8; g.lineWidth = 5; poly(g, [v.P(x, y(-56), z(280)), v.P(x, y(-57), z(-54)), v.P(x, y(-26), z(-92))], false); g.stroke(); g.restore(); }
  }
}
export { box };
