import { usesAVR } from "./languages.ts";
import { guidanceFields } from "./guidance.ts";
import { z } from "zod";
import {
  boards,
  codeViewSchema,
  levels,
  lessonSteps,
  settingsSchema,
  toolLabels,
  toolEnabled,
  toolPolicy,
  type Assistance,
  type Project,
  type Settings,
  type Submission,
  type LabTool,
} from "./project.ts";
import { splitCells } from "./notebook.ts";

export const commandSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("control"),
      name: z.enum([
        "pause",
        "resume",
        "stop",
        "restart",
        "clear",
        "undo",
        "redo",
        "reset",
        "mute",
        "unmute",
      ]),
    })
    .strict(),
  z
    .object({
      type: z.literal("view"),
      name: z.enum([
        "Sketch",
        "Game",
        "Web page",
        "Image",
        "Video",
        "Speech",
        "Music",
        "Original project",
        "Circuit",
        "3D",
        "Schematic",
        "Parts list",
        "Code",
        "Guide",
        "Class",
        "Lab",
        "Focus",
        "Restore",
      ]),
    })
    .strict(),
  z
    .object({
      type: z.literal("camera"),
      name: z.enum(["Home", "Top", "Front", "Right"]),
    })
    .strict(),
  z
    .object({
      type: z.literal("input"),
      number: z.number().int().positive().max(16),
      value: z.number().int().min(0).max(400),
    })
    .strict(),
  z
    .object({
      type: z.literal("cell"),
      number: z.number().int().positive().max(40),
    })
    .strict(),
  z
    .object({
      type: z.literal("step"),
      number: z.number().int().positive().max(10),
    })
    .strict(),
  z
    .object({
      type: z.literal("file"),
      name: z.enum([
        "project",
        "sketch",
        "svg",
        "png",
        "code",
        "model",
        "stl",
        "glb",
        "notebook",
        "parts",
        "import",
      ]),
    })
    .strict(),
  z
    .object({ type: z.literal("work"), name: z.enum(["save", "submit"]) })
    .strict(),
  z
    .object({
      type: z.literal("feedback"),
      text: z.string().trim().min(1).max(1600),
    })
    .strict(),
  z
    .object({
      type: z.literal("class"),
      patch: z
        .object({
          ...guidanceFields,
          steps: lessonSteps.optional(),
          step: z.number().int().min(1).max(10).optional(),
          pace: z.enum(["guided", "independent"]).optional(),
          paused: z.boolean().optional(),
          ai: z.enum(levels).optional(),
          defaultCodeView: codeViewSchema.optional(),
          tools: toolPolicy.optional(),
          useProject: z.literal(true).optional(),
        })
        .strict(),
    })
    .strict(),
]);
export type LabCommand = z.infer<typeof commandSchema>;
export type Recipient = Pick<Submission, "id" | "at" | "name">;
export type CoachContext = {
  role: "learner" | "educator" | "self";
  settings?: Settings;
  stepCount: number;
  recipient?: Recipient;
};
export function classChanges(
  settings: Settings,
  command: Extract<LabCommand, { type: "class" }>,
  project: Project,
) {
  const { useProject, step, tools, ...patch } = command.patch;
  return settingsSchema.parse({
    ...settings,
    ...patch,
    ...(tools ? { tools: { ...settings.tools, ...tools } } : {}),
    ...(useProject ? { starter: project } : {}),
    ...(step ? { step: step - 1 } : {}),
  });
}

export function permitted(ctx: CoachContext, tool: LabTool) {
  return ctx.role !== "learner" || toolEnabled(ctx.settings?.tools, tool);
}

export function allowsCommand(
  c: LabCommand,
  ctx: CoachContext,
  p: Project,
  level: Assistance,
) {
  if (level === "off" || level === "hint") return false;
  const hardware = boards[p.board].pins.length > 0,
    model = hardware || p.board === "model";
  const can = (t: LabTool) => permitted(ctx, t);
  const canReplace =
    can("code") && can("circuit") && can("design") && can("drawing");
  switch (c.type) {
    case "class": {
      if (
        ctx.role !== "educator" ||
        !ctx.settings ||
        !Object.keys(c.patch).length
      )
        return false;
      try {
        classChanges(ctx.settings, c, p);
        return true;
      } catch {
        return false;
      }
    }
    case "feedback":
      return ctx.role === "educator" && !!ctx.recipient;
    case "work":
      return ctx.role === "learner" && can("work");
    case "step":
      return (
        can("navigation") &&
        c.number <= ctx.stepCount &&
        ctx.settings?.pace !== "guided"
      );
    case "input": {
      const kind = p.components[c.number - 1]?.kind;
      return (
        can("controls") &&
        (kind === "button"
          ? c.value <= 1
          : kind === "dial"
            ? c.value <= 100
            : kind === "sonar" && c.value >= 2)
      );
    }
    case "cell": {
      if (!can("controls") || level !== "run" || p.board !== "notebook")
        return false;
      const cell = splitCells(p.code)[c.number - 1];
      return !!cell && !cell.markdown;
    }
    case "camera":
      return model && can("navigation");
    case "view": {
      const media = {
        Speech: "audio",
        Music: "music",
        Game: "game",
        "Web page": "web",
        Video: "video",
        Image: "image",
      } as const;
      if (c.name in media)
        return (
          can("navigation") &&
          can("creative") &&
          !!p.studio?.[media[c.name as keyof typeof media]]
        );
      if (c.name === "3D" && (p.model || p.device)) return can("navigation");
      if (
        p.device &&
        ["Code", "Circuit", "Schematic", "Parts list"].includes(c.name)
      )
        return can("navigation");
      return (
        can("navigation") &&
        (c.name === "Class"
          ? ctx.role !== "self"
          : c.name === "Code"
            ? p.board !== "model" &&
              p.board !== "sketch" &&
              p.board !== "notebook"
            : [
                  "Circuit",
                  "3D",
                  "Schematic",
                  "Parts list",
                  "Focus",
                  "Restore",
                ].includes(c.name)
              ? hardware
              : true)
      );
    }
    case "control":
      if (["undo", "redo", "reset"].includes(c.name))
        return canReplace && can("creative");
      if (!can("controls")) return false;
      if (c.name === "resume" || c.name === "pause")
        return usesAVR(p) && (c.name === "pause" || level === "run");
      if (c.name === "restart") return p.board === "notebook";
      if (c.name === "mute" || c.name === "unmute")
        return p.components.some((p) => p.kind === "buzzer");
      return true;
    case "file":
      if (!can("files")) return false;
      if (c.name === "import") return canReplace && can("creative");
      if (["sketch", "svg", "png"].includes(c.name)) return !!p.sketch?.length;
      if (["glb", "stl", "model"].includes(c.name)) return model;
      if (c.name === "notebook") return p.board === "notebook";
      if (c.name === "parts") return hardware;
      if (c.name === "code")
        return (
          p.board !== "model" && p.board !== "sketch" && p.board !== "notebook"
        );
      return true;
  }
}
export function commandLabel(c: LabCommand, recipient?: Recipient) {
  switch (c.type) {
    case "view":
      return "Open " + c.name;
    case "camera":
      return "Show " + c.name.toLowerCase() + " view";
    case "control":
      return {
        reset: "Restore starter project",
        pause: "Pause simulation",
        resume: "Resume simulation",
        stop: "Stop run",
        restart: "Restart notebook",
        clear: "Clear output",
        mute: "Mute buzzer",
        unmute: "Enable buzzer",
        undo: "Undo last change",
        redo: "Redo change",
      }[c.name];
    case "input":
      return "Set input " + c.number + " to " + c.value;
    case "cell":
      return "Run notebook cell " + c.number;
    case "step":
      return "Go to step " + c.number;
    case "work":
      return c.name === "save"
        ? "Save private draft"
        : "Submit my work for review";
    case "feedback":
      return "Send feedback to " + (recipient?.name ?? "learner");
    case "class":
      return "Update class settings";
    case "file":
      return c.name === "import" ? "Choose project file" : "Download " + c.name;
  }
}
export function commandDetails(c: LabCommand) {
  if (c.type === "feedback") return [c.text];
  if (c.type === "work")
    return ["Includes your current project, reflection and recent output."];
  if (c.type !== "class") return [];
  const a = c.patch;
  return [
    ...(a.feed
      ? [
          "Lesson feed · " +
            a.feed.mode +
            (a.feed.url ? " · " + a.feed.url : ""),
        ]
      : []),
    ...(a.useProject ? ["Set your current project as the class starter."] : []),
    ...(a.paused !== undefined
      ? [a.paused ? "Pause class" : "Resume class"]
      : []),
    ...(a.pace ? ["Pacing · " + a.pace] : []),
    ...(a.defaultCodeView
      ? ["Open lessons in " + a.defaultCodeView + " view"]
      : []),
    ...(a.step ? ["Class step " + a.step] : []),
    ...(a.ai ? ["Maximum assistance · " + a.ai] : []),
    ...Object.entries(a.tools ?? {}).map(
      ([k, v]) => toolLabels[k as LabTool] + (v ? " enabled" : " disabled"),
    ),
    ...(a.steps?.map((s, i) => i + 1 + ". " + s) ?? []),
  ];
}
