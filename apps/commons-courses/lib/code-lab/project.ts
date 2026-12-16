import { z } from "zod";

export const boards = {
  uno: {
    name: "Arduino Uno",
    language: "C++",
    file: "sketch.ino",
    pins: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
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
  led: {
    name: "LED + resistor",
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
    name: "DC motor + driver",
    ports: ["PWM"],
    help: "The driver converts PWM duty cycle to motor speed.",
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
  servo: {
    name: "Servo",
    ports: ["SIGNAL"],
    help: "Send a position pulse every 20 ms to turn the horn.",
  },
};
export type Kind = keyof typeof parts;
const pin = z.number().int().min(0).max(28);
const component = z.object({
  kind: z.enum(["led", "button", "dial", "motor", "buzzer", "sonar", "servo"]),
  x: z.number().min(0).max(1).optional(),
  y: z.number().min(0).max(1).optional(),
  pins: z.array(pin.nullable()).min(1).max(2),
  value: z.number().int().min(0).max(400),
});
export type Component = z.infer<typeof component>;
const block = z.object({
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

export const projectSchema = z
  .object({
    board: z.enum(["uno", "pico", "python", "javascript", "notebook"]),
    components: z.array(component).max(8),
    code: z.string().max(24000),
    blocks: z.array(block).max(60).optional(),
  })
  .refine(
    (p) =>
      (p.board !== "notebook" || p.code.split(/^# %%/m).length <= 41) &&
      !circuitIssue(p.board, p.components) &&
      (!p.blocks ||
        (p.board === "uno" &&
          p.code === generateSketch(p.blocks) &&
          p.blocks.every((b) => available("uno", "led").includes(b.pin)))),
    "Invalid wiring or blocks",
  );
export type Project = z.infer<typeof projectSchema>;
export const workSchema = z.object({
  project: projectSchema,
  step: z.number().int().min(0).max(9),
  note: z.string().max(1600),
});
export type Work = z.infer<typeof workSchema>;
export const levels = ["off", "hint", "build", "run"] as const;
export type Assistance = (typeof levels)[number];
export const settingsSchema = z
  .object({
    starter: projectSchema,
    steps: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
    pace: z.enum(["independent", "guided"]),
    step: z.number().int().min(0).max(9),
    paused: z.boolean(),
    ai: z.enum(levels),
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
  id: string;
  title: string;
  instructions?: string;
  courseSlug: string;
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
