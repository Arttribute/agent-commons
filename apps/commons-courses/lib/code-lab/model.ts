import { z } from "zod";
import library from "./model-library.json" with { type: "json" };
import type { Component } from "./project.ts";

function labels<T extends Record<string, { name: string }>>(entries: T) {
  return Object.fromEntries(
    Object.entries(entries).map(([key, value]) => [key, value.name]),
  ) as Record<keyof T, string>;
}

export const shapes = {
  box: "Box",
  round: "Rounded box",
  ball: "Sphere",
  dome: "Dome",
  extrusion: "Extrusion",
  cylinder: "Cylinder",
  cone: "Cone",
  tube: "Hollow tube",
  ring: "Ring",
  tag: "Key tag",
  ...labels(library.parts),
  lens: "Light",
};
export type Shape = keyof typeof shapes;
export const signals = [
  "motor",
  "servo",
  "led",
  "buzzer",
  "dial",
  "button",
  "sonar",
] as const;
export type Signal = (typeof signals)[number];
export const effects = {
  spin: "Spin",
  swing: "Pivot",
  glow: "Light up",
  slide: "Slide",
};
export const axes = ["x", "y", "z"] as const;
export type Axis = (typeof axes)[number];
export const maxShapes = 200;
export const assemblies = Object.keys(library.parts);
export function partDefinition(shape: string) {
  return Object.hasOwn(library.parts, shape)
    ? library.parts[shape as keyof typeof library.parts]
    : undefined;
}
// Parent numbers match the 1-based shape picker. Coordinates are relative to
// the parent center. Only bounded acyclic assemblies can reach the renderer.
function validTree(
  items: { parent?: number; shape: string; opened?: boolean }[],
) {
  let cost = 0;
  for (const item of items) {
    if (item.opened && !assemblies.includes(item.shape)) return false;
    cost += item.opened ? 0 : (partDefinition(item.shape)?.pieces.length ?? 1);
    let current = item;
    for (let depth = 0; current.parent; depth++) {
      if (depth >= 12 || !items[current.parent - 1]) return false;
      current = items[current.parent - 1];
    }
  }
  return cost <= 640;
}
const triple = (min: number, max: number) =>
  z.tuple([
    z.number().min(min).max(max),
    z.number().min(min).max(max),
    z.number().min(min).max(max),
  ]);
const motionSchema = z
  .object({
    signal: z.enum(signals),
    channel: z.number().int().min(0).max(15),
    effect: z.enum(
      Object.keys(effects) as [
        keyof typeof effects,
        ...(keyof typeof effects)[],
      ],
    ),
    axis: z.enum(axes),
    reverse: z.boolean(),
    drive: z.boolean().optional(),
    neutral: z.number().min(0).max(1).optional(),
    travel: z.number().min(0).max(500).optional(),
  })
  .strict();
export type Motion = z.infer<typeof motionSchema>;
export const itemSchema = z
  .object({
    name: z.string().trim().min(1).max(45),
    shape: z.enum(Object.keys(shapes) as [Shape, ...Shape[]]),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    outline: z
      .array(
        z.tuple([
          z.number().min(-100000).max(100000),
          z.number().min(-100000).max(100000),
        ]),
      )
      .min(3)
      .max(64)
      .optional(),
    detail: z
      .enum([
        "sleeve",
        "plate",
        "mask",
        "strut",
        "sole",
        "busX",
        "busY",
        "busZ",
        "micro",
        "hub",
        "pcb",
        "processor",
        "battery",
        "optic",
        "range",
        "grip",
        "cap",
      ])
      .optional(),
    massG: z.number().finite().positive().max(1e5).optional(),
    flightRole: z
      .enum(["wing", "tail", "fin", "propeller", "remote"])
      .optional(),
    hinge: z
      .object({
        id: z.number().int().min(1).max(20),
        axis: z.enum(["x", "y", "z"]),
        label: z.string().trim().min(1).max(26).optional(),
        effect: z.enum(["turn", "spin", "slide"]).optional(),
        gain: z.number().finite().min(-5).max(5).optional(),
        limit: z.number().int().min(1).max(180).optional(),
      })
      .strict()
      .optional(),
    layer: z.enum(["cover", "frame", "equipment", "fixture"]).optional(),
    diagramOffset: z
      .tuple([
        z.number().min(-10000).max(10000),
        z.number().min(-10000).max(10000),
      ])
      .optional(),
    device: z
      .object({
        kind: z.enum([
          "battery",
          "supply",
          "controller",
          "receiver",
          "flight",
          "esc",
          "motor",
          "servo",
          "driver",
          "sensor",
          "camera",
          "hub",
          "switch",
        ]),
        part: z.string().trim().min(1).max(60).optional(),
        drive: z.number().int().min(1).max(20).optional(),
        volts: z.number().finite().positive().max(1000).optional(),
        amps: z.number().finite().positive().max(500).optional(),
      })
      .strict()
      .optional(),
    contacts: z
      .array(
        z.object({
          id: z.string().regex(/^(?:[A-Z0-9]{1,5}|\d{1,2}\.[A-Z0-9+\-]{1,8})$/),
          offset: triple(-500, 500),
          role: z
            .enum([
              "dcOut",
              "dcIn",
              "plus",
              "minus",
              "vcc",
              "ground",
              "logic",
              "logicIn",
              "sda",
              "scl",
              "data",
              "dataIn",
              "servo",
              "pwm",
              "bec",
              "throttle",
              "phases",
              "motor",
              "branch",
              "esc",
              "bus",
            ])
            .optional(),
          pin: z.string().trim().min(1).max(26).optional(),
          channel: z.number().int().min(1).max(20).optional(),
        }),
      )
      .max(40)
      .optional(),
    position: triple(-500, 500),
    rotation: triple(-360, 360),
    size: triple(0.01, 500),
    pivot: triple(-500, 500).optional(),
    parent: z.number().int().min(1).max(maxShapes).optional(),
    opened: z.boolean().optional(),
    wallMm: z.number().min(0.01).max(250).optional(),
    bevel: z.number().min(0).max(250).optional(),
    metal: z.number().min(0).max(1).optional(),
    luminous: z.boolean().optional(),
    motion: motionSchema.optional(),
  })
  .strict();
export const modelSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
    items: z
      .array(
        itemSchema.refine(
          (p) =>
            p.wallMm === undefined ||
            (!p.detail &&
              p.size[0] === p.size[2] &&
              p.wallMm < p.size[0] / 2 &&
              (p.shape === "tube" ||
                (p.shape === "dome" && p.size[1] === p.size[0] / 2))),
          "A wall needs a circular tube or hemisphere and must be thinner than the outer radius.",
        ),
      )
      .max(maxShapes)
      .refine(validTree, "Check the assembly connections and part count."),
  })
  .strict();
export type Model3D = z.infer<typeof modelSchema>;
export type ModelItem = z.infer<typeof itemSchema>;
export type Triple = ModelItem["size"];
export const palettes = [
  "#14b8a6",
  "#2454bc",
  "#8b5cf6",
  "#f05a42",
  "#f9ad32",
  "#b5e84f",
  "#badced",
  "#f5f3eb",
  "#425674",
  "#172439",
];

export function item(
  shape: Shape,
  name: string,
  position: Triple,
  size: Triple,
  color: string,
  motion?: Motion,
  rotation: Triple = [0, 0, 0],
): ModelItem {
  return {
    shape,
    name,
    position,
    size,
    color,
    rotation,
    ...(motion ? { motion } : {}),
  };
}

export function newItem(shape: Shape): ModelItem {
  const defaults: Partial<Record<Shape, Triple>> = {
    tag: [62, 4, 26],
    dome: [24, 12, 24],
    extrusion: [30, 5, 24],
    ring: [28, 5, 28],
    lens: [10, 10, 6],
  };
  const definition = partDefinition(shape);
  const size: Triple = definition
    ? ([...definition.size] as Triple)
    : (defaults[shape] ?? [20, 20, 20]);
  const color = definition?.color ?? (shape === "lens" ? "#ffb326" : "#2cb7ae");
  return item(shape, shapes[shape], [0, size[1] / 2, 0], size, color);
}
// Offsets in local millimetres are editable independently of the initial kit.
export function pivotOf(part: ModelItem): Triple {
  if (part.pivot) return part.pivot;
  const ratios = partDefinition(part.shape)?.pivot;
  return ratios
    ? (part.size.map(
        (value, i) => Math.round(value * ratios[i] * 10000) / 10000,
      ) as Triple)
    : [0, 0, 0];
}

export function bind(
  signal: Signal,
  effect: Motion["effect"],
  axis: Axis = "x",
  reverse = false,
  channel = 0,
): Motion {
  return { signal, effect, axis, reverse, channel };
}

export const kits = labels(library.models);
export type Kit = keyof typeof kits;
// These are starter documents. Editing one project cannot change another.
export function template(kit: Kit): Model3D {
  return modelSchema.parse(library.models[kit]);
}
export function suggestedKit(parts: Component[]): Kit {
  if (parts.some((p) => p.kind === "motor")) return "rover";
  if (parts.some((p) => p.kind === "servo")) return "robot";
  if (parts.some((p) => p.kind === "led")) return "lamp";
  return "blank";
}

export function sourceIndex(parts: Component[], motion: Motion) {
  let number = 0;
  return parts.findIndex(
    (c) => c.kind === motion.signal && number++ === motion.channel,
  );
}

export function signalLevel(
  parts: Component[],
  values: number[],
  motion: Motion,
): number {
  const index = sourceIndex(parts, motion);
  const part = parts[index];
  if (!part) return 0;
  const v = values[index] || 0;
  const level =
    part.kind === "button"
      ? part.value
      : part.kind === "dial"
        ? part.value / 100
        : part.kind === "sonar"
          ? part.value / 400
          : part.kind === "buzzer"
            ? Number(v > 0)
            : part.kind === "servo"
              ? v / 180
              : v / 100;
  return Math.min(1, Math.max(0, level));
}

// An ordinal identifies a signal even when unrelated parts are added or removed.
export function removeSignal(
  model: Model3D,
  parts: Component[],
  removed: number,
): Model3D {
  return {
    ...model,
    items: model.items.map((part) => {
      if (part.contacts)
        part = {
          ...part,
          contacts: part.contacts
            .filter((c) => !c.id.startsWith(removed + "."))
            .map((c) => ({
              ...c,
              id: c.id.replace(/^(\d+)\./, (prefix, n) =>
                Number(n) > removed ? Number(n) - 1 + "." : prefix,
              ),
            })),
        };
      const m = part.motion;
      if (!m || parts[removed]?.kind !== m.signal) return part;
      const index = sourceIndex(parts, m);
      if (index === removed) return { ...part, motion: undefined };
      if (index > removed)
        return { ...part, motion: { ...m, channel: m.channel - 1 } };
      return part;
    }),
  };
}
