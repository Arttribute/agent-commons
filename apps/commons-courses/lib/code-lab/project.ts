import {
  baseKind,
  definitionSchema,
  librarySchema,
} from "./part-definition.ts";
import { choices, languages, languageOf } from "./languages.ts";
import { guidanceFields } from "./guidance.ts";
import { z } from "zod";
import { modelChoices } from "./copilot-models.ts";
import { studioSchema } from "./studio-schema.ts";
import { sketchSchema } from "./sketch.ts";
import { modelSchema } from "./model.ts";

export const boards = {
  uno: {
    name: "Arduino Uno",
    language: "C++",
    file: "sketch.ino",
    pins: [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
    ],
  },
  pico: {
    name: "Raspberry Pi Pico",
    language: "MicroPython",
    file: "main.py",
    pins: [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
      21, 22, 26, 27, 28,
    ],
  },
  sketch: {
    name: "Sketch board",
    language: "Drawing",
    file: "sketch.json",
    pins: [],
  },
  model: {
    name: "3D studio",
    language: "3D modeling",
    file: "model.json",
    pins: [],
  },
  notebook: {
    name: "Model notebook",
    language: "Python",
    file: "model.ipynb",
    pins: [],
  },
  python: {
    name: "Python",
    language: "MicroPython",
    file: "main.py",
    pins: [],
  },
  javascript: {
    name: "JavaScript",
    language: "JavaScript",
    file: "main.js",
    pins: [],
  },
};
export type Board = keyof typeof boards;
export const parts = {
  breadboard: {
    name: "Mini breadboard",
    ports: [],
    help: "Each numbered column has two connected groups of five. The center gap separates A–E from F–J.",
  },
  resistor: {
    name: "Resistor",
    ports: [],
    help: "Connect either end in series with an LED. The simulator traces the signal through it.",
  },
  led: {
    name: "LED",
    ports: ["IN"],
    help: "A high output lights the LED. PWM adjusts brightness.",
  },
  button: {
    name: "Pushbutton",
    ports: ["OUT"],
    help: "Press for a high input. A pull-down keeps the idle input low.",
  },
  dial: {
    name: "Potentiometer",
    ports: ["WIPER"],
    help: "Turn the dial to vary the voltage on an analog input.",
  },
  motor: {
    name: "DC motor",
    ports: ["PWM"],
    help: "Virtual PWM controls speed. Physical motors require a separate driver.",
  },
  buzzer: {
    name: "Piezo buzzer",
    ports: ["IN"],
    help: "Send a square wave to set the pitch. Frequency appears in Hz.",
  },
  sonar: {
    name: "Ultrasonic sensor",
    ports: ["TRIG", "ECHO"],
    help: "Pulse TRIG, then measure ECHO. The round trip takes about 58 µs per cm.",
  },
  supply: {
    name: "5 V supply",
    ports: [],
    help: "Separate regulated power for servos. Join grounds. Keep positive rails isolated.",
  },
  servo: {
    name: "Servo",
    ports: ["SIGNAL"],
    help: "Send a position pulse every 20 ms to turn the horn.",
  },
};
export type Kind = keyof typeof parts;
const pin = z.number().int().min(0).max(28);
const component = z
  .object({
    definition: definitionSchema.optional(),
    kind: z.enum([
      "breadboard",
      "resistor",
      "led",
      "button",
      "dial",
      "motor",
      "buzzer",
      "sonar",
      "servo",
      "supply",
    ]),
    servoProfile: z.literal("fs90").optional(),
    x: z.number().min(0).max(1).optional(),
    y: z.number().min(0).max(1).optional(),
    rotation: z
      .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
      .optional(),
    pins: z.array(pin.nullable()).max(2),
    value: z.number().int().min(0).max(400),
  })
  .refine(
    (c) => !c.definition || c.kind === baseKind(c.definition.behavior),
    "Part behavior does not match its simulation.",
  );
export type Component = z.infer<typeof component>;
export const block = z.object({
  action: z.enum([
    "high",
    "low",
    "pwm",
    "wait",
    "print",
    "read",
    "tone",
    "quiet",
  ]),
  pin,
  value: z.number().int().min(0).max(60000),
});
export type Block = z.infer<typeof block>;

export function pinName(board: Board, n: number) {
  return board === "pico" ? "GP" + n : n >= 14 ? "A" + (n - 14) : "D" + n;
}

export function available(board: Board, kind: Kind) {
  return (boards[board].pins as number[]).filter((n) => {
    if (kind === "dial") return n >= (board === "uno" ? 14 : 26);
    if (board === "uno" && kind === "motor")
      return [3, 5, 6, 9, 10, 11].includes(n);
    return true;
  });
}

export function circuitIssue(board: Board, components: Component[]) {
  const used = new Set<number>();
  for (const { kind, pins, value } of components) {
    if (!boards[board].pins.length || (board === "pico" && kind === "sonar"))
      return "Choose a module supported by this board.";
    if (pins.length !== parts[kind].ports.length)
      return "Check the number of connections.";
    if (kind === "sonar" ? value < 2 : value > (kind === "button" ? 1 : 100))
      return "Input is out of range.";
    for (const n of pins) {
      if (n === null) continue;
      if (!available(board, kind).includes(n))
        return "Choose a compatible pin for " + parts[kind].name + ".";
      if (used.has(n))
        return (
          pinName(board, n) + " is already connected. Disconnect it first."
        );
      used.add(n);
    }
  }
  return null;
}

export function generateSketch(blocks: Block[]) {
  const outputs = new Set(
    blocks
      .filter((b) => ["high", "low", "pwm", "tone"].includes(b.action))
      .map((b) => b.pin),
  );
  const setup = [
    "Serial.begin(9600);",
    ...Array.from(outputs, (n) => "pinMode(" + n + ", OUTPUT);"),
  ];
  const loop = blocks.map(({ action, pin: n, value: v }) => {
    switch (action) {
      case "high":
        return "digitalWrite(" + n + ", HIGH);";
      case "low":
        return "digitalWrite(" + n + ", LOW);";
      case "wait":
        return "delay(" + v + ");";
      case "pwm":
        return "analogWrite(" + n + ", " + Math.min(v, 255) + ");";
      case "print":
        return "Serial.println(" + v + ");";
      case "read":
        return (
          "Serial.println(" +
          (n >= 14 ? "analogRead" : "digitalRead") +
          "(" +
          n +
          "));"
        );
      case "tone":
        return "tone(" + n + ", " + Math.max(v, 31) + ");";
      case "quiet":
        return "noTone(" + n + ");";
    }
  });
  return (
    "void setup() {\n  " +
    setup.join("\n  ") +
    "\n}\n\nvoid loop() {\n  " +
    loop.join("\n  ") +
    "\n}\n"
  );
}

export const strips = Array.from({ length: 20 }, (_, i) =>
  [...(i < 10 ? "ABCDE" : "FGHIJ")].map((letter) => letter + ((i % 10) + 1)),
);
export const terminals = {
  breadboard: strips.flat(),
  led: ["A", "K"],
  resistor: ["1", "2"],
  button: ["1A", "2A", "1B", "2B"],
  dial: ["VCC", "WIPER", "GND"],
  motor: ["+", "-"],
  buzzer: ["+", "-"],
  sonar: ["VCC", "TRIG", "ECHO", "GND"],
  servo: ["GND", "VCC", "SIG"],
  supply: ["VCC", "GND"],
} as const;
export function terminalIds(c: Component): readonly string[] {
  return c.definition?.terminals.map((t) => t.id) ?? terminals[c.kind];
}
export function partName(c: Component) {
  return c.definition?.name ?? parts[c.kind].name;
}
export const maxParts = 16;
export const maxWires = 64;
export const colors = {
  yellow: "#dc9300",
  red: "#de4148",
  black: "#384152",
  green: "#009878",
  blue: "#2875db",
  orange: "#ed7021",
  violet: "#8359cc",
  pink: "#cf4284",
};
export const plane = { width: 720, height: 560 };
export const point = z.object({
  x: z.number().min(0).max(plane.width),
  y: z.number().min(0).max(plane.height),
});
export type Point = z.infer<typeof point>;
const wire = z.object({
  from: z.string().min(1).max(14),
  to: z.string().min(1).max(14),
  via: z.array(point).max(24).optional(),
  color: z
    .enum(
      Object.keys(colors) as [keyof typeof colors, ...(keyof typeof colors)[]],
    )
    .optional(),
});
export type Wire = z.infer<typeof wire>;
export function supplies(board: Board) {
  return board === "uno"
    ? ["5V", "3V3", "GND", "GND2", "GND3"]
    : ["3V3", "GND", "GND2", "GND3", "GND4"];
}
function validWiring(board: Board, components: Component[], wires: Wire[]) {
  if (!boards[board].pins.length) return false;
  const ends = new Set([
    ...supplies(board),
    ...boards[board].pins.map((n) => pinName(board, n)),
  ]);
  for (const [i, c] of components.entries()) {
    if (
      (board === "pico" && c.kind === "sonar") ||
      c.pins.length !== parts[c.kind].ports.length ||
      (c.kind === "sonar"
        ? c.value < 2
        : c.value > (c.kind === "button" ? 1 : 100))
    )
      return false;
    for (const port of terminalIds(c)) ends.add(i + "." + port);
  }
  const edges = new Set<string>();
  for (const { from, to } of wires) {
    const key = [from, to].sort().join("|");
    if (!ends.has(from) || !ends.has(to) || from === to || edges.has(key))
      return false;
    edges.add(key);
  }
  return true;
}
const projectFields = z.object({
  board: z.enum([
    "uno",
    "pico",
    "python",
    "javascript",
    "notebook",
    "model",
    "sketch",
  ]),
  components: z.array(component).max(maxParts),
  library: librarySchema.optional(),
  wires: z.array(wire).max(maxWires).optional(),
  boardAt: point.optional(),
  model: modelSchema.optional(),
  sketch: sketchSchema.optional(),
  language: z.enum(languages).optional(),
  programs: z
    .record(
      z.enum(languages),
      z
        .object({
          code: z.string().max(24000),
          blocks: z.array(block).max(60).optional(),
        })
        .strict(),
    )
    .optional(),
  code: z.string().max(24000),
  blocks: z.array(block).max(60).optional(),
});
const validProject = (p: z.infer<typeof projectFields>) =>
    (!p.library ||
      (boards[p.board].pins.length > 0 &&
        !p.library.some(
          (d) => p.board === "pico" && d.behavior === "sonar",
        ))) &&
    (p.wires || !p.components.some((c) => c.definition)) &&
    (!p.language || choices(p.board).includes(p.language)) &&
    (!p.programs ||
      Object.entries(p.programs).every(
        ([key, program]) =>
          choices(p.board).some((lang) => lang === key) &&
          languageOf(p) !== key &&
          (!program.blocks ||
            (key === "cpp" &&
              generateSketch(program.blocks) === program.code &&
              program.blocks.every((b) => b.pin <= 19))),
      )) &&
    (p.board !== "sketch" ||
      (!!p.sketch &&
        !p.code &&
        !p.components.length &&
        !p.wires &&
        !p.blocks &&
        !p.boardAt)) &&
    (p.board !== "model" || (!!p.model && !p.code && !p.blocks)) &&
    (p.board !== "notebook" || p.code.split(/^# %%/m).length <= 41) &&
    (p.wires
      ? validWiring(p.board, p.components, p.wires)
      : !circuitIssue(p.board, p.components)) &&
    (!p.blocks ||
      (p.board === "uno" &&
        languageOf(p) === "cpp" &&
        p.code === generateSketch(p.blocks) &&
        p.blocks.every((b) => available("uno", "led").includes(b.pin)))),
  invalidProject = "Invalid wiring or blocks";
export const deviceSchema = projectFields
  .omit({ model: true, sketch: true })
  .strict()
  .refine(
    (p) => boards[p.board].pins.length > 0 && validProject(p),
    invalidProject,
  );
const unit = z.number().min(0).max(1);
export const noteSchema = z
  .object({
    id: z.string().min(1).max(60),
    view: z.string().min(1).max(40),
    x: unit,
    y: unit,
    width: unit.optional(),
    height: unit.optional(),
    world: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
    excerpt: z.string().max(500).optional(),
    shot: z.number().int().min(1).max(24).optional(),
    body: z.string().trim().min(1).max(400),
    status: z.enum(["open", "resolved"]),
  })
  .strict();
export type LabNote = z.infer<typeof noteSchema>;
export const projectSchema = projectFields
  .extend({
    annotations: z.array(noteSchema).max(80).optional(),
    device: deviceSchema.optional(),
    studio: studioSchema.optional(),
  })
  .refine(
    (p) => validProject(p) && (!p.device || !boards[p.board].pins.length),
    invalidProject,
  )
  .refine((p) => {
    const open = p.studio?.open;
    return (
      (!open ||
        open === "home" ||
        (open === "circuit"
          ? !!p.device || !!boards[p.board].pins.length
          : open === "model"
            ? !!p.model
            : !!p.studio?.[open])) &&
      JSON.stringify(p).length < 800000
    );
  }, "Check the active workspace and project size.");
export type Project = z.infer<typeof projectSchema>;
export const workSchema = z.object({
  project: projectSchema,
  step: z.number().int().min(0).max(9),
  note: z.string().max(1600),
});
export type Work = z.infer<typeof workSchema>;
export const levels = ["off", "hint", "build", "run"] as const;
export type Assistance = (typeof levels)[number];
export const toolLabels = {
  code: "Code, blocks and notebook cells",
  circuit: "Components and wiring",
  drawing: "Sketches and diagrams",
  design: "3D shapes, assemblies and motion",
  controls: "Simulator controls and inputs",
  navigation: "Lab views and independent steps",
  files: "Import and export files",
  work: "Save drafts and submit work",
  auto: "Allow automatic reversible edits",
  vision: "View the active workspace with each request",
  screen: "Allow one-time tab or screen attachments",
  creative: "Games, websites and storyboards",
  cloud: "Send to Library, media models or Arcade",
};
export type LabTool = keyof typeof toolLabels;
export function toolEnabled(
  tools: Partial<Record<LabTool, boolean>> | undefined,
  key: LabTool,
) {
  return (
    tools?.[key] ?? (key !== "cloud" && key !== "screen" && key !== "auto")
  );
}
export const toolPolicy = z.record(
  z.enum(Object.keys(toolLabels) as [LabTool, ...LabTool[]]),
  z.boolean(),
);
export const lessonSteps = z
  .array(z.string().trim().min(1).max(500))
  .min(1)
  .max(10);
export const codeViewSchema = z.enum(["blocks", "code"]);
export type CodeView = z.infer<typeof codeViewSchema>;
export function firstCodeView(board: Board): CodeView {
  return board === "notebook" || board === "javascript" || board === "python"
    ? "code"
    : "blocks";
}
export const settingsSchema = z
  .object({
    ...guidanceFields,
    starter: projectSchema,
    steps: lessonSteps,
    pace: z.enum(["independent", "guided"]),
    step: z.number().int().min(0).max(9),
    paused: z.boolean(),
    ai: z.enum(levels),
    tools: toolPolicy.optional(),
    copilotModels: modelChoices.optional(),
    defaultCodeView: codeViewSchema.optional(),
  })
  .refine((s) => s.step < s.steps.length);
export type Settings = z.infer<typeof settingsSchema>;

export function checkWork(settings: Settings, work: Work) {
  if (settings.paused) return "Your educator has paused the lab.";
  if (work.project.board !== settings.starter.board)
    return "Use the assigned board or language.";
  if (
    work.step >= settings.steps.length ||
    (settings.pace === "guided" && work.step !== settings.step)
  )
    return "Your educator changed the current step. Refresh and retry.";
  return null;
}

export type Feedback = { text: string; at: string };
export type Submission = {
  id: string;
  name: string;
  work: Work;
  output: string;
  at: string;
  feedback?: Feedback;
};
export type Room = {
  vision?: boolean;
  calls?: { key: string; name: string }[];
  id: string;
  title: string;
  instructions?: string;
  courseSlug: string;
  courseTitle: string;
  ownerName: string;
  ownedByMe: boolean;
  manages: boolean;
  settings: Settings;
  revision: number;
  canCoach: boolean;
  ceiling: Assistance;
  saved?: Work;
  submittedAt?: string;
  feedback?: Feedback;
  submissions?: (Pick<Submission, "id" | "name" | "at"> & {
    feedback?: Pick<Feedback, "at">;
  })[];
};
