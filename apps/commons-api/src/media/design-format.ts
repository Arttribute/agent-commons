// Shared by the chat tool and browser editor. Design files are bounded data,
// never scripts, evaluator expressions or remote model references.
import { z } from 'zod';

const title = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
const mm = z.number().finite().min(-100000).max(100000);
const positive = z.number().finite().positive().max(100000);
const unit = z.number().min(0).max(1);
const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const point = z.tuple([mm, mm]);
const triple = (min: number, max: number) => {
  const n = z.number().min(min).max(max);
  return z.tuple([n, n, n]);
};
const angle = z.number().min(-360).max(360);
const field = {
  layer: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-zA-Z0-9 _.-]+$/)
    .default('0'),
  color: hex.default('#275ab6'),
};
const xy = { x: mm, y: mm };
const ends = { ...xy, x2: mm, y2: mm };
export const entitySchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('line'), ...field, ...ends }).strict(),
    z
      .object({
        type: z.literal('rect'),
        ...field,
        ...xy,
        width: positive,
        height: positive,
      })
      .strict(),
    z
      .object({ type: z.literal('circle'), ...field, ...xy, radius: positive })
      .strict(),
    z
      .object({
        type: z.literal('arc'),
        ...field,
        ...xy,
        radius: positive,
        start: angle,
        end: angle,
      })
      .strict(),
    z
      .object({
        type: z.literal('polyline'),
        ...field,
        points: z.array(point).min(2).max(512),
        closed: z.boolean().default(false),
      })
      .strict(),
    z
      .object({
        type: z.literal('text'),
        ...field,
        ...xy,
        text: title.max(120),
        height: positive.default(4),
      })
      .strict(),
    z
      .object({
        type: z.literal('dimension'),
        ...field,
        ...ends,
        offset: mm.default(8),
      })
      .strict(),
  ])
  .refine((e) => {
    if (e.type === 'arc') return (e.end - e.start) % 360 !== 0;
    if ('x2' in e) return e.x !== e.x2 || e.y !== e.y2;
    if (e.type === 'polyline')
      return (
        (!e.closed || e.points.length >= 3) &&
        e.points.every(
          ([x, y], i, a) => !i || x !== a[i - 1][0] || y !== a[i - 1][1],
        )
      );
    return true;
  }, 'Use distinct endpoints and non-zero angles.');
export type Entity = z.infer<typeof entitySchema>;

// CommonLab uses millimetres, Y up and one-based assembly parent numbers.
const location = triple(-500, 500);
const part = z
  .object({
    name: title.max(45),
    shape: z.enum([
      'box',
      'round',
      'ball',
      'cylinder',
      'cone',
      'tube',
      'ring',
      'tag',
      'head',
      'wheel',
      'arm',
      'leg',
      'lens',
    ]),
    color: hex.default('#2cb7ae'),
    position: location,
    size: triple(0.01, 500),
    rotation: triple(-360, 360).default([0, 0, 0]),
    pivot: location.optional(),
    parent: z.number().int().min(1).max(200).optional(),
    opened: z.boolean().optional(),
    bevel: z.number().min(0).max(250).optional(),
    metal: unit.optional(),
    luminous: z.boolean().optional(),
    motion: z
      .object({
        signal: z.enum([
          'motor',
          'servo',
          'led',
          'buzzer',
          'dial',
          'button',
          'sonar',
        ]),
        channel: z.number().int().min(0).max(15),
        effect: z.enum(['spin', 'swing', 'glow', 'slide']),
        axis: z.enum(['x', 'y', 'z']),
        reverse: z.boolean(),
        drive: z.boolean().optional(),
        neutral: unit.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const model = z
  .object({
    name: title,
    items: z
      .array(part)
      .max(200)
      .refine((items) => {
        let total = 0;
        for (const item of items) {
          const cost = assemblyCosts.get(item.shape);
          if (item.opened && !cost) return false;
          total += item.opened ? 0 : (cost ?? 1);
          let current = item;
          for (let depth = 0; current.parent; depth++) {
            if (depth >= 12 || !items[current.parent - 1]) return false;
            current = items[current.parent - 1];
          }
        }
        return total <= 640;
      }, 'Check assembly parent numbers, cycles and part count.'),
  })
  .strict();
const assemblyCosts = new Map([
  ['wheel', 41],
  ['arm', 6],
  ['leg', 5],
  ['head', 9],
]);
const pads = {
  led: ['A', 'K'],
  resistor: ['1', '2'],
  button: ['1A', '2A', '1B', '2B'],
  dial: ['VCC', 'WIPER', 'GND'],
  motor: ['+', '-'],
  buzzer: ['+', '-'],
  sonar: ['VCC', 'TRIG', 'ECHO', 'GND'],
  servo: ['GND', 'VCC', 'SIG'],
  breadboard: Array.from('ABCDEFGHIJ').flatMap((letter) =>
    Array.from({ length: 10 }, (_, i) => letter + (i + 1)),
  ),
};
const boardPoint = z
  .object({ x: z.number().min(0).max(720), y: z.number().min(0).max(560) })
  .strict();
const component = z
  .object({
    kind: z.enum(
      Object.keys(pads) as [keyof typeof pads, ...(keyof typeof pads)[]],
    ),
    x: unit.optional(),
    y: unit.optional(),
    rotation: z
      .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
      .optional(),
    value: z.number().int().min(0).max(400).optional(),
    ohms: z.number().positive().max(1e9).optional(),
  })
  .strict();
const wire = z
  .object({
    from: z.string().min(1).max(14),
    to: z.string().min(1).max(14),
    via: z.array(boardPoint).max(24).optional(),
    color: z
      .enum([
        'yellow',
        'red',
        'black',
        'green',
        'blue',
        'orange',
        'violet',
        'pink',
      ])
      .optional(),
  })
  .strict();
const base = { version: z.literal(1).default(1), name: title };
export const designSchema = z
  .discriminatedUnion('kind', [
    model.extend({ ...base, kind: z.literal('model') }),
    z
      .object({
        ...base,
        kind: z.literal('cad'),
        entities: z.array(entitySchema).max(500),
      })
      .strict(),
    z
      .object({
        ...base,
        kind: z.literal('circuit'),
        board: z.enum(['uno', 'pico']),
        boardAt: boardPoint.optional(),
        components: z.array(component).max(16),
        wires: z.array(wire).max(64),
        model: model.optional(),
      })
      .strict(),
  ])
  .superRefine((d, ctx) => {
    if (JSON.stringify(d).length > 48000)
      ctx.addIssue({
        code: 'custom',
        message: 'Reduce the design to 48,000 characters.',
      });
    if (d.kind !== 'circuit') return;
    const pico = d.board === 'pico';
    const terminals = new Set(
      pico
        ? [
            ...Array.from({ length: 23 }, (_, i) => 'GP' + i),
            'GP26',
            'GP27',
            'GP28',
            '3V3',
            'GND',
            'GND2',
            'GND3',
            'GND4',
          ]
        : [
            ...Array.from({ length: 14 }, (_, i) => 'D' + i),
            'A0',
            'A1',
            'A2',
            'A3',
            'A4',
            'A5',
            '5V',
            '3V3',
            'GND',
            'GND2',
            'GND3',
          ],
    );
    d.components.forEach(({ kind, value, ohms }, i) => {
      if (
        (kind === 'sonar' && (pico || (value ?? 100) < 2)) ||
        (kind !== 'sonar' && (value ?? 0) > (kind === 'button' ? 1 : 100)) ||
        (kind !== 'resistor' && ohms != null)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['components', i],
          message: 'Check the board, component and its value.',
        });
      for (const pin of pads[kind]) terminals.add(i + '.' + pin);
    });
    const seen = new Set<string>();
    d.wires.forEach(({ from, to }, i) => {
      const key = [from, to].sort().join('|');
      if (
        !terminals.has(from) ||
        !terminals.has(to) ||
        from === to ||
        seen.has(key)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['wires', i],
          message:
            'Use two distinct, valid terminals and no duplicate wire: ' +
            from +
            ' to ' +
            to,
        });
      seen.add(key);
    });
  });
export type Design = z.infer<typeof designSchema>;
export type Drawing = Extract<Design, { kind: 'cad' }>;
export type CircuitDesign = Extract<Design, { kind: 'circuit' }>;
export type ModelDesign = Extract<Design, { kind: 'model' }>;
export const formats = {
  model: ['stl', 'glb', 'json'],
  circuit: ['net', 'csv', 'svg', 'json'],
  cad: ['dxf', 'svg', 'json'],
} as const;

export function designName(d: Design) {
  const title = d.name
    .normalize('NFKD')
    .replace(/[^\w -]+/g, '')
    .trim();
  return (title || 'Design') + '.' + d.kind + '.json';
}

const coord3 = triple(-100000, 100000);
export const designTarget = z.object({
  kind: z.enum(['model', 'circuit', 'cad']),
  index: z.number().int().min(0).max(499).optional(),
  wire: z.number().int().min(0).max(63).optional(),
  indices: z.array(z.number().int().min(0).max(499)).max(64).optional(),
  label: title.max(120).optional(),
  // World millimetres at capture, local to the picked part for reprojection.
  world: coord3.optional(),
  local: coord3.optional(),
  normal: triple(-1, 1).optional(),
  camera: z.object({ eye: coord3, target: coord3, span: positive }).optional(),
  path: z
    .array(z.object({ index: z.number().int().min(0).max(199), local: coord3 }))
    .max(192)
    .optional(),
  dirty: z.boolean().optional(),
});
export type DesignTarget = z.infer<typeof designTarget>;
