import { guidanceFields } from "./guidance.ts";
import { z } from "zod";
import { lessonById } from "./lessons.ts";
import {
  boards,
  codeViewSchema,
  levels,
  lessonSteps,
  toolPolicy,
} from "./project.ts";

// Keep manual creation and reviewed educator actions on the same starter format.
// A proposal holds the lesson ID and teaching choices, never arbitrary files.
export const studioDraft = z.object({
  ...guidanceFields,
  starterId: z.string().refine((id) => !!lessonById(id)),
  title: z.string().trim().max(140).optional(),
  instructions: z.string().trim().max(5000).default(""),
  visibility: z.enum(["course", "live"]).default("course"),
  pace: z.enum(["independent", "guided"]).default("independent"),
  ai: z.enum(levels).default("off"),
  defaultCodeView: codeViewSchema.optional(),
  steps: lessonSteps.optional(),
  tools: toolPolicy.optional(),
});
export type StudioDraft = z.infer<typeof studioDraft>;

export function studioWorkspace(input: StudioDraft) {
  const draft = studioDraft.parse(input);
  const lesson = lessonById(draft.starterId)!;
  return {
    starterId: lesson.id,
    title: draft.title || lesson.title,
    description: lesson.goal,
    instructions: draft.instructions,
    visibility: draft.visibility,
    studio: {
      starter: lesson.starter,
      steps: draft.steps ?? lesson.steps,
      pace: draft.pace,
      step: 0,
      paused: false,
      ai: draft.ai,
      defaultCodeView: draft.defaultCodeView,
      tools: draft.tools,
      feed: draft.feed,
    },
    revision: 1,
    sourceFileName: boards[lesson.starter.board].file,
    sourcePackSize: 0,
    learnerPackSize: 0,
    files: [],
  };
}
