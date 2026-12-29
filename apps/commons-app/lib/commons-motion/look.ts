import { CAST, type Build, type CastName, type PropName } from './cast.ts';
import type { FaceName } from './face';
import type { ToolName } from './tools';

/** One colour per part. Anything left out stays ink or paper. */
export interface Colors {
  /** Outlines, eyes, mouth and the dark side of the head. */ ink?: string;
  /** The face and every part without its own colour. */ paper?: string;
  /** The accent: tongue, lights, progress and highlights. Every part below follows it until it gets a colour of its own. */ accent?: string;
  /** Accents one by one: the lights on the side of the head, the tongue, and the highlights on the character's own thing (knob, buttons, stars, rosette). */ lights?: string; tongue?: string; prop?: string;
  /** The body of the guitar. */ guitar?: string;
  shirt?: string; suit?: string; wings?: string; horns?: string; halo?: string; tail?: string; tool?: string;
  /** Vest or jacket, and the tie, for the characters that wear one. */ jacket?: string; tie?: string;
  /** Soft shading on the shirt, suit and tool, as on the skill auditor. */ shade?: string;
}
export type LookPreset = 'plain' | 'angel' | 'devil' | 'auditor' | CastName | 'stargazer';
/** What makes one agent different from the next. Plain data: save it with the agent. Every animation follows it. */
export interface Look {
  /** The drawing to start from. Everything below changes one part of it. */
  preset?: LookPreset;
  wings?: 'feather' | 'bat' | null; halo?: boolean; horns?: boolean; tail?: boolean;
  /** Held whenever the agent is not working. It steps aside for the tool a job needs. */
  tool?: ToolName | null;
  /** Hover above a shadow, or stand on the ground. Winged looks hover unless you say otherwise. */
  stance?: 'hover' | 'stand';
  /** sweet: the round smile. sly: lowered brows and a small grin. The others belong to the characters. */
  face?: FaceName;
  /** square: reading glasses. shades: sunglasses, where feelings light up on the lenses. */
  glasses?: 'square' | 'shades' | null;
  /** Rivets in the corners of the face. */
  bolts?: boolean;
  /** The character's own thing: lever or telescope for the operator, game pad, guitar. null puts it away. It also steps aside for work. */
  prop?: PropName | null;
  /** Thickness of the outlines, 1 is the angel and devil drawing. */
  line?: number;
  buckles?: boolean;
  /** clay: soft shading with a little gloss. flat: plain fills, as in the drawings. */
  finish?: 'clay' | 'flat';
  colors?: Colors;
  /** How fast the agent moves and how quickly text appears. 1 is normal, 0.7 calm, 1.3 quick. */
  tempo?: number;
}
export type FullLook = Required<Omit<Look, 'preset' | 'colors'>> & { preset: LookPreset; colors: Required<Colors>; /** Measurements of the character, null for the first mascot. */ build: Build | null };
export const PINK = '#ff2e88';

/** The supplied drawings as looks. */
export const LOOKS: Record<LookPreset, Omit<Look, 'preset'>> = {
  plain: {},
  angel: { wings: 'feather', halo: true },
  devil: { wings: 'bat', horns: true, tail: true, face: 'sly' },
  auditor: { tool: 'wrench', line: 1.35, buckles: true, colors: { shade: '#d3d5d6' } },
  operator: { face: 'bolt', line: .74, colors: { jacket: '#e6e3f0' } }, /** The operator with his telescope. */ stargazer: { face: 'bolt', line: .74, prop: 'telescope', colors: { jacket: '#e6e3f0' } }, gamer: { face: 'cool', line: .6 },
  suit: { face: 'square', line: 1.16, colors: { jacket: '#c9c5da', suit: '#bdb8d0', tie: '#e5545b' } }, musician: { face: 'singer', line: .8, colors: { shirt: '#0d0b10' } }, host: { face: 'clever', line: .74, tempo: 1, colors: { tie: '#0d0b10' } },
};
export function resolve(l: Look = {}): FullLook {
  const preset = l.preset && LOOKS[l.preset] ? l.preset : 'plain', own = Object.fromEntries(Object.entries(l).filter(([, v]) => v !== undefined)) as Look, a: Look = { ...LOOKS[preset], ...own };
  const c = { ...LOOKS[preset].colors, ...l.colors }, paper = c.paper ?? '#ffffff', ink = c.ink ?? '#0d0b10', wings = a.wings ?? null, who = preset === 'stargazer' ? 'operator' : preset, build = who in CAST ? CAST[who as CastName] : null;
  return {
    preset: who, build, glasses: a.glasses === undefined ? build?.glasses ?? null : a.glasses, bolts: a.bolts ?? !!build?.bolts, prop: build && a.prop !== null ? (a.prop && (build.props ?? [build.prop]).includes(a.prop) ? a.prop : build.prop) : null, wings, halo: !!a.halo, horns: !!a.horns, tail: !!a.tail, tool: a.tool ?? null, stance: a.stance ?? (wings ? 'hover' : 'stand'), face: a.face ?? 'sweet', line: a.line ?? 1, buckles: !!a.buckles, finish: a.finish ?? 'clay', tempo: a.tempo ?? 1,
    colors: { ink, paper, accent: c.accent ?? PINK, lights: c.lights ?? c.accent ?? PINK, tongue: c.tongue ?? c.accent ?? PINK, prop: c.prop ?? c.accent ?? PINK, guitar: c.guitar ?? paper, shirt: c.shirt ?? paper, suit: c.suit ?? paper, jacket: c.jacket ?? paper, tie: c.tie ?? paper, wings: c.wings ?? paper, horns: c.horns ?? paper, halo: c.halo ?? ink, tail: c.tail ?? c.horns ?? paper, tool: c.tool ?? paper, shade: c.shade ?? '' },
  };
}
