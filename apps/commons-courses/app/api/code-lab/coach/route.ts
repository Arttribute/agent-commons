import { paletteDefinitions } from "@/lib/code-lab/part-library";
import {
  choices,
  languageOf,
  languageHelp,
  languageInfo,
} from "@/lib/code-lab/languages";
import { z } from "zod";
import CodeLabWork from "@/models/CodeLabWork";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { studioAccess, problem } from "@/lib/code-lab/access";
import {
  allowedLevel,
  coachAnswer,
  coachInstructions,
} from "@/lib/code-lab/assistance";
import {
  workSchema,
  checkWork,
  levels,
  boards,
  toolLabels,
  type LabTool,
} from "@/lib/code-lab/project";
import { partDefinition } from "@/lib/code-lab/model";
import { lessonById } from "@/lib/code-lab/lessons";
import { defaultCourseAgents } from "@/lib/course-agent-defaults";
import { runCourseAgent } from "@/lib/course-agent-runtime";

export const maxDuration = 120;
const schema = z.object({
  id: z
    .string()
    .regex(/^[\da-f]{24}$/i)
    .optional(),
  tutoring: z.boolean().optional(),
  sketching: z.boolean().optional(),
  level: z.enum(levels),
  lesson: z.string().max(64).optional(),
  review: z
    .object({
      id: z.string().regex(/^[a-f0-9]{24}$/i),
      at: z.string().datetime(),
    })
    .optional(),
  work: workSchema,
  output: z.string().max(2000),
  message: z.string().trim().min(1).max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(3500),
      }),
    )
    .max(8),
});

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user.id)
    return problem("Sign in with Commons to ask the copilot.", 401);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return problem("Check the question and project.");
  const { id, lesson, work, history, message, output } = parsed.data;
  const access = id ? await studioAccess(id) : null;
  if (access?.error) return access.error;
  if (access && !access.canCoach)
    return problem("The classroom copilot is unavailable.", 403);
  if (
    parsed.data.tutoring &&
    ((access && access.settings.feed?.mode !== "tutor") ||
      parsed.data.level !== "hint")
  )
    return problem("Live hints are off for this class.", 403);
  const level = allowedLevel(
    parsed.data.level,
    access?.ceiling ?? "run",
    access?.policy,
  );
  if (level === "off" || level !== parsed.data.level)
    return problem("Choose an assistance level allowed in this lab.", 403);
  const personal = lessonById(lesson);
  const steps = access?.settings.steps ?? personal?.steps;
  if (
    !steps?.[work.step] ||
    (!access && personal?.starter.board !== work.project.board)
  )
    return problem("Invalid lesson.");
  if (access && !access.manages && checkWork(access.settings, work))
    return problem("The classroom has changed. Refresh the lesson.", 409);
  const review = parsed.data.review;
  if (review && !access?.manages)
    return problem("Only educators can review submissions.", 403);
  const submission = review
    ? await CodeLabWork.findOne({
        _id: review.id,
        workspaceId: id,
        submittedAt: new Date(review.at),
      }).select("name submitted submittedAt output")
    : undefined;
  if (review && !submission?.submittedAt)
    return problem("Reopen the latest submission to review it.", 409);
  const recipient =
    review && submission ? { ...review, name: submission.name } : undefined;
  const role = access?.role ?? "self";
  const agent = access?.agent ?? defaultCourseAgents[0];
  const { board, components, code } = work.project;
  const visible = access?.policy?.explainCurrentActivity !== false;
  const permissions = Object.fromEntries(
    (Object.keys(toolLabels) as LabTool[]).map((key) => [
      key,
      access?.settings.tools?.[key] !== false,
    ]),
  );
  const snapshot = {
    board: boards[board].name,
    language: choices(board).length
      ? languageInfo[languageOf(work.project)].name
      : boards[board].language,
    languageOptions: choices(board),
    runtime: choices(board).length ? languageHelp(work.project) : undefined,
    brief: visible ? access?.workspace.instructions : undefined,
    step: visible ? steps[work.step] : undefined,
    stepNumber: work.step + 1,
    stepCount: steps.length,
    role,
    ...(access?.manages
      ? {
          classSettings: {
            ...access.settings,
            starter: undefined,
            tools: permissions,
            step: access.settings.step + 1,
          },
        }
      : {}),
    ...(submission
      ? {
          selectedSubmission: {
            work: submission.submitted,
            output: submission.output,
          },
        }
      : {}),
    ...(role === "learner" ? { permissions, pace: access?.settings.pace } : {}),
    components,
    componentPalette: paletteDefinitions(
      work.project,
      access?.settings.starter,
    ),
    blocks: work.project.blocks,
    boardAt: work.project.boardAt,
    sketch: work.project.sketch,
    model: work.project.model,
    assemblyPieces:
      work.project.model &&
      Object.fromEntries(
        work.project.model.items.flatMap((item, index) => {
          const definition = !item.opened && partDefinition(item.shape);
          return definition
            ? [[index + 1, definition.pieces.map((piece) => piece.name)]]
            : [];
        }),
      ),
    wires: work.project.wires,
    source: code,
    console: output,
    reflection: work.note,
  };
  try {
    await connectDB();
    const reply = await runCourseAgent({
      agent,
      codeLabInstructions:
        coachInstructions(
          level,
          board === "model",
          role,
          board === "sketch" || parsed.data.sketching,
        ) +
        (parsed.data.tutoring
          ? " You are providing a short live hint. Use the current project or latest output to give one specific observation and a next step or question in no more than 55 words. Return plain text suitable for speech. Never claim you can see the learner or their screen."
          : ""),

      course: { title: access?.course.title ?? "CommonLab code lab" },
      courseId: access ? String(access.course._id) : "commonlab-code-lab",
      actor: {
        userId: session.user.id,
        principalId: session.user.identityUserId,
        workspaceId: session.user.identityWorkspaceId,
      },
      role: access?.role ?? "learner",
      liveCopilotPolicy: access?.policy,
      context: {
        page: "code_lab",
        title: access?.workspace.title ?? personal?.title,
        visibleText: JSON.stringify(snapshot),
      },
      message,
      messages: history,
    });
    return Response.json(
      coachAnswer(reply, level, work.project, {
        role,
        settings: access?.settings,
        stepCount: steps.length,
        recipient,
      }),
    );
  } catch {
    return problem(
      "The copilot could not connect. Sign in with Commons and retry. The lesson steps are still available.",
      503,
    );
  }
}
