import { limb, type Ctx } from './geo';

/** The one shadow colour of the clay. */
const SHADOW = 'rgba(88,72,150,.5)', DUSK = [96, 80, 158];

// Soft clay shading with a little gloss. The light always comes from the top left.
/** 1: light from the left of the drawing. -1 while the figure is drawn mirrored, so on screen the light never moves. */
export const light = { x: 1 };
const memo = new Map<string, [number, number, number] | null>();
const rgb = (c: string) => { let v = memo.get(c); if (v === undefined) { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c), h = m && (m[1].length === 3 ? [...m[1]].map(x => x + x).join('') : m[1]); v = h ? [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number] : null; memo.set(c, v); } return v; };
/** k above 0 moves a colour towards white, below 0 towards the lavender shadow. */
export const tone = (c: string, k: number) => { const v = rgb(c); if (!v) return c; const to = k > 0 ? [255, 255, 255] : DUSK, a = Math.abs(k); return `rgb(${v.map((x, i) => Math.round(x + (to[i] - x) * a)).join()})`; };
/** Light to shade across a part, from one point to another. */
export function clay(g: Ctx, c: string, x0: number, y0: number, x1: number, y1: number, deep = .2) {
  if (light.x < 0) [x0, x1] = [x1, x0]; const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, tone(c, .22)); q.addColorStop(.4, tone(c, -.025)); q.addColorStop(1, tone(c, -deep)); return q;
}
/** Dark, polished surface: a soft band of light at `at` (0..1) between two points. */
export function gloss(g: Ctx, c: string, x0: number, y0: number, x1: number, y1: number, at = .3, k = .3) {
  const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, c); q.addColorStop(Math.max(0, at - .22), tone(c, k * .25)); q.addColorStop(at, tone(c, k)); q.addColorStop(Math.min(1, at + .3), tone(c, k * .12)); q.addColorStop(1, c); return q;
}
/** The clay itself, the same for every part of the figure: a light to shade fill, a wide soft lavender shadow inside the lower right edge and a lit rim inside the upper left edge.
 *  `path` builds one closed outline without crossings. `from` and `to` are the upper left and lower right corners of the part. size: how round it looks, 1 for the head. */
export function surface(g: Ctx, path: (g: Ctx) => void, c: string, from: readonly number[], to: readonly number[], size = 1, clip = path, fill = true) {
  const T = g.getTransform(), k = Math.hypot(T.a, T.b) * size; g.save(); g.beginPath(); clip(g); g.clip();
  if (fill) { g.fillStyle = clay(g, c, from[0], from[1], to[0], to[1], .1); g.fillRect(-2000, -2000, 6000, 6000); }
  // the outside of the shape throws its shadow inwards. It is drawn far off the canvas, so only the soft shadow is seen
  const cast = (color: string, blur: number, x: number, y: number) => { g.save(); g.setTransform(T.a, T.b, T.c, T.d, T.e - 20000, T.f); g.shadowColor = color; g.shadowBlur = blur * k; g.shadowOffsetX = 20000 + x * k; g.shadowOffsetY = y * k; g.beginPath(); g.rect(from[0] - 130, from[1] - 130, to[0] - from[0] + 260, to[1] - from[1] + 260); path(g); g.fillStyle = '#000'; g.fill('evenodd'); g.restore(); };
  cast(SHADOW, 46, -13, -17); if (k > .2) cast('rgba(255,255,255,.95)', 9, 9, 10); g.restore();
}
/** A bright, soft-edged streak along a line of [x, y], the glossy touch every part shares. */
export function streak(g: Ctx, p: readonly (readonly number[])[], w: number) {
  if (Math.hypot(g.getTransform().a, g.getTransform().b) < .3) return; const n = p.length;
  g.save(); g.fillStyle = '#fff'; for (const [k, o] of [[1.5, .22], [1.15, .35], [.75, .9]]) { g.globalAlpha = o; limb(g, p.map((q, i) => [q[0], q[1], w * k * Math.sin(Math.PI * (i + .7) / (n + .4)) ** .55])); g.fill(); } g.restore();
}
