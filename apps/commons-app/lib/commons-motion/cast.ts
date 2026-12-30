import type { Pt } from './geo';

/** The people of the commons beyond the first mascot. Every number here is measured from that character's own drawing. */
export type CastName = 'operator' | 'gamer' | 'suit' | 'musician' | 'host';
export type PropName = 'lever' | 'pad' | 'guitar' | 'telescope';
export interface Build {
  name: CastName;
  /** Size of the face, where the back of the box ends (the face is at 280), corner radius, middle of the box in its drawn pose, the point the head tilts around, and the height of its middle seen from the front. */
  head: { w: number; h: number; back: number; r: number; cx: number; cy: number; neck: Pt; front: number; side: 'ink' | 'hatch'; under: 'none' | 'light' | 'dark'; dots?: number };
  /** The angle of the head in the drawing, fitted to its corners. front: how much of the underside shows from the front. */
  rest: { yaw: number; pitch: number; roll: number; front: number };
  /** Size and height of the features, and the size of the eyes-only view. */
  face: { k: number; y: number; eyes: number };
  /** Chest: top, hem, half widths at both, corner radius. null: the head is the body. */
  torso: { top: number; hem: number; w0: number; w1: number; r: number; wear: 'vest' | 'jacket' | 'shirt' | 'tee' } | null;
  /** Where the collar grows out of the underside of the head: left and right end as [across, depth], and how far the hem tilts. */
  collar?: { L: Pt; R: Pt; tilt: number };
  arm: { bone: number; r: number; taper: [number, number]; color: 'ink' | 'paper' | 'jacket'; hand: 'fingers' | 'leaf' | 'glove' | 'cuff'; L: Pt; R: Pt };
  /** Hip, knee and ankle of both legs in the drawing, half the distance between the feet from the front, and the kind of foot. */
  leg: { kind: 'limbs' | 'trousers' | 'sit'; r: number; color: 'ink' | 'paper'; L: [Pt, Pt, Pt]; R: [Pt, Pt, Pt]; gap: number; foot: 'shoe' | 'dome' | 'slim' | 'stub' };
  /** The first thing the character owns, and everything it can switch between. */ prop: PropName | null; props?: PropName[]; glasses: 'square' | 'shades' | null; bolts: boolean;
  /** Where the hands are in the drawing, and where they hang while the character works or sleeps. */
  restL?: Pt; restR?: Pt; /** Hands while the telescope is out, and the picture that fits it. */ scopeL?: Pt; scopeR?: Pt; scopeBox?: [number, number, number, number]; down: [Pt, Pt]; hip?: Pt; think?: Pt; card?: Pt; low: number; /** Half the distance between folded hands. */ fold: number;
  box: [number, number, number, number]; workBox: [number, number, number, number];
  win: Pt; wings: [number, number]; shadow: number; facing: 'left' | 'right';
}
/** Turns a point of a drawing into a point of the stage: middle of the body, ground line, scale, and whether the drawing faces right. */
const from = (mid: number, ground: number, s: number, flip: boolean) => (x: number, y: number): Pt => [620 + (flip ? mid - x : x - mid) * s, 1085 - (ground - y) * s];
const O = from(575, 1010, 1.07, true), G = from(440, 840, .88, false), S = from(533, 830, 1.36, false), M = from(500, 945, 1.02, true), H = from(515, 890, 1.19, false);
export const CAST: Record<CastName, Build> = {
  operator: {
    name: 'operator', head: { w: 361, h: 342, back: -152, r: 48, cx: 690, cy: 481, neck: O(567, 612), front: 494, side: 'ink', under: 'light' }, rest: { yaw: -.36, pitch: .13, roll: .175, front: .11 }, face: { k: .68, y: -34, eyes: 1 },
    torso: { top: 652, hem: 899, w0: 93, w1: 147, r: 22, wear: 'vest' }, collar: { L: [-120, 0], R: [74, 20], tilt: 10 }, arm: { bone: 128, r: 18, taper: [1, 1], color: 'ink', hand: 'fingers', L: O(668, 644), R: O(502, 655) },
    leg: { kind: 'limbs', r: 18, color: 'ink', L: [O(630, 838), O(640, 905), O(631, 985)], R: [O(512, 838), O(498, 915), O(462, 985)], gap: 78, foot: 'shoe' },
    prop: 'lever', props: ['lever', 'telescope'], glasses: null, bolts: true, restR: O(452, 786), scopeL: [322, 640], scopeR: [962, 772], scopeBox: [-86, 158, 1086, 1112], down: [[452, 926], [792, 926]], hip: O(452, 786), think: [634, 726], card: [948, 760], low: 12, fold: 44,
    box: [66, 160, 1066, 1112], workBox: [246, 160, 1010, 1112], win: [0, 0], wings: [.8, 20], shadow: 215, facing: 'right',
  },
  gamer: {
    name: 'gamer', head: { w: 473, h: 432, back: -210, r: 52, cx: 754, cy: 822, neck: [640, 1040], front: 830, side: 'hatch', under: 'dark' }, rest: { yaw: -.466, pitch: .237, roll: .099, front: .16 }, face: { k: .86, y: -90, eyes: .74 },
    torso: null, arm: { bone: 92, r: 17, taper: [.24, 1], color: 'paper', hand: 'glove', L: [400, 900], R: [850, 900] },
    leg: { kind: 'sit', r: 21, color: 'paper', L: [G(310, 792), G(225, 772), G(152, 808)], R: [G(640, 792), G(572, 786), G(505, 858)], gap: 0, foot: 'shoe' },
    prop: 'pad', glasses: 'shades', bolts: false, restL: G(203, 640), restR: G(546, 604), down: [[322, 1030], [866, 1012]], card: [1000, 800], low: 6, fold: 40,
    box: [226, 392, 1086, 1196], workBox: [62, 430, 1096, 1150], win: [-134, 14], wings: [1, 190], shadow: 380, facing: 'left',
  },
  suit: {
    name: 'suit', head: { w: 527, h: 405, back: -33, r: 40, cx: 673, cy: 444, neck: [626, 660], front: 446, side: 'hatch', under: 'none' }, rest: { yaw: -.313, pitch: .052, roll: .006, front: .04 }, face: { k: 1, y: -7, eyes: .92 },
    torso: { top: 640, hem: 912, w0: 134, w1: 158, r: 8, wear: 'jacket' }, arm: { bone: 74, r: 30, taper: [.86, 1.06], color: 'jacket', hand: 'cuff', L: S(415, 540), R: S(651, 540) },
    leg: { kind: 'trousers', r: 0, color: 'paper', L: [[0, 0], [0, 0], [0, 0]], R: [[0, 0], [0, 0], [0, 0]], gap: 0, foot: 'shoe' },
    prop: null, glasses: null, bolts: false, down: [S(383, 645), S(684, 645)], hip: [800, 830], think: [670, 762], card: [940, 760], low: 28, fold: 76,
    box: [256, 146, 1006, 1120], workBox: [240, 130, 1026, 1120], win: [-26, 6], wings: [1, 0], shadow: 330, facing: 'left',
  },
  musician: {
    name: 'musician', head: { w: 508, h: 425, back: -130, r: 82, cx: 740, cy: 496, neck: [650, 735], front: 500, side: 'ink', under: 'none', dots: 1 }, rest: { yaw: -.448, pitch: .056, roll: .162, front: .05 }, face: { k: .86, y: -56, eyes: .8 },
    torso: { top: 712, hem: 952, w0: 112, w1: 122, r: 30, wear: 'tee' }, arm: { bone: 103, r: 21, taper: [1, .9], color: 'paper', hand: 'glove', L: M(622, 606), R: M(318, 612) },
    leg: { kind: 'limbs', r: 20, color: 'paper', L: [M(612, 800), M(622, 860), M(632, 922)], R: [M(395, 850), M(385, 890), M(372, 930)], gap: 92, foot: 'dome' },
    prop: 'guitar', glasses: null, bolts: false, restL: M(818, 662), restR: M(462, 728), down: [[456, 924], [848, 924]], hip: [790, 900], think: [668, 800], card: [990, 790], low: 16, fold: 40,
    box: [116, 158, 1116, 1116], workBox: [240, 156, 1090, 1116], win: [-10, 24], wings: [.95, 40], shadow: 250, facing: 'right',
  },
  host: {
    name: 'host', head: { w: 289, h: 253, back: 13, r: 46, cx: 651, cy: 377, neck: [620, 505], front: 382, side: 'ink', under: 'none' }, rest: { yaw: -.289, pitch: .094, roll: .008, front: .06 }, face: { k: .62, y: -12, eyes: .9 },
    torso: { top: 486, hem: 762, w0: 88, w1: 88, r: 40, wear: 'shirt' }, arm: { bone: 193, r: 14.5, taper: [1.06, .92], color: 'ink', hand: 'leaf', L: H(446, 431), R: H(586, 429) },
    leg: { kind: 'limbs', r: 14.5, color: 'ink', L: [H(458, 604), H(374, 712), H(341, 882)], R: [H(574, 606), H(616, 742), H(684, 890)], gap: 104, foot: 'slim' },
    prop: null, glasses: 'square', bolts: false, restL: H(150, 330), restR: H(858, 300), down: [[498, 893], [744, 893]], hip: [728, 730], think: [650, 600], card: [930, 560], low: 0, fold: 66,
    box: [44, 180, 1196, 1116], workBox: [240, 160, 1010, 1116], win: [0, -80], wings: [.7, -130], shadow: 300, facing: 'left',
  },
};
/** The character being moved or drawn, so the shared parts know whose measurements to use. null: the first mascot. */
export const rig: { b: Build | null } = { b: null };
