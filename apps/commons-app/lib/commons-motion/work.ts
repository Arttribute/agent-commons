import { clamp, mix } from './springs';
import { box, curve, dot, line, poly, rr, type Ctx, type Pt } from './geo';
import type { ExpressionName } from './face';
import type { FullLook } from './look';
import type { ToolName } from './tools';

/** Every kind of job the mascot can act out. */
export type WorkKind = 'search' | 'read' | 'write' | 'code' | 'image' | 'video' | 'game' | 'data' | 'fix' | 'check' | 'music' | 'team';
export type WorkStage = 'start' | 'work' | 'nearly' | 'done' | 'failed';
/** Eyes, tool in hand and a rough length in seconds. type and pad use both hands. */
export const WORK: Record<WorkKind, { face: ExpressionName; tool: ToolName | null; hands?: 'type' | 'pad'; seconds: number }> = {
  search: { face: 'search', tool: 'lens', seconds: 8 }, read: { face: 'read', tool: 'pointer', seconds: 10 }, write: { face: 'write', tool: 'pencil', seconds: 15 },
  code: { face: 'code', tool: null, hands: 'type', seconds: 25 }, image: { face: 'image', tool: 'brush', seconds: 20 }, video: { face: 'video', tool: 'clapper', seconds: 90 },
  game: { face: 'game', tool: null, hands: 'pad', seconds: 60 }, data: { face: 'data', tool: 'pointer', seconds: 12 }, fix: { face: 'fix', tool: 'wrench', seconds: 20 },
  check: { face: 'check', tool: 'pencil', seconds: 12 }, music: { face: 'music', tool: 'baton', seconds: 30 }, team: { face: 'team', tool: null, seconds: 30 },
};
/** Words for a status line or speech bubble. Use your own if you like. */
export const WORK_LINES: Record<WorkKind, Record<WorkStage, string>> = (() => {
  const l = (start: string, work: string, done: string): Record<WorkStage, string> => ({ start, work, nearly: 'Almost done.', done, failed: 'That did not work. Want me to try again?' });
  return {
    search: l('Looking that up.', 'Searching.', 'Found it.'), read: l('Opening it.', 'Reading.', 'Finished reading.'), write: l('Starting a draft.', 'Writing.', 'The draft is ready.'),
    code: l('Opening the editor.', 'Writing the code.', 'The code is ready.'), image: l('Getting the brushes.', 'Making your image.', 'Here is your image.'), video: l('Setting up the first scene.', 'Making your video. This one takes a while.', 'Your video is ready.'),
    game: l('Setting up the level.', 'Building your game.', 'Ready to play.'), data: l('Collecting the numbers.', 'Working through the data.', 'Here is what the data says.'), fix: l('Finding the problem.', 'Fixing it.', 'Fixed.'),
    check: l('Starting the checks.', 'Checking each point.', 'All checked.'), music: l('Counting in.', 'Making your track.', 'Have a listen.'), team: l('Calling another agent.', 'Working on it together.', 'We are done.'),
  };
})();
const NAMES: [RegExp, WorkKind][] = [[/(search|browse|lookup|find|crawl|query_web|google)/, 'search'], [/(test|lint|verify|check|audit|review|validat)/, 'check'], [/(fix|repair|debug|patch)/, 'fix'], [/(video|film|animat|clip)/, 'video'], [/(image|picture|photo|draw|paint|design|logo)/, 'image'], [/(game|level|sprite)/, 'game'], [/(music|song|audio|sound|melody)/, 'music'], [/(sql|data|chart|analy|spreadsheet|csv|metric)/, 'data'], [/(agent|delegate|handoff|team|collab)/, 'team'], [/(code|bash|shell|python|exec|run|terminal|deploy|build)/, 'code'], [/(write|draft|edit|create|compose|email|note)/, 'write'], [/(read|fetch|open|get|load|document|file)/, 'read']];
/** Guess the kind of work from a tool's name, such as web_search or generate_image. */
export const kindForTool = (name: string): WorkKind => { const n = name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase(); return NAMES.find(([r]) => r.test(n))?.[1] ?? 'code'; };

/** What the window shows, drawn in a w by h box from 0, 0. t: seconds of work, p: progress. */
export interface ScreenState { t: number; p: number; l: FullLook }
export const GREY = 'rgba(128,128,136,.3)';
const LINES = [.82, .6, .9, .7, .45, .86, .64, .78, .5, .88];
const CODE: [number, number, boolean][] = [[0, .5, false], [1, .42, true], [1, .6, false], [2, .36, true], [2, .5, false], [1, .2, false], [0, .3, false], [0, .56, true], [1, .5, false], [1, .34, false], [0, .16, false]];
const PATHS: Record<'sun' | 'hill' | 'tree', Pt[]> = {
  sun: Array.from({ length: 30 }, (_, i) => { const a = i / 29 * 12, r = .02 + .085 * i / 29; return [.74 + Math.cos(a) * r, .26 + Math.sin(a) * r * 1.25]; }),
  hill: curve([[.06, .84], [.18, .62], [.32, .48], [.46, .62], [.58, .74], [.7, .62], [.82, .56], [.94, .72]], 6) as Pt[],
  tree: [[.24, .86], [.24, .7], [.2, .62], [.28, .62], [.24, .7]],
};
/** Draws for the first part of each stroke, then travels to the next one, so the hand never jumps. */
const DRAW = .8, ORDER = ['hill', 'sun', 'tree'] as const;
const strokesAt = (t: number) => { const n = (t * .5) % 3.6; return ORDER.map((k, i) => ({ k, f: clamp((n - i) / DRAW) })); };
const go = (a: Pt, b: Pt, k: number): Pt => { const e = smooth(clamp(k)); return [mix(a[0], b[0], e), mix(a[1], b[1], e)]; };
/** Where the tip of the tool should be, 0..1 across the window. Always a continuous path. */
export function tipAt(kind: WorkKind, t: number, p: number): Pt {
  if (kind === 'search') { const r = Math.floor(t / 1.5), k = (t % 1.5) / 1.05; return go(SPOT[r % 6], SPOT[(r + 1) % 6], k); }
  if (kind === 'write') { const n = t * .55, i = Math.floor(n) % 5, u = n % 1, y = (r: number) => .27 + (r % 5) * .14, end: Pt = [.1 + LINES[i] * .8, y(i)]; return u < DRAW ? [.1 + LINES[i] * .8 * u / DRAW, y(i) + Math.sin(t * 15) * .007 * Math.min(1, u * 8, (DRAW - u) * 8)] : go(end, [.1, y(i + 1)], (u - DRAW) / (1 - DRAW)); }
  if (kind === 'read') { const u = (t * .5) % 1; return u < DRAW ? [.12 + .72 * smooth(u / DRAW), .52] : go([.84, .52], [.12, .52], (u - DRAW) / (1 - DRAW)); }
  if (kind === 'image') { const n = (t * .5) % 3.6, i = Math.min(2, Math.floor(n)), q = PATHS[ORDER[i]], u = n - i, next = PATHS[ORDER[(i + 1) % 3]][0]; if (u < DRAW) { const x = u / DRAW * (q.length - 1), a = Math.floor(x), b = Math.min(q.length - 1, a + 1); return [mix(q[a][0], q[b][0], x - a), mix(q[a][1], q[b][1], x - a)]; } return go(q[q.length - 1], next, (u - DRAW) / (i === 2 ? 1.6 - DRAW : 1 - DRAW)); }
  if (kind === 'data') { const n = t / 1.3, i = Math.floor(n) % 5, u = n % 1, x = (k: number) => .17 + (k % 5) * .165, top = (k: number) => 1 - BAR(k % 5, t) - .1; return go([x(i + 4), n < 1 ? top(0) : top(i + 4)], [x(i), top(i)], n < 1 ? 1 : u / .34); }
  if (kind === 'fix') return [.5, .5];
  if (kind === 'check') { const n = t * .62, i = Math.floor(n) % 4, u = n % 1, y = (k: number) => .24 + (k % 4) * .19, a: Pt = [.12, y(i)], b: Pt = [.16, y(i) + .04], c: Pt = [.26, y(i) - .056]; return u < .22 ? go(a, b, u / .22) : u < .5 ? go(b, c, (u - .22) / .28) : go(c, [.12, y(i + 1)], (u - .5) / .4); }
  if (kind === 'music') return [.5 + Math.sin(t * 2.8) * .24, .4 + Math.sin(t * 5.6) * .13];
  return [.6, .5 + p * 0];
}
const SPOT: Pt[] = [[.3, .34], [.72, .3], [.5, .62], [.78, .7], [.26, .72], [.6, .4]];
const smooth = (x: number) => x * x * (3 - 2 * x);
const BAR = (i: number, t: number) => { const h = [.34, .52, .42, .66, .74][i], n = t / 1.3; return h * smooth(clamp((n - i - .34) / .6)) + Math.sin(n * .9 + i * 2) * .045 * clamp((n - 5) / 2); };

export function drawWork(g: Ctx, kind: WorkKind, w: number, h: number, s: ScreenState) {
  const { ink, paper, accent } = s.l.colors, { t, p } = s, X = (x: number) => x * w, Y = (y: number) => y * h; g.save();
  if (kind === 'search') {
    const n = Math.floor(t / 1.5); for (let i = 0; i < 6; i++) { const [a, b] = SPOT[i], hit = i === (n + 1) % 6 && t % 1.5 > .95; rr(g, X(a) - 38, Y(b) - 24, 76, 48, 10); g.fillStyle = hit ? accent : GREY; g.fill(); if (hit) { line(g, paper, 6, X(a) - 22, Y(b) - 6, X(a) + 20, Y(b) - 6); line(g, paper, 6, X(a) - 22, Y(b) + 9, X(a) + 4, Y(b) + 9); } }
  } else if (kind === 'read') {
    const n = t * .5, r = Math.floor(n), gap = .16, sl = smooth(clamp((n % 1 - DRAW) / (1 - DRAW))); for (let i = -4; i < 5; i++) { const y = .52 + (i - sl) * gap, k = LINES[(r + i + 40) % 10]; if (y < .06 || y > .96) continue; line(g, GREY, 13, X(.1), Y(y), X(.1 + k * .8), Y(y)); if (i === 0) line(g, accent, 13, X(.1), Y(y), X(.1 + Math.min(k * .8, .8 * smooth(clamp((n % 1) / DRAW)))), Y(y)); }
  } else if (kind === 'write') {
    const n = t * .55, i0 = Math.floor(n) % 5; for (let i = 0; i <= i0; i++) { const f = i < i0 ? 1 : clamp((n % 1) / DRAW), e = LINES[i] * .8 * f, q: Pt[] = []; for (let x = 0; x <= e * w; x += 5) q.push([X(.1) + x, Y(.27 + i * .14) + Math.sin(x * .42 + i) * 5 * (Math.sin(x * .11 + i * 2) * .4 + .6)]); if (q.length > 1) { poly(g, q, false); g.strokeStyle = i % 4 === 0 ? accent : ink; g.lineWidth = 7; g.lineCap = g.lineJoin = 'round'; g.stroke(); } }
  } else if (kind === 'code') {
    const n = t * 1.5, top = Math.max(0, Math.floor(n) - 5); for (let i = top; i <= Math.floor(n); i++) { const [d, k, c] = CODE[i % CODE.length], y = .15 + (i - top) * .145, f = i === Math.floor(n) ? n % 1 : 1, x = .1 + d * .09; line(g, c ? accent : ink, 11, X(x), Y(y), X(x + k * f), Y(y)); if (f < 1) { g.fillStyle = ink; g.fillRect(X(x + k * f) + 12, Y(y) - 11, 7, 22); } }
  } else if (kind === 'image') {
    for (const { k, f } of strokesAt(t)) { const q = PATHS[k], n = Math.floor(f * (q.length - 1)); if (n < 1) continue; const z = q.slice(0, n + 1).map(a => [X(a[0]), Y(a[1])]); g.lineCap = g.lineJoin = 'round'; if (k === 'hill') { g.fillStyle = GREY; poly(g, [...z, [z[n][0], Y(.94)], [z[0][0], Y(.94)]]); g.fill(); } poly(g, z, false); g.strokeStyle = k === 'sun' ? accent : ink; g.lineWidth = k === 'sun' ? 17 : 12; g.stroke(); }
  } else if (kind === 'video') {
    const f = Math.floor(t / 2.2) % 3, u = (t % 2.2) / 2.2; rr(g, X(.06), Y(.08), w * .88, h * .62, 12); g.fillStyle = GREY; g.fill(); g.save(); g.clip();
    if (f === 0) { dot(g, X(.25 + u * .5), Y(.34), 30, accent); poly(g, [[X(0), Y(.72)], [X(.3), Y(.42)], [X(.55), Y(.72)], [X(.72), Y(.52)], [X(1), Y(.72)]]); g.fillStyle = ink; g.fill(); }
    else if (f === 1) { for (let i = 0; i < 3; i++) { rr(g, X(.16 + i * .26), Y(.5 - (i + u) * .07), 46, h * .4, 8); g.fillStyle = i === 1 ? accent : ink; g.fill(); } }
    else { g.translate(X(.5), Y(.4)); g.rotate(-.1 + u * .2); g.scale(1 + u * .25, 1 + u * .25); head(g, s.l, 1); }
    g.restore(); for (let i = 0; i < 6; i++) { rr(g, X(.06 + i * .15), Y(.79), w * .125, h * .13, 6); g.fillStyle = i < Math.max(1, p * 6.2) ? accent : GREY; g.fill(); }
  } else if (kind === 'game') {
    const sc = t * 74, y0 = Y(.76), j = t % 1.5, jump = j < .75 ? Math.sin(j / .75 * Math.PI) * h * .3 : 0; line(g, ink, 10, X(.05), y0, X(.95), y0);
    for (let i = 0; i < 4; i++) { const x = ((i * 111 - sc) % 444 + 444) % 444 - 40; if (x > 8 && x < w - 28) { g.fillStyle = ink; rr(g, x, y0 - 32, 26, 32, 4); g.fill(); } const c = ((i * 111 + 55 - sc) % 444 + 444) % 444 - 40; if (c > 14 && c < w - 14 && (c > X(.3) || c < 0)) dot(g, c, y0 - 88, 10, accent); }
    g.translate(X(.26), y0 - 32 - jump); g.rotate(jump ? -.12 : 0); g.scale(.62, .62); head(g, s.l, 1);
  } else if (kind === 'data') {
    line(g, ink, 9, X(.08), Y(.92), X(.94), Y(.92)); for (let i = 0; i < 5; i++) { const b = BAR(i, t) * h, bw = w * .105; if (b > 5) { rr(g, X(.17 + i * .165) - bw / 2, Y(.9) - b, bw, b, 6); g.fillStyle = i === 3 ? accent : ink; g.fill(); } }
  } else if (kind === 'fix') {
    g.translate(X(.5), Y(.5)); const gear = (r: number, n: number, a: number, c: string) => { g.save(); g.rotate(a); g.fillStyle = c; for (let i = 0; i < n; i++) { g.rotate(6.2832 / n); rr(g, -11, -r - 16, 22, 30, 5); g.fill(); } dot(g, 0, 0, r, c); g.restore(); };
    g.save(); g.translate(-96, -66); gear(34, 8, -turn(t) * 1.6, GREY); dot(g, 0, 0, 13, paper); g.restore(); g.save(); g.translate(98, 62); gear(34, 8, -turn(t) * 1.6 + .3, GREY); dot(g, 0, 0, 13, paper); g.restore();
    gear(62, 11, turn(t), ink); dot(g, 0, 0, 44, paper); g.rotate(turn(t)); poly(g, Array.from({ length: 6 }, (_, i) => [Math.cos(i * 1.0472) * 30, Math.sin(i * 1.0472) * 30])); g.fillStyle = accent; g.fill();
  } else if (kind === 'check') {
    const n = t * .62, c = Math.floor(n) % 4; for (let i = 0; i < 4; i++) { const y = Y(.2 + i * .19); rr(g, X(.09), y - 15, 30, 30, 8); g.strokeStyle = ink; g.lineWidth = 7; g.stroke(); line(g, GREY, 12, X(.27), y, X(.27 + LINES[i + 2] * .66), y); const f = i < c ? 1 : i === c ? clamp((n % 1) / .5) : 0; if (f > .02) { const a = smooth(clamp(f / .44)), b = smooth(clamp((f - .44) / .56)), x0 = X(.09) + 6; line(g, accent, 10, x0, y - 2, x0 + 9 * a, y - 2 + 11 * a); if (b) line(g, accent, 10, x0 + 9, y + 9, x0 + 9 + 24 * b, y + 9 - 30 * b); } }
  } else if (kind === 'music') {
    for (let i = 0; i < 4; i++) line(g, GREY, 5, X(.05), Y(.26 + i * .14), X(.95), Y(.26 + i * .14)); for (let i = 0; i < 5; i++) { const x = ((i * 74 - t * 46) % 370 + 370) % 370 - 20, y = Y(.68 - ((i * 3) % 5) * .1) + Math.sin(t * 5 + i) * 3; if (x < 14 || x > w - 26) continue; const c = i % 3 ? ink : accent; g.fillStyle = c; g.beginPath(); g.ellipse(x, y, 15, 11, -.35, 0, 7); g.fill(); line(g, c, 6, x + 13, y - 3, x + 13, y - 48, x + 25, y - 38); }
  } else {
    const who = Math.floor(t / 1.6) % 2; for (let i = 0; i < 2; i++) { g.save(); g.translate(X(i ? .74 : .26), Y(.68) + (who === i ? Math.sin(t * 9) * 3 : 0)); g.scale(i ? 1 : -1, 1); head(g, i ? s.l : { ...s.l, colors: { ...s.l.colors, paper: accent } }, 1.3); g.restore(); const u = clamp((t % 1.6) / .3); if (who === i) { const x = X(i ? .66 : .34), y = Y(.24); g.save(); g.translate(x, y); g.scale(u, u); poly(g, box(92, 44, 16)); g.fillStyle = ink; g.fill(); for (let k = 0; k < 3; k++) dot(g, (k - 1) * 20, Math.sin(t * 10 - k) * 3, 5.5, paper); g.restore(); } }
  }
  g.restore();
}
/** How far the wrench has turned: a steady pull, then a quick reset. */
export const turn = (t: number) => { const n = Math.floor(t / 1.3), u = (t % 1.3) / 1.3; return (n + smooth(clamp(u / .62))) * 1.0472; };
export const swing = (t: number) => { const u = (t % 1.3) / 1.3; return u < .62 ? smooth(u / .62) : 1 - smooth((u - .62) / .38); };
/** A small version of the mascot's head for scenes inside the window. */
export function head(g: Ctx, l: FullLook, k: number) {
  const { ink, paper } = l.colors; g.save(); g.scale(k, k); poly(g, box(92, 72, 18).map(q => [q[0] + 9, q[1] + 1] as Pt)); g.fillStyle = ink; g.fill(); poly(g, box(80, 68, 17).map(q => [q[0] - 1, q[1]] as Pt)); g.fill(); poly(g, box(66, 54, 12).map(q => [q[0] - 2, q[1]] as Pt)); g.fillStyle = paper; g.fill();
  g.fillStyle = ink; g.beginPath(); g.ellipse(-19, 0, 4, 9, 0, 0, 7); g.ellipse(17, 0, 4, 9, 0, 0, 7); g.fill(); g.strokeStyle = ink; g.lineWidth = 3.5; g.lineCap = 'round'; g.beginPath(); g.arc(-1, 0, 7, .1, 3.04); g.stroke(); g.restore();
}
