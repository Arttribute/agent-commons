import { z } from "zod";
import { sketchSchema } from "./sketch.ts";
import { modelSchema } from "./model.ts";

export const surfaces = [
  "home",
  "circuit",
  "model",
  "game",
  "web",
  "image",
  "video",
  "audio",
  "music",
] as const;
export type Surface = (typeof surfaces)[number];
export const surfaceLabels = {
  home: "Original project",
  circuit: "Circuit",
  model: "3D model",
  game: "Game",
  web: "Web page",
  image: "Image",
  video: "Video",
  audio: "Speech",
  music: "Music",
};
const title = z.string().trim().min(1).max(80);
const source = z.string().max(48000);
const prompt = z.string().max(2400);
const interactive = z.object({ title, source }).strict();
export const shot = z
  .object({
    caption: z.string().max(300),
    seconds: z.number().min(0.5).max(30),
    sketch: sketchSchema.optional(),
    clip: z.string().uuid().optional(),
    trim: z.number().min(0).max(86400).optional(),
    background: z
      .string()
      .regex(/^#[a-f0-9]{6}$/i)
      .optional(),
  })
  .strict();
export type Shot = z.infer<typeof shot>;
export const studioSchema = z
  .object({
    open: z.enum(surfaces).optional(),
    game: interactive.optional(),
    web: interactive.optional(),
    audio: z.object({ title, prompt }).strict().optional(),
    music: z.object({ title, prompt }).strict().optional(),
    image: z.object({ title, prompt }).strict().optional(),
    video: z
      .object({ title, prompt, shots: z.array(shot).min(1).max(24) })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (s) => JSON.stringify(s).length <= 320000,
    "Reduce storyboard or source size.",
  );
export type Studio = z.infer<typeof studioSchema>;
export const plans = [
  "blink",
  "switch",
  "wave",
  "walk",
  "rover",
  "arm",
  "pico",
  "pico-button",
] as const;
export const creationSchema = z
  .object({
    target: z.enum([
      "circuit",
      "model",
      "game",
      "web",
      "image",
      "video",
      "audio",
      "music",
      "sketch",
      "refine",
    ]),
    title: title.optional(),
    source: source.optional(),
    prompt: prompt.optional(),
    plan: z.enum(plans).optional(),
    model: modelSchema.optional(),
    shots: z
      .array(
        shot
          .omit({ sketch: true, clip: true })
          .extend({
            ids: z.array(z.string().max(48)).max(240).optional(),
            reuse: z.number().int().min(1).max(24).optional(),
          }),
      )
      .min(1)
      .max(24)
      .optional(),
  })
  .strict();
export type Creation = z.infer<typeof creationSchema>;
