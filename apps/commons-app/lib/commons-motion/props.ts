import { clamp, mix } from './springs';
import { curve, dot, limb, line, poly, ribbon, soften, trace, type Ctx, type Pt } from './geo';
import { clay, gloss, light, streak, surface, tone } from './clay';
import { pen, shape, smoothed } from './figure';
import type { FullLook } from './look';

// The things the characters own, drawn in the coordinates of their drawings so that every part stays where it was traced.
type Q = number[][];
const P = (q: Q) => q as Pt[], arc = (x: number, y: number, r: number, ry = r, n = 44): Pt[] => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * 6.2832) * r, y + Math.sin(i / n * 6.2832) * ry]);
/** Runs draw() in the coordinates of a drawing. (mid, ground) lands on (620, 1085). A flipped drawing mirrors x, so its light swaps sides too. */
function within(g: Ctx, mid: number, ground: number, s: number, flip: boolean, draw: () => void) { g.save(); g.translate(620, 1085); g.scale(flip ? -s : s, s); g.translate(-mid, -ground); if (flip) light.x *= -1; draw(); if (flip) light.x *= -1; g.restore(); }
const ellipse = (g: Ctx, x: number, y: number, a: number, b: number, c: string | CanvasGradient, r = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, r, 0, 7); g.fill(); };
/** A ball with a highlight. */
function ball(g: Ctx, l: FullLook, x: number, y: number, r: number, c: string, w: number) { shape(g, l, arc(x, y, r), c, .5, w); if (l.finish === 'clay') { g.save(); g.globalAlpha *= .95; ellipse(g, x - r * .34 * light.x, y - r * .38, r * .25, r * .17, '#fff', -.6 * light.x); g.restore(); } }

// ---- Lever ------------------------------------------------------------------------------------------------------------------------------
/** How much closer the lever stands than in the drawing, so that he reaches it with a relaxed arm. */
const LEVER = 40;
/** Where the hand rests on the knob, in stage units, for a lever pushed by `a` radians. */
export const leverHand = (a: number): Pt => { const c = Math.cos(a), s = Math.sin(a), x = 905 - 946, y = 742 - 887, X = 946 + x * c - y * s - 27, Y = 887 + x * s + y * c - 21; return [LEVER + 620 + (575 - X) * 1.07, 1085 - (1010 - Y) * 1.07]; };
export function drawLever(g: Ctx, l: FullLook, a: number, knobOnly: boolean) {
  const { ink, paper, prop } = l.colors, W = 21 * l.line / 1.07; g.save(); g.translate(LEVER, 0); within(g, 575, 1010, 1.07, true, () => {
    if (!knobOnly) {
      const body = soften(P([[854, 849], [1012, 847], [1079, 946], [1079, 1006], [812, 1006]]), [8, 8, 8, 4, 4]); shape(g, l, body, paper, .7, W);
      const side = soften(P([[859, 866], [896, 950], [896, 999], [821, 999]]), 3); poly(g, side); g.fillStyle = l.finish === 'clay' ? clay(g, tone(paper, -.24), 820, 860, 900, 1000, .14) : tone(paper, -.24); g.fill();
      g.strokeStyle = ink; g.lineCap = g.lineJoin = 'round'; g.lineWidth = W * .8; poly(g, [[858, 858], [899, 950], [899, 1004]], false); g.stroke();
      pen(g, ink, 5, [832, 993, 852, 960], [846, 995, 872, 952], [860, 996, 882, 960], [874, 997, 888, 974], [843, 926, 854, 908], [842, 944, 858, 918]); pen(g, ink, 6, [952, 948, 1058, 946]); pen(g, ink, 5, [920, 949, 938, 949]);
      dot(g, 933, 980, 10, ink); dot(g, 1044, 978, 10, ink); dot(g, 884, 992, 5, ink); ellipse(g, 946, 887, 54, 29, ink); ellipse(g, 946, 886, 41, 19, l.finish === 'clay' ? clay(g, paper, 905, 868, 990, 905) : paper); ellipse(g, 946, 887, 29, 12, ink);
    }
    g.translate(946, 887); g.rotate(a); g.translate(-946, -887);
    if (!knobOnly) { line(g, ink, 40, 912, 770, 945, 884); g.save(); g.lineCap = 'butt'; const q = g.createLinearGradient(908, 830, 944, 820); q.addColorStop(0, tone(paper, light.x > 0 ? .1 : -.24)); q.addColorStop(1, tone(paper, light.x > 0 ? -.24 : .1)); g.strokeStyle = l.finish === 'clay' ? q : paper; g.lineWidth = 19; g.beginPath(); g.moveTo(912, 770); g.lineTo(944, 881); g.stroke(); g.restore(); pen(g, ink, 4, [917, 800, 926, 832]); }
    ball(g, l, 905, 742, 36, prop, W);
  }); g.restore();
}

// ---- Game pad ----------------------------------------------------------------------------------------------------------------------------
const mir = (q: Pt[]) => [...q].reverse().map(p => [-p[0], p[1]] as Pt), whole = (q: Pt[]) => [...q, ...mir(q)];
const PAD_TOP = whole(curve([[0, -27], [30, -27], [42, -34], [58, -50], [84, -56], [110, -46], [127, -20], [130, 8], [120, 34], [102, 51], [78, 54], [58, 42], [44, 23], [30, 20], [0, 20]], 5) as Pt[]), PAD_LOW = whole(curve([[0, 0], [40, 6], [120, -6], [131, 24], [124, 56], [108, 82], [86, 84], [68, 66], [50, 46], [0, 43]], 5) as Pt[]);
const GLOVE = smoothed(P([[-156, 21], [-158, -8], [-147, -42], [-127, -69], [-107, -77], [-92, -68], [-92, -49], [-109, -31], [-123, -11], [-128, 12], [-125, 33], [-113, 47], [-96, 52], [-84, 65], [-87, 79], [-101, 86], [-124, 81], [-144, 67], [-154, 47]]), 6), FINGER = smoothed(P([[-84, -44], [-82, -66], [-62, -80], [-40, -76], [-34, -57], [-41, -40], [-62, -32]]), 6);
/** x, y: middle of the pad on the stage. grip: how much each hand holds it. press: how far each thumb is down. */
export function drawGamepad(g: Ctx, l: FullLook, x: number, y: number, k: number, tilt: number, grip: [number, number], press: [number, number], hit: number, readable: number, roll: [Pt, Pt], tap: [number, number]) {
  const { ink, paper, prop } = l.colors, W = 21 * l.line / .88 * .92; g.save(); g.translate(x, y); g.rotate(tilt); g.scale(.88 * k, .88 * k);
  const glove = (m: number, a: number, q: Pt[], fill = paper) => { if (a <= .02) return; g.save(); g.globalAlpha *= a; if (m > 0) { g.scale(-1, 1); light.x *= -1; } shape(g, l, q, fill, .55, W); if (m > 0) light.x *= -1; g.restore(); };
  for (const m of [-1, 1]) { const a = m < 0 ? 0 : 1, lift = tap[a]; glove(m, grip[a], FINGER.map(p => { const u = clamp((-34 - p[1]) / 40); return [p[0] + lift * 5 * u, p[1] + lift * 9 * u] as Pt; })); }
  poly(g, PAD_LOW); g.fillStyle = l.finish === 'clay' ? clay(g, tone(paper, -.36), -120, -10, 120, 84, .2) : tone(paper, -.3); g.fill(); g.strokeStyle = ink; g.lineWidth = W; g.lineJoin = 'round'; g.stroke(); g.save(); g.clip(); pen(g, ink, 4, [-60, 34, 60, 34], [-82, 62, -62, 48], [-88, 74, -66, 60], [82, 62, 62, 48], [88, 74, 66, 60]); g.restore();
  shape(g, l, PAD_TOP, paper, .6, W);
  g.scale(readable, 1); // the cross stays on the left when the character is mirrored
  shape(g, l, soften(P([[-29, -17], [29, -17], [25, -8], [-25, -8]]), 3), paper, .2, 6); ellipse(g, -80, -10, 38, 33, ink); g.save(); if (l.finish === 'clay') { g.globalAlpha = .3; ellipse(g, -88 , -22, 22, 13, tone(ink, .6), -.4); } g.restore();
  g.save(); g.translate(-80, -10); g.rotate(.1); const c = soften(P([[-9, -25], [9, -25], [9, -8], [27, -8], [27, 8], [9, 8], [9, 25], [-9, 25], [-9, 8], [-27, 8], [-27, -8], [-9, -8]]), 2.5); poly(g, c); g.fillStyle = paper; g.fill(); g.restore();
  [[85, -29], [59, -6], [100, -5], [72, 14]].forEach((p, i) => { const on = i === hit; g.save(); g.translate(p[0], p[1] + (on ? 2 : 0)); g.rotate(-.35); ellipse(g, 0, 0, 15.5, 14, ink); ellipse(g, 0, 0, 9.5, 8.4, on || i === 0 ? prop : paper); g.restore(); });
  dot(g, -21, 6, 9, ink); dot(g, -21, 6, 4.4, paper); shape(g, l, soften(P([[-5, 0], [24, 0], [24, 13], [-5, 13]]), 4), paper, .2, 6); g.scale(readable, 1);
  const drop = (m: number, v: number, [rx, ry]: Pt) => { const q = GLOVE.map(p => { const u = clamp((-6 - p[1]) / 60) * clamp((p[0] + 150) / 40), e = u * u * (3 - 2 * u); return [p[0] + e * (rx * 6 + v * 9), p[1] + e * (ry * 5 + v * 11)] as Pt; }); glove(m, grip[m < 0 ? 0 : 1], q); if (grip[m < 0 ? 0 : 1] > .5) { g.save(); if (m > 0) g.scale(-1, 1); const n: Pt = [-101 + rx * 6 + v * 9, -62 + ry * 5 + v * 11]; pen(g, ink, 4, [n[0] - 5, n[1] - 5, n[0] + 5, n[1] + 1]); g.restore(); } }; drop(-1, press[0], roll[0]); drop(1, press[1], roll[1]);
  for (const m of [-1, 1]) if (grip[m < 0 ? 0 : 1] > .5) { pen(g, ink, 5, [m * 149, -18, m * 140, -26]); pen(g, ink, 5, [m * 150, 58, m * 138, 50]); }
  g.restore();
}
/** The cable, from behind the front shoe, and the little curl over his head. */
export function drawCable(g: Ctx, l: FullLook, turn: number) { const q = curve([[424, 872], [396, 890], [394, 912], [414, 936], [436, 958], [440, 984], [420, 1000], [392, 1004]].map(p => [620 + (p[0] - 440) * .88 + (1 - turn) * 121, 345.8 + p[1] * .88]), 8), w = 17; limb(g, q.map((p, i) => [...p, w / 2 * (i > q.length - 9 ? .55 + (q.length - i) * .05 : 1)])); g.fillStyle = l.colors.ink; g.fill(); if (l.finish === 'clay') streak(g, q.slice(6, -14).map(p => [p[0] - 2.4 * light.x, p[1] - 2]), 1.5); }
export function drawCurl(g: Ctx, l: FullLook, turn: number, t: number, k: number) { if (k < .02) return; const q = curve([[303, 108, 3], [307, 86, 6], [328, 69, 9], [357, 64, 10], [374, 78, 9], [368, 100, 8], [347, 118, 6], [334, 131, 5], [350, 131, 8], [368, 128, 7], [356, 141, 5], [342, 157, 3]].map(p => [p[0] - 340, p[1] - 110, p[2]]), 8); g.save(); g.translate(mix(620, 532, turn), 443 + Math.sin(t * 1.6) * 5); g.rotate(Math.sin(t * 1.1) * .07); g.scale(.88 * k, .88 * k); poly(g, ribbon(q)); g.fillStyle = l.colors.ink; g.fill(); g.restore(); }

// ---- Guitar --------------------------------------------------------------------------------------------------------------------------------
const FRONT = smoothed(P([[338, 646], [372, 640], [410, 641], [446, 651], [478, 660], [504, 641], [530, 614], [566, 598], [603, 600], [634, 622], [654, 660], [661, 704], [656, 746], [638, 770], [610, 780], [580, 782], [552, 780], [536, 802], [510, 832], [470, 855], [424, 866], [378, 858], [336, 830], [308, 786], [297, 732], [302, 690], [316, 660]]), 6);
const BACK = smoothed(P([[330, 640], [296, 664], [270, 700], [258, 746], [262, 800], [282, 848], [318, 882], [364, 900], [414, 903], [466, 892], [514, 864], [550, 826], [574, 822], [620, 814], [652, 796], [668, 756], [668, 700], [600, 640], [480, 670]]), 6);
const THUMB = smoothed(P([[768, 598], [765, 574], [774, 556], [790, 549], [804, 556], [812, 574], [812, 596], [790, 612]]), 6);
/** hum: 0..1, how hard the strings are played. grip: the far hand on the neck. part: the hand behind the neck and the guitar, or the fingers in front of it. */
export function drawGuitar(g: Ctx, l: FullLook, show: number, dx: number, dy: number, hum: number, t: number, grip: number, slide: number, press: number[]) {
  if (show < .02) return; const { ink, paper, prop, guitar } = l.colors, W = 21 * l.line / 1.02, k = show * show * (3 - 2 * show), soft = l.finish === 'clay'; g.save(); g.translate(dx, dy + (1 - k) * 70);
  within(g, 500, 945, 1.02, true, () => {
    poly(g, BACK); g.fillStyle = soft ? gloss(g, ink, 256, 0, 420, 0, .16, .34) : ink; g.fill(); g.strokeStyle = ink; g.lineWidth = 5; g.stroke(); if (soft) { g.save(); g.globalAlpha *= .8; pen(g, tone(ink, .7), 6, [292, 672, 272, 734]); pen(g, tone(ink, .7), 5, [330, 850, 378, 878]); g.restore(); }
    if (grip > .02) { g.save(); g.globalAlpha *= grip; g.translate(slide * .934, -slide * .356); shape(g, l, THUMB, paper, .4, W); g.restore(); }
    shape(g, l, FRONT, guitar, .85, W);
    // the bridge, half under the strumming arm
    const br = P([[366, 734], [392, 726], [428, 799], [400, 811]]); poly(g, br); g.fillStyle = ink; g.fill(); for (const [a, b] of [[388, 746], [396, 762], [404, 778]]) { g.save(); g.translate(a + 4, b); g.rotate(-.34); g.fillStyle = paper; g.fillRect(-7, -4, 13, 7); g.restore(); }
    // rosette and sound hole
    g.strokeStyle = ink; g.lineWidth = 6; g.beginPath(); g.arc(528, 712, 57, 0, 7); g.stroke(); if (prop !== paper) { g.lineWidth = 6; g.strokeStyle = prop; g.beginPath(); g.arc(528, 712, 50, 0, 7); g.stroke(); } dot(g, 528, 712, 45, ink); if (soft) { g.save(); g.beginPath(); g.arc(528, 712, 45, 0, 7); g.clip(); g.globalAlpha *= .35; ellipse(g, 510, 694, 26, 13, tone(ink, .5), -.5); g.restore(); }
    // neck
    const neck = P([[552, 673], [846, 561], [862, 603], [568, 719]]); if (soft) { g.save(); poly(g, FRONT); g.clip(); g.fillStyle = 'rgba(88,72,150,.2)'; poly(g, neck.map(p => [p[0] + 5, p[1] + 13] as Pt)); g.fill(); g.restore(); } shape(g, l, neck, paper, .4, W * .78);
    for (const [a, b, c, d] of [[612, 650, 630, 694], [672, 627, 690, 671], [736, 603, 753, 646], [762, 593, 779, 636], [786, 584, 803, 627], [822, 570, 839, 612]]) line(g, ink, 6.5, a, b, c, d);
    const s0 = (i: number): Pt => [416 + i * 6, 757 + i * 14], s1 = (i: number): Pt => [852 + i * 3.2, 571 + i * 8.6]; for (let i = 0; i < 4; i++) { const a = s0(i), b = s1(i), n = Math.sin(t * 52 + i * 1.7) * hum * 3.2, m: Pt = [(a[0] + b[0]) / 2 + n, (a[1] + b[1]) / 2 + n * 2.4]; for (const [c, w, clip] of [[ink, 3.4, 0], [paper, 3, 1]] as const) { g.save(); if (clip) { g.beginPath(); g.arc(528, 712, 45, 0, 7); g.clip(); } g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(...a); g.quadraticCurveTo(...m, ...b); g.stroke(); g.restore(); } }
    // headstock, slot and tuning pegs
    const peg = (x: number, y: number, r: number) => { g.save(); g.translate(x, y); g.rotate(r); shape(g, l, soften(P([[-20, -17], [20, -17], [20, 17], [-20, 17]]), 6), paper, .3, W * .62); poly(g, soften(P([[-20, -17], [2, -17], [2, 17], [-20, 17]]), 5)); g.fillStyle = soft ? gloss(g, ink, -20, 0, 6, 0, .3, .3) : ink; g.fill(); g.restore(); };
    for (const [a, b, c, d] of [[862, 536, 866, 552], [908, 508, 914, 524], [902, 600, 908, 616], [944, 586, 950, 602]]) line(g, ink, 13, a, b, c, d); peg(856, 518, -.32); peg(904, 490, -.32); peg(906, 632, -.32); peg(950, 614, -.32);
    shape(g, l, soften(P([[840, 562], [850, 540], [952, 499], [986, 580], [900, 613], [866, 604]]), [6, 14, 12, 10, 12, 6]), guitar, .5, W * .9); const slot = soften(P([[870, 562], [934, 528], [950, 566], [886, 594]]), 5); poly(g, slot); g.fillStyle = ink; g.fill(); g.save(); g.clip(); for (let i = 0; i < 4; i++) line(g, paper, 3.4, 862 + i * 3, 568 + i * 8, 942 + i * 3, 536 + i * 8); g.restore();
if (grip > .02) { // three fingers come round the neck and press the strings, each on its own
      g.save(); g.globalAlpha *= grip; g.translate(slide * .934, -slide * .356); const U: Pt = [.934, -.356], D: Pt = [.356, .934]; for (const i of [2, 1, 0]) { const o = -29 + i * 29, down = press[i], at = (v: number, w = 0): Pt => [812 + U[0] * (o + w) + D[0] * v, 611 + U[1] * (o + w) + D[1] * v], q = curve([[...at(56, -4), 14], [...at(30 - (1 - down) * 3, 3), 15], [...at(4 + (1 - down) * 7, 1 - (1 - down) * 5), 14.5]], 8); limb(g, q, W * .8); g.fillStyle = ink; g.fill(); limb(g, q); g.fillStyle = soft ? clay(g, paper, ...at(-10, -16), ...at(50, 16), .2) : paper; g.fill(); if (soft) streak(g, q.slice(6, -3).map(p => [p[0] - 4 * light.x, p[1] - 3]), 2.4); line(g, ink, 4, ...at(-4 + (1 - down) * 7, -6), ...at(-4 + (1 - down) * 7, 6)); }
      g.restore(); }
  }); g.restore();
}

// ---- Telescope -----------------------------------------------------------------------------------------------------------------------------
/** The telescope looks up by `a` radians more or less. */
export function drawTelescope(g: Ctx, l: FullLook, show: number, t: number, a: number) {
  if (show < .02) return; const { ink, paper, prop } = l.colors, W = 21 * l.line / 1.36, k = show * show * (3 - 2 * show), soft = l.finish === 'clay'; g.save(); g.translate(0, (1 - k) * 60);
  // stars, each on its own slow rhythm
  const star = (x: number, y: number, h: number, w: number, i: number) => { const s = .9 + .1 * Math.sin(t * (1.1 + i * .17) + i * 2), q: Pt[] = []; for (let j = 0; j < 4; j++) { const A = j * Math.PI / 2, B = A + Math.PI / 2, p = (r: number): Pt => [Math.cos(r) * w * s, Math.sin(r) * h * s], u = p(A), v = p(B); for (let n = 0; n < 9; n++) { const e = n / 9, f = 1 - e; q.push([x + f * f * u[0] + e * e * v[0], y + f * f * u[1] + e * e * v[1]]); } } poly(g, q); g.lineJoin = 'round'; g.strokeStyle = ink; g.lineWidth = 9; g.stroke(); g.fillStyle = i === 0 || i === 2 ? prop : paper; g.fill(); pen(g, i === 0 || i === 2 ? '#fff' : ink, 3, [x - 5, y + 3, x + 4, y - 7]); };
  star(150, 296, 80, 50, 0); star(300, 336, 70, 48, 1); star(238, 228, 52, 35, 2); star(66, 350, 44, 33, 3); const plus = (x: number, y: number, r: number) => { line(g, ink, 8, x - r, y, x + r, y); line(g, ink, 8, x, y - r, x, y + r); }; plus(392, 262, 13); plus(38, 252, 12); dot(g, 318, 216, 6, ink); dot(g, 206, 372, 8, ink); dot(g, -26, 316, 6, ink);
  g.translate(330, 1085); g.scale(-1.36, 1.36); g.translate(-605, -852); light.x *= -1;
  const seg = (x0: number, x1: number, h0: number, h1 = h0, c = paper, w = W, r = 5) => shape(g, l, soften(P([[x0, -h0], [x1, -h1], [x1, h1], [x0, h0]]), r), c, .45, w);
  // legs: the far one in ink, two in front with a joint each
  g.lineCap = 'butt'; g.strokeStyle = soft ? gloss(g, ink, 742, 0, 790, 0, .4, .3) : ink; g.lineWidth = 23; g.beginPath(); g.moveTo(786, 606); g.lineTo(735, 852); g.stroke(); line(g, ink, 7, 742, 737, 776, 744);
  const leg = (x0: number, y0: number, x1: number, y1: number, u: number) => { const d = Math.hypot(x1 - x0, y1 - y0); g.save(); g.translate(x0, y0); g.rotate(Math.atan2(y1 - y0, x1 - x0)); seg(0, d, 9.5, 8.5, paper, W * .72, 2); pen(g, ink, 3.5, [d * .22, -2, d * .3, -2], [d * .78, 2, d * .86, 2]); line(g, ink, 5, d - 18, -8, d - 18, 8); seg(d * u - 9, d * u + 9, 14, 14, paper, W * .7, 4); g.restore(); };
  leg(766, 612, 672, 850, .53); leg(806, 612, 890, 850, .53);
  shape(g, l, P([[782, 524], [800, 524], [798, 572], [780, 572]]), paper, .3, W); shape(g, l, soften(P([[750, 568], [826, 567], [825, 610], [748, 610]]), 5), paper, .5, W); dot(g, 762, 589, 6.5, ink); dot(g, 811, 588, 6.5, ink);
  g.save(); g.translate(828, 584); g.rotate(.3); seg(0, 14, 6, 6, paper, W * .7, 2); seg(14, 48, 13, 17, paper, W * .85, 5); g.beginPath(); g.ellipse(48, 0, 7, 16, 0, 0, 7); g.fillStyle = tone(paper, -.3); g.fill(); g.strokeStyle = ink; g.lineWidth = W * .7; g.stroke(); g.restore();
  g.save(); g.translate(778, 442); g.rotate(-.385 + a); g.translate(-8, -14);
  // finder on top, focus wheel below
  line(g, ink, 17, -72, -26, -72, -44); line(g, paper, 6, -72, -26, -72, -44); g.save(); g.translate(-76, -56); seg(-26, 24, 13, 13); seg(22, 32, 17, 17); seg(-34, -26, 11, 11); g.restore(); line(g, ink, 15, -78, 24, -78, 40); g.save(); g.translate(-78, 46); seg(-19, 19, 8, 8, paper, W * .85); g.restore();
  seg(-170, -156, 25); seg(-156, -138, 13); seg(-140, -126, 22); seg(-126, -112, 14); seg(-114, -102, 23); seg(-102, -52, 27, 27); seg(-52, -36, 32, 32); seg(-36, 14, 25, 27); seg(14, 96, 33, 35); for (const x of [-84, -68]) dot(g, x, 10, 4, ink); pen(g, ink, 4, [-20, -8, -20, 4], [-12, -10, -12, 2], [30, 10, 36, 20], [42, 8, 50, 22], [56, 8, 64, 22], [70, 10, 78, 22], [26, -16, 32, -16], [64, -20, 72, -20]);
  shape(g, l, soften(P([[94, -45], [116, -46], [132, -30], [138, 0], [132, 30], [116, 46], [94, 45]]), [6, 14, 16, 20, 16, 14, 6]), paper, .5, W); ellipse(g, 118, 0, 14, 33, ink); if (soft) { g.save(); g.globalAlpha *= .8; ellipse(g, 114, -12, 4, 10, tone(prop, .3)); g.restore(); } g.restore();
  shape(g, l, arc(778, 442, 17), paper, .4, W * .85); dot(g, 778, 442, 6, ink); shape(g, l, arc(802, 490, 30, 32), paper, .5, W); shape(g, l, arc(785, 490, 34, 33), paper, .6, W); dot(g, 780, 489, 15, ink); dot(g, 780, 489, 7, paper); light.x *= -1; g.restore(); void trace; void surface;
}
// ---- On the ground -----------------------------------------------------------------------------------------------------------------------------
/** Tufts of grass, pebbles and dots, as in the drawings. */
export function drawGround(g: Ctx, l: FullLook, who: string) {
  const { ink } = l.colors, leaf = (x: number, h: number, a: number, w = 6) => { g.save(); g.translate(x, 1090); g.rotate(a); g.fillStyle = ink; g.beginPath(); g.moveTo(-w * .4, 0); g.quadraticCurveTo(-w * 1.5, -h * .7, 0, -h); g.quadraticCurveTo(w * 1.5, -h * .7, w * .4, 0); g.fill(); g.restore(); }, peb = (x: number, y: number, r: number) => ellipse(g, x, y, r, r * .3, ink), mound = (x: number, r: number) => { g.fillStyle = ink; g.beginPath(); g.arc(x, 1091, r, Math.PI, 0); g.fill(); };
  if (who === 'suit') { leaf(322, 34, -.5, 8); leaf(336, 24, .5, 7); leaf(298, 12, -.3, 6); dot(g, 276, 1050, 6, ink); leaf(386, 14, -.4, 6); leaf(880, 16, .1, 7); leaf(918, 32, -.55, 7); leaf(940, 50, .3, 9); leaf(982, 14, .3, 6); dot(g, 962, 1058, 6, ink); dot(g, 996, 1062, 5, ink); }
  if (who === 'musician') { leaf(352, 38, -.4); leaf(338, 48, 0, 7); leaf(322, 26, .5); peb(372, 1104, 13); peb(300, 1102, 14); mound(268, 19); leaf(912, 28, -.35, 7); leaf(930, 32, .3, 7); peb(964, 1100, 18); peb(1010, 1094, 12); peb(880, 1106, 14); }
  if (who === 'gamer') { pen(g, ink, 9, [364, 1112, 386, 1096], [388, 1112, 402, 1092]); pen(g, ink, 9, [886, 1106, 908, 1092], [908, 1108, 932, 1088]); peb(376, 1124, 18); peb(296, 1116, 9); peb(842, 1142, 16); peb(1020, 1116, 13); peb(664, 1140, 12); pen(g, ink, 5, [274, 1100, 470, 1090], [430, 1106, 560, 1100], [700, 1112, 960, 1106], [986, 1040, 1064, 1038], [980, 1056, 1070, 1054]); }
  if (who === 'host') { pen(g, ink, 8, [300, 1096, 520, 1092], [560, 1100, 900, 1097], [470, 1112, 760, 1108], [860, 1082, 1000, 1080]); peb(238, 1090, 14); peb(410, 1112, 11); peb(590, 1122, 16); peb(980, 1088, 15); peb(330, 1118, 9); }
}
void curve;
