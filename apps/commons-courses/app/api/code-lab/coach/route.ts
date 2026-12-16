import { z } from "zod";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { studioAccess, problem } from "@/lib/code-lab/access";
import {
  allowedLevel,
  coachAnswer,
  coachInstructions,
} from "@/lib/code-lab/assistance";
import { workSchema, checkWork, levels, boards } from "@/lib/code-lab/project";
import { lessonById } from "@/lib/code-lab/lessons";
import { defaultCourseAgents } from "@/lib/course-agent-defaults";
import { runCourseAgent } from "@/lib/course-agent-runtime";

export const maxDuration = 120;
const schema = z.object({
  id: z
    .string()
    .regex(/^[\da-f]{24}$/i)
    .optional(),
  level: z.enum(levels),
  lesson: z.string().max(64).optional(),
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
  const agent = access?.agent ?? defaultCourseAgents[0];
  const { board, components, code } = work.project;
  const visible = access?.policy?.explainCurrentActivity !== false;
  const snapshot = {
    board: boards[board].name,
    language: boards[board].language,
    brief: visible ? access?.workspace.instructions : undefined,
    step: visible ? steps[work.step] : undefined,
    components,
    wires: work.project.wires,
    source: code,
    console: output,
    reflection: work.note,
  };
  try {
    await connectDB();
    const reply = await runCourseAgent({
      agent,
      codeLabInstructions: coachInstructions(level),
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
    return Response.json(coachAnswer(reply, level, work.project));
  } catch {
    return problem(
      "The copilot could not connect. Sign in with Commons and retry. The lesson steps are still available.",
      503,
    );
  }
}
