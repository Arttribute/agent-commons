import { box, curve, dot, line, poly, trace, type Ctx, type Pt } from './geo';
import { clay, surface, tone } from './clay';
import type { FullLook } from './look';

export type ToolName = 'wrench' | 'lens' | 'pencil' | 'brush' | 'clapper' | 'pointer' | 'baton' | 'card';
/** Distance from the hand to the working end, in drawing units. */
export const REACH: Record<ToolName, number> = { wrench: 215, lens: 125, pencil: 125, brush: 135, clapper: 95, pointer: 150, baton: 150, card: 110 };

// Every tool stands upright with the hand at 0, 0 and its working end up.
const P = (g: Ctx, q: Pt[], fill: string | CanvasGradient, ink: string, w: number) => { poly(g, q); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = ink; g.lineWidth = w; g.fillStyle = fill; g.fill(); g.stroke(); };
const arc = (x: number, y: number, r: number, a: number, b: number, n = 26): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const t = (a + (b - a) * i / n) * Math.PI / 180; return [x + Math.cos(t) * r, y + Math.sin(t) * r]; });

/** clap: 0 shut, 1 open. state: what the card says. */
export function drawTool(g: Ctx, name: ToolName, l: FullLook, o: { clap?: number; flip?: number; mark?: 'ask' | 'yes' | 'no'; pulse?: number; wet?: string } = {}) {
  const { ink, paper, tool, accent, shade } = l.colors, W = 19 * l.line, soft = l.finish === 'clay', body: string | CanvasGradient = soft ? clay(g, tool, -40, 0, 40, 60, .24) : tool, sh = soft ? '' : shade || (tool === paper ? '' : 'rgba(0,0,0,.14)');
  if (name === 'wrench') {
    // traced from the skill auditor: jaws up, ring below
    const X = -38, head = arc(X, -262, 100, 118, 247), jaw: Pt[] = [[X - 34, -364], [X - 34, -268], [X + 34, -268], [X + 34, -364]], right = arc(X, -262, 100, 293, 422), ring = arc(X, 210, 76, -62, 242, 34);
    const all = [...head, ...jaw, ...right, ...ring];
    g.save(); g.translate(0, -26); g.miterLimit = 3; const cut = (fill: string | CanvasGradient) => { poly(g, all); g.lineJoin = 'miter'; g.strokeStyle = ink; g.lineWidth = 27 * l.line / 1.35; g.fillStyle = fill; g.fill(); g.stroke(); }; cut(soft ? clay(g, tool, X - 90, -330, X + 90, 260, .3) : body);
    if (sh) { g.save(); poly(g, all); g.clip(); g.fillStyle = sh; g.fillRect(X + 6, -180, 60, 320); poly(g, [...arc(X, -262, 100, 0, 170), ...arc(X - 8, -278, 88, 170, 0)]); g.fill(); poly(g, [...arc(X, 210, 80, -80, 130), ...arc(X - 14, 200, 66, 130, -80)]); g.fill(); g.restore(); cut('rgba(0,0,0,0)'); }
    line(g, ink, 7, X - 14, -140, X - 14, 96); line(g, ink, 7, X + 10, -140, X + 10, 96); line(g, ink, 7, X - 14, -140, X - 8, -147, X + 4, -147, X + 10, -140); line(g, ink, 7, X - 14, 96, X + 10, 96); line(g, ink, 6, X - 14, -60, X + 10, -60); line(g, ink, 6, X - 14, 50, X + 10, 50);
    line(g, ink, 6, X - 92, -238, X - 40, -238); line(g, ink, 6, X + 40, -238, X + 92, -238); line(g, ink, 5, X, -256, X + 2, -196);
    dot(g, X, 210, 45, ink); poly(g, Array.from({ length: 16 }, (_, i) => [X + Math.sin(i * .3927) * (i % 2 ? 25 : 31), 210 - Math.cos(i * .3927) * (i % 2 ? 25 : 31)] as Pt)); g.fillStyle = paper; g.fill(); g.restore();
  } else if (name === 'lens') {
    P(g, [[-13, 40], [-13, -52], [13, -52], [13, 40]], body, ink, W); dot(g, 0, -112, 67, ink); dot(g, 0, -112, 48, paper); g.save(); g.globalAlpha = .16; dot(g, 0, -112, 48, soft ? tone(accent, .2) : accent); g.restore(); line(g, ink, 8, -26, -126, -14, -138);
  } else if (name === 'pencil') {
    P(g, [[-19, 66], [-19, -74], [0, -122], [19, -74], [19, 66]], body, ink, W * .84); g.fillStyle = accent; g.fillRect(-11, 44, 22, 16); line(g, ink, 8, -19, -72, 19, -72); line(g, ink, 8, -17, 38, 17, 38); poly(g, [[-9, -100], [0, -125], [9, -100]]); g.fillStyle = ink; g.fill();
  } else if (name === 'brush') {
    P(g, [[-10, 78], [-14, -56], [14, -56], [10, 78]], body, ink, W * .8); P(g, [[-19, -48], [-19, -72], [19, -72], [19, -48]], paper, ink, W * .7); P(g, curve([[-19, -76], [-25, -98], [-6, -136], [22, -104], [19, -76]], 5) as Pt[], o.wet ?? accent, ink, W * .7);
  } else if (name === 'pointer' || name === 'baton') {
    line(g, ink, 15, 0, 60, 0, -146); if (name === 'pointer') { dot(g, 0, -146, 17, ink); dot(g, 0, -146, 9, accent); } else { dot(g, 0, 62, 17, ink); }
  } else if (name === 'clapper') {
    g.save(); g.translate(4, -112); P(g, box(178, 112, 14).map(p => [p[0], p[1] + 14]), body, ink, W * .84); line(g, ink, 7, -66, 10, 66, 10); line(g, ink, 7, -66, 38, 20, 38); dot(g, 54, 38, 9, accent);
    g.translate(-80, -46); g.rotate(-(o.clap ?? 0) * .5); g.translate(80, 0); poly(g, box(178, 30, 8)); g.fillStyle = paper; g.fill(); g.save(); g.clip(); g.fillStyle = ink; for (let i = -2; i < 3; i++) { poly(g, [[i * 42 - 6, 20], [i * 42 + 14, -20], [i * 42 + 34, -20], [i * 42 + 14, 20]]); g.fill(); } g.restore(); P(g, box(178, 30, 8), 'rgba(0,0,0,0)', ink, W * .7); g.restore();
  } else {
    g.save(); g.translate(-6, -124); P(g, box(150, 176, 24), soft ? clay(g, paper, -60, -80, 70, 90, .12) : paper, ink, W); const m = o.mark ?? 'ask', k = 1 + (o.pulse ?? 0) * .05; g.scale(k * (o.flip ?? 1), k);
    if (m === 'yes') line(g, accent, 22, -36, 0, -10, 28, 40, -32); else if (m === 'no') { line(g, ink, 20, -28, -28, 28, 28); line(g, ink, 20, 28, -28, -28, 28); }
    else { g.strokeStyle = accent; g.lineWidth = 20; g.lineCap = g.lineJoin = 'round'; poly(g, curve([[-26, -26], [-18, -48], [4, -56], [26, -42], [24, -18], [4, 0], [0, 20]], 6), false); g.stroke(); dot(g, 0, 50, 12.5, accent); }
    g.restore();
  }
}
/** Things held with both hands. */
/** The laptop, seen from behind: its screen and keys face the mascot, and the hands type behind the lid. glow: 0..1, how bright the screen is. */
export function drawLaptop(g: Ctx, l: FullLook, glow: number) {
  const { ink, paper, accent, tool } = l.colors, W = 21 * l.line, c = tool === paper ? paper : tool, edge = (a: Pt[], r: number): Pt[] => a.flatMap((p, i) => { const q = a[(i + a.length - 1) % a.length], n = a[(i + 1) % a.length], at = (t: Pt, k: number): Pt => { const d = Math.hypot(t[0] - p[0], t[1] - p[1]) || 1; return [p[0] + (t[0] - p[0]) / d * k, p[1] + (t[1] - p[1]) / d * k]; }, A = at(q, r), B = at(n, r); return Array.from({ length: 9 }, (_, k) => { const t = k / 8, u = 1 - t; return [u * u * A[0] + 2 * u * t * p[0] + t * t * B[0], u * u * A[1] + 2 * u * t * p[1] + t * t * B[1]] as Pt; }); });
  const lid = edge([[-134, -70], [134, -70], [126, 52], [-126, 52]], 24), base = edge([[-146, 50], [146, 50], [138, 70], [-138, 70]], 9), draw = (q: Pt[], fill: () => void) => { poly(g, q); g.lineJoin = 'round'; g.strokeStyle = ink; g.lineWidth = W; g.stroke(); fill(); };
  draw(base, () => { g.fillStyle = ink; g.fill(); });
  draw(lid, () => { if (l.finish === 'clay') surface(g, x => trace(x, lid), c, [-134, -70], [134, 52], .7); else { g.fillStyle = c; g.fill(); } });
  // a small badge in the shape of the head, lit while the screen works
  g.save(); g.translate(0, -8); poly(g, box(52, 42, 12)); g.fillStyle = ink; g.fill(); poly(g, box(36, 26, 6)); g.fillStyle = accent; g.globalAlpha = .55 + .45 * glow; g.fill(); g.restore();
}
export function drawPad(g: Ctx, l: FullLook, press: number) {
  const { ink, paper, accent } = l.colors; P(g, curve([[-96, -40], [0, -36], [96, -40], [128, 6], [122, 50], [92, 44], [56, 26], [-56, 26], [-92, 44], [-122, 50], [-128, 6]], 6, true) as Pt[], l.finish === 'clay' ? clay(g, paper, -90, -44, 80, 54, .22) : paper, ink, 18 * l.line);
  line(g, ink, 11, -58, -8, -26, -8); line(g, ink, 11, -42, -24, -42, 8); dot(g, 30, -2, 8 + (press === 0 ? 3 : 0), press === 0 ? accent : ink); dot(g, 54, -16, 8 + (press === 1 ? 3 : 0), press === 1 ? accent : ink);
}
