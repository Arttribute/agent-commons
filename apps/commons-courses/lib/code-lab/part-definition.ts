import { z } from "zod";

// The wire uses a stable id. Its role determines the electrical connection,
// independently of orientation, the visible label or the order of the pads.
export const behaviorRoles = {
  led: ["A", "K"],
  resistor: ["1", "2"],
  button: ["1A", "2A", "1B", "2B"],
  dial: ["VCC", "WIPER", "GND"],
  motor: ["+", "-"],
  buzzer: ["+", "-"],
  sonar: ["VCC", "TRIG", "ECHO", "GND"],
  servo: ["GND", "VCC", "SIG"],
  connector: ["1", "2", "3", "4", "5", "6", "7", "8"],
} as const;
export type Behavior = keyof typeof behaviorRoles;
export const behaviors = Object.keys(behaviorRoles) as [
  Behavior,
  ...Behavior[],
];
export const edges = ["top", "right", "bottom", "left"] as const;
const padSchema = z
  .object({
    id: z
      .string()
      .regex(
        /^[A-Za-z0-9_+-]{1,10}$/,
        "Use 1–10 letters, digits, +, − or _ for each pin.",
      ),
    role: z.string().min(1).max(6),
    edge: z.enum(edges),
    slot: z.number().int().min(1).max(5),
  })
  .strict();
export type Pad = z.infer<typeof padSchema>;
export const shapes = ["board", "capsule", "disc"] as const;
export const definitionSchema = z
  .object({
    format: z.literal("commonlab.part"),
    version: z.literal(1),
    name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(
        /^[^,\u0000-\u001f]+$/,
        "Use a short name without commas or line breaks.",
      ),
    description: z.string().trim().max(360).optional(),
    behavior: z.enum(behaviors),
    shape: z.enum(shapes),
    color: z.string().regex(/^#[\da-f]{6}$/i, "Use a six-digit hex color."),
    terminals: z.array(padSchema).min(2).max(16),
  })
  .strict()
  .superRefine((d, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: "custom", message });
    const roles: readonly string[] = behaviorRoles[d.behavior];
    const seen = new Set<string>(),
      slots = new Set<string>();
    for (const t of d.terminals) {
      if (!roles.includes(t.role))
        issue("Choose a valid electrical role for " + t.id + ".");
      if (seen.has(t.id.toUpperCase())) issue("Pin names must be unique.");
      if (slots.has(t.edge + t.slot)) issue("Give each pin its own position.");
      seen.add(t.id.toUpperCase());
      slots.add(t.edge + t.slot);
    }
    if (d.behavior === "connector") {
      if (
        d.terminals.some(
          (t) => !d.terminals.some((u) => u !== t && u.role === t.role),
        )
      )
        issue("Each connector group needs at least two pins.");
      return;
    }
    const required = d.behavior === "button" ? ["1A", "2A"] : roles;
    for (const role of required)
      if (!d.terminals.some((t) => t.role === role))
        issue("Add a pin for " + role + ".");
  });
export type PartDefinition = z.infer<typeof definitionSchema>;
export const librarySchema = z
  .array(definitionSchema)
  .max(24)
  .refine(
    (list) =>
      new Set(list.map((d) => d.name.toLowerCase())).size === list.length,
    "Each design in the library needs a unique name.",
  );
export function baseKind(behavior: Behavior) {
  return behavior === "connector" ? "breadboard" : behavior;
}
export function defaultPads(b: Behavior): Pad[] {
  if (b === "connector")
    return [
      { id: "IN1", role: "1", edge: "left", slot: 2 },
      { id: "OUT1", role: "1", edge: "right", slot: 2 },
      { id: "IN2", role: "2", edge: "left", slot: 4 },
      { id: "OUT2", role: "2", edge: "right", slot: 4 },
    ];
  const roles = behaviorRoles[b];
  return roles.map((role, i): Pad => ({
    id: role,
    role,
    edge:
      b === "button" || b === "resistor"
        ? i % 2 === 0
          ? "left"
          : "right"
        : "bottom",
    slot:
      b === "button"
        ? i < 2
          ? 2
          : 4
        : b === "resistor"
          ? 3
          : roles.length === 2
            ? [2, 4][i]
            : roles.length === 3
              ? [1, 3, 5][i]
              : [1, 2, 4, 5][i],
  }));
}
export function padPoint({ edge, slot }: Pick<Pad, "edge" | "slot">) {
  const dx = edge === "left" ? -1 : edge === "right" ? 1 : 0;
  const dy = edge === "top" ? -1 : edge === "bottom" ? 1 : 0;
  return {
    x: dx ? dx * 64 : (slot - 3) * 20,
    y: dy ? dy * 55 : (slot - 3) * 16,
    dx,
    dy,
  };
}
export function newDefinition(): PartDefinition {
  return {
    format: "commonlab.part",
    version: 1,
    name: "Signal light",
    behavior: "led",
    shape: "board",
    color: "#0f766e",
    terminals: defaultPads("led"),
  };
}
