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
// A closed polygon without the repeated final point. Reject coincident edges,
// crossings and empty faces before a design reaches the mesh triangulator.
type XY = [number, number];
function simpleOutline(path: XY[]) {
  if (path.length < 3 || path.length > 64) return false;
  const cross = ([x, y]: XY, [a, b]: XY, [c, d]: XY) =>
    (a - x) * (d - y) - (b - y) * (c - x);
  const separated = (a: XY, b: XY, c: XY, d: XY, k: number) =>
    Math.max(a[k], b[k]) < Math.min(c[k], d[k]);
  const n = path.length;
  for (let i = 0; i < n; i++) {
    const a = path[i],
      b = path[(i + 1) % n];
    if (Math.abs(cross(a, b, path[(i + 2) % n])) < 1e-8) return false;
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      const c = path[j],
        d = path[(j + 1) % n];
      if (
        [0, 1].some((k) => separated(a, b, c, d, k) || separated(c, d, a, b, k))
      )
        continue;
      if (
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0
      )
        return false;
    }
  }
  return true;
}
const part = z
  .object({
    name: title.max(45),
    shape: z.enum([
      'box',
      'round',
      'ball',
      'dome',
      'extrusion',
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
    outline: z
      .array(point)
      .min(3)
      .max(64)
      .refine(simpleOutline, 'Use a simple outline with one point per corner.')
      .optional(),
    massG: z.number().finite().positive().max(1e5).optional(),
    flightRole: z
      .enum(['wing', 'tail', 'fin', 'propeller', 'remote'])
      .optional(),
    detail: z
      .enum([
        'sleeve',
        'plate',
        'mask',
        'strut',
        'sole',
        'busX',
        'busY',
        'busZ',
        'micro',
        'hub',
        'pcb',
        'processor',
        'battery',
        'optic',
        'range',
        'grip',
        'cap',
      ])
      .optional(),
    hinge: z
      .object({
        id: z.number().int().min(1).max(20),
        axis: z.enum(['x', 'y', 'z']),
        label: title.max(26).optional(),
        effect: z.enum(['turn', 'spin', 'slide']).optional(),
        gain: z.number().finite().min(-5).max(5).optional(),
        limit: z.number().int().min(1).max(180).optional(),
      })
      .strict()
      .optional(),
    layer: z.enum(['cover', 'frame', 'equipment', 'fixture']).optional(),
    // Diagram offsets are separate from the assembly's physical pose in mm.
    diagramOffset: z
      .tuple([
        z.number().min(-10000).max(10000),
        z.number().min(-10000).max(10000),
      ])
      .optional(),
    device: z
      .object({
        kind: z.enum([
          'battery',
          'supply',
          'controller',
          'receiver',
          'flight',
          'esc',
          'motor',
          'servo',
          'driver',
          'sensor',
          'camera',
          'hub',
          'switch',
        ]),
        part: z.string().trim().min(1).max(60).optional(),
        drive: z.number().int().min(1).max(20).optional(),
        volts: z.number().finite().positive().max(1000).optional(),
        amps: z.number().finite().positive().max(500).optional(),
      })
      .strict()
      .optional(),
    // Part-local connection points move with a parent or driven joint.
    contacts: z
      .array(
        z
          .object({
            id: z
              .string()
              .regex(/^(?:[A-Z0-9]{1,5}|\d{1,2}\.[A-Z0-9+\-]{1,8})$/),
            offset: location,
            role: z
              .enum([
                'dcOut',
                'dcIn',
                'plus',
                'minus',
                'vcc',
                'ground',
                'logic',
                'logicIn',
                'sda',
                'scl',
                'data',
                'dataIn',
                'servo',
                'pwm',
                'bec',
                'throttle',
                'phases',
                'motor',
                'branch',
                'esc',
                'bus',
              ])
              .optional(),
            pin: z.string().trim().min(1).max(26).optional(),
            channel: z.number().int().min(1).max(20).optional(),
          })
          .strict(),
      )
      .max(40)
      .optional(),
    position: location,
    size: triple(0.01, 500),
    rotation: triple(-360, 360).default([0, 0, 0]),
    pivot: location.optional(),
    parent: z.number().int().min(1).max(200).optional(),
    opened: z.boolean().optional(),
    wallMm: z.number().min(0.01).max(250).optional(),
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
        reverse: z.boolean().default(false),
        drive: z.boolean().optional(),
        neutral: unit.optional(),
        travel: z.number().min(0).max(500).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (p) => p.shape === 'extrusion' || !p.outline,
    'Only extrusions use an outline.',
  )
  .refine(
    (p) =>
      p.wallMm === undefined ||
      (!p.detail &&
        p.size[0] === p.size[2] &&
        p.wallMm < p.size[0] / 2 &&
        (p.shape === 'tube' ||
          (p.shape === 'dome' && p.size[1] === p.size[0] / 2))),
    'A wall needs a circular tube or hemisphere and must be thinner than the outer radius.',
  );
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
  supply: ['VCC', 'GND'],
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
    servoProfile: z.literal('fs90').optional(),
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
// Wire format matches CommonLab's vector board. Keep this schema local so the
// API image can validate uploads without loading the course application.
const kinds = [
  'box',
  'diamond',
  'ellipse',
  'note',
  'text',
  'line',
  'arrow',
  'pen',
] as const;

const maxElements = 240;
const maxStrokePoints = 1600;
const id = z.string().regex(/^[a-zA-Z][\w-]{0,47}$/);
const coordinate = z.number().finite().min(-100000).max(100000);
const color = hex;
const elementSchema = z
  .object({
    id,
    kind: z.enum(kinds),
    x: coordinate,
    y: coordinate,
    w: coordinate,
    h: coordinate,
    text: z.string().max(700).default(''),
    stroke: color.default('#243344'),
    fill: z.union([color, z.literal('none')]).default('none'),
    width: z.number().min(1).max(12).default(2),
    font: z.number().min(10).max(64).default(18),
    dashed: z.boolean().default(false),
    rough: z.boolean().default(true),
    from: id.nullable().optional(),
    to: id.nullable().optional(),
    points: z
      .array(z.tuple([coordinate, coordinate]))
      .min(2)
      .max(maxStrokePoints)
      .optional(),
  })
  .strict();
type Element = z.infer<typeof elementSchema>;
const isLink = (e: Element) => e.kind === 'arrow' || e.kind === 'line';
const canConnect = (e: Element) => !isLink(e) && e.kind !== 'pen';
const sketchSchema = z
  .array(elementSchema)
  .max(maxElements)
  .refine((items) => {
    const nodes = new Set(items.filter(canConnect).map((e) => e.id));
    if (new Set(items.map((e) => e.id)).size !== items.length) return false;
    let points = 0;
    for (const e of items) {
      if ((e.kind === 'pen') !== Boolean(e.points)) return false;
      points += e.points?.length ?? 0;
      if (isLink(e)) {
        if (e.from && (!nodes.has(e.from) || e.from === e.to)) return false;
        if (e.to && !nodes.has(e.to)) return false;
      } else if (e.from || e.to || e.w < 1 || e.h < 1) return false;
    }
    return points <= 9000 && JSON.stringify(items).length <= 128000;
  }, 'Check the shape sizes, connectors and drawing limit.');

const firmware = z
  .string()
  .max(20000)
  .refine((s) => !s.includes('\0'));
export const studySchema = z
  .object({
    kind: z.enum([
      'road',
      'rail',
      'aero',
      'beam',
      'column',
      'feeder',
      'hydro',
      'thermal',
      'solar',
    ]),
    inputs: z
      .record(
        z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,24}$/),
        z.number().finite().min(-1e9).max(1e9),
      )
      .refine((o) => Object.keys(o).length <= 20)
      .default({}),
  })
  .strict();
const base = {
  version: z.literal(1).default(1),
  name: title,
  study: studySchema.optional(),
};
export const designSchema = z
  .discriminatedUnion('kind', [
    z
      .object({ ...base, kind: z.literal('sketch'), sketch: sketchSchema })
      .strict(),
    z
      .object({
        ...base,
        kind: z.literal('firmware'),
        board: z.enum(['uno', 'pico']),
        code: firmware,
      })
      .strict(),
    model.extend({
      ...base,
      kind: z.literal('model'),
      flight: z
        .object({
          type: z.enum(['plane', 'quad']),
          massG: z.number().min(10).max(1e5),
          thrustN: z.number().min(0.01).max(2000),
          powerW: z.number().min(0.1).max(1e5),
          energyWh: z.number().min(0.01).max(5000),
          cgOffset: triple(-500, 500).optional(),
          liftSlope: z.number().min(0.1).max(8).optional(),
          stallDeg: z.number().min(5).max(35).optional(),
          drag: z.number().min(0.005).max(2).optional(),
          pitchSpeed: z.number().min(2).max(150).optional(),
        })
        .strict()
        .optional(),
      rig: z.enum(['stride-v1', 'kestrel-v1', 'swift-v1']).optional(),
      links: z
        .array(
          wire.extend({
            // 1-based conductor numbers in a keyed model harness. Old cables
            // with no list are connected throughout. Uno / Pico wires stay atomic.
            openPins: z
              .array(z.number().int().min(1).max(4))
              .max(4)
              .refine(
                (pins) => new Set(pins).size === pins.length,
                'Each open conductor must be listed once.',
              )
              .optional(),
          }),
        )
        .max(64)
        .optional(),
    }),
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
        kit: z.literal('striker-v1').optional(),
        components: z.array(component).max(16),
        wires: z.array(wire).max(64),
        model: model.optional(),
        code: firmware.optional(),
      })
      .strict(),
  ])
  .superRefine((d, ctx) => {
    if (JSON.stringify(d).length > 48000)
      ctx.addIssue({
        code: 'custom',
        message: 'Reduce the design to 48,000 characters.',
      });
    if (d.kind === 'model') {
      if (d.items.some((p) => p.motion && p.hinge))
        ctx.addIssue({
          code: 'custom',
          message: 'Choose a virtual hinge or a circuit motion per part.',
        });
      const points = d.items.flatMap((p) => p.contacts?.map((c) => c.id) ?? []);
      if (
        new Set(points).size !== points.length ||
        d.links?.some(
          (l) =>
            l.from === l.to ||
            !points.includes(l.from) ||
            !points.includes(l.to),
        )
      )
        ctx.addIssue({
          code: 'custom',
          message: 'Map each cable to two distinct named contacts.',
        });
    }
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
    d.components.forEach(({ kind, value, ohms, servoProfile }, i) => {
      if (
        (kind === 'sonar' && (pico || (value ?? 100) < 2)) ||
        (kind !== 'sonar' && (value ?? 0) > (kind === 'button' ? 1 : 100)) ||
        (kind !== 'resistor' && ohms != null) ||
        (kind !== 'servo' && servoProfile != null)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['components', i],
          message: 'Check the board, component and its value.',
        });
      for (const pin of pads[kind]) terminals.add(i + '.' + pin);
    });
    const mapped = new Set<string>();
    d.model?.items.forEach((item, i) => {
      for (const { id } of item.contacts ?? []) {
        if (!terminals.has(id) || mapped.has(id))
          ctx.addIssue({
            code: 'custom',
            path: ['model', 'items', i, 'contacts'],
            message: 'Map each existing circuit terminal once.',
          });
        mapped.add(id);
      }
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
export type SketchDesign = Extract<Design, { kind: 'sketch' }>;
export type FirmwareDesign = Extract<Design, { kind: 'firmware' }>;
export type ModelDesign = Extract<Design, { kind: 'model' }>;
export const formats = {
  model: ['stl', 'glb', 'json'],
  circuit: ['net', 'csv', 'svg', 'json'],
  firmware: ['json'],
  sketch: ['svg', 'drawio', 'png', 'json'],
  cad: ['dxf', 'svg', 'json'],
} as const;

export function exportFormats(d: Design): readonly string[] {
  if (d.kind === 'model') return [...formats.model, '3mf', 'zip'];
  if (d.kind === 'circuit' && d.kit && d.model && d.code && d.board === 'uno')
    return ['zip', 'ino', 'glb', 'stl', ...formats.circuit];
  const source = d.kind === 'firmware' || (d.kind === 'circuit' && d.code);
  return source && 'board' in d
    ? [
        d.board === 'pico' ? 'py' : 'ino',
        ...(d.kind === 'circuit' && d.model ? ['glb', 'stl'] : []),
        ...formats[d.kind],
      ]
    : formats[d.kind];
}

export function designName(d: Design) {
  const title = d.name
    .normalize('NFKD')
    .replace(/[^\w -]+/g, '')
    .trim();
  return (title || 'Design') + '.' + d.kind + '.json';
}

const coord3 = triple(-100000, 100000);
export const designTarget = z.object({
  kind: z.enum(['model', 'circuit', 'cad', 'sketch', 'firmware']),
  // Bounded live selection, including unsaved shapes. Never execute board text.
  marks: z
    .array(elementSchema.extend({ index: z.number().int().min(0).max(239) }))
    .max(64)
    .refine((m) => JSON.stringify(m).length <= 16000)
    .optional(),
  assembly: z.boolean().optional(),
  index: z.number().int().min(0).max(499).optional(),
  wire: z.number().int().min(0).max(63).optional(),
  indices: z.array(z.number().int().min(0).max(499)).max(64).optional(),
  label: title.max(120).optional(),
  // World millimetres at capture, local to the picked part for reprojection.
  world: coord3.optional(),
  local: coord3.optional(),
  normal: triple(-1, 1).optional(),
  camera: z
    .object({
      eye: coord3,
      target: coord3,
      span: positive,
      inside: z.boolean().optional(),
      sectionAxis: z.enum(['x', 'y', 'z']).optional(),
      section: z.number().min(0).max(100).optional(),
    })
    .optional(),
  path: z
    .array(z.object({ index: z.number().int().min(0).max(199), local: coord3 }))
    .max(192)
    .optional(),
  dirty: z.boolean().optional(),
});
export type DesignTarget = z.infer<typeof designTarget>;
