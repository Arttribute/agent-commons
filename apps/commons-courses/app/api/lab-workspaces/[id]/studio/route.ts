import { lessonOwnerNames } from "@/lib/code-lab/educator";
import { isCall } from "@/lib/code-lab/guidance";
import LabCall from "@/models/LabCall";
import { z } from "zod";
import { studioAccess, problem } from "@/lib/code-lab/access";
import {
  checkWork,
  settingsSchema,
  workSchema,
  type Room,
} from "@/lib/code-lab/project";
import CodeLabWork from "@/models/CodeLabWork";
import LabWorkspace from "@/models/LabWorkspace";

type Context = { params: Promise<{ id: string }> };
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const action = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("configure"),
    revision: z.number().int().positive(),
    settings: settingsSchema,
  }),
  z.object({
    type: z.literal("feedback"),
    id: objectId,
    at: z.string().datetime(),
    text: z.string().trim().min(1).max(1600),
  }),
  z.object({
    type: z.literal("work"),
    work: workSchema,
    submit: z.boolean(),
    output: z.string().max(2000),
  }),
]);
function json(data: unknown) {
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  const access = await studioAccess(id);
  if (access.error) return access.error;
  const { workspace, session, manages, settings, canCoach } = access;
  const query = new URL(request.url).searchParams;
  const submission = query.get("submission");
  if (submission) {
    if (!manages || !objectId.safeParse(submission).success)
      return problem("Forbidden.", 403);
    const item = await CodeLabWork.findOne({
      _id: submission,
      workspaceId: id,
      submittedAt: { $exists: true },
    });
    if (!item?.submittedAt) return problem("Submission not found.", 404);
    return json({
      id: submission,
      name: item.name,
      at: item.submittedAt.toISOString(),
      work: item.submitted,
      output: item.output,
      feedback: item.feedback,
    });
  }
  const ownerId = String(workspace.ownerUserId);
  const names = await lessonOwnerNames([{ course: access.course, ownerId }]);
  const room: Room = {
    id,
    title: workspace.title,
    instructions: workspace.instructions,
    courseSlug: access.course.slug,
    courseTitle: access.course.title,
    ownerName: names.get(ownerId) || "Course educator",
    ownedByMe: ownerId === session.user.id,
    manages,
    settings,
    revision: workspace.revision,
    canCoach,
    ceiling: access.ceiling,
    vision:
      access.policy?.explainCurrentActivity !== false &&
      settings.tools?.vision !== false,
  };
  if (manages) {
    if (isCall(settings.feed) && !settings.paused) {
      const calls = await LabCall.find({
        workspaceId: id,
        revision: workspace.revision,
        educatorId: { $exists: false },
        expiresAt: { $gt: new Date() },
      })
        .select("name key")
        .limit(50)
        .lean();
      room.calls = calls.map(({ name, key }) => ({ name, key }));
    }
    const list = await CodeLabWork.find({
      workspaceId: id,
      submittedAt: { $exists: true },
    })
      .select("name submittedAt feedback.at")
      .sort({ submittedAt: -1 });
    room.submissions = list.map((s) => ({
      id: String(s._id),
      name: s.name,
      at: s.submittedAt!.toISOString(),
      feedback: s.feedback,
    }));
  } else {
    const mine = await CodeLabWork.findOne({
      workspaceId: id,
      userId: session.user.id,
    }).select("draft submittedAt feedback");
    room.saved = mine?.draft;
    room.submittedAt = mine?.submittedAt?.toISOString();
    room.feedback = mine?.feedback;
  }
  return json(room);
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const access = await studioAccess(id);
  if (access.error) return access.error;
  const parsed = action.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return problem("Check your lab settings, wiring and code length.");
  const data = parsed.data;
  if (data.type === "work") {
    if (access.manages) return problem("Only learners submit work.", 403);
    const error = checkWork(access.settings, data.work);
    if (error) return problem(error, 409);
    const user = access.session.user;
    await CodeLabWork.updateOne(
      { workspaceId: id, userId: user.id },
      {
        $set: {
          name: user.name?.slice(0, 100) || "Learner",
          draft: data.work,
          ...(data.submit
            ? {
                submitted: data.work,
                submittedAt: new Date(),
                output: data.output,
              }
            : {}),
        },
      },
      { upsert: true },
    );
    return json({ ok: true });
  }
  if (!access.manages) return problem("Educator access required.", 403);
  if (data.type === "feedback") {
    const saved = await CodeLabWork.updateOne(
      { _id: data.id, workspaceId: id, submittedAt: new Date(data.at) },
      {
        $set: { feedback: { text: data.text, at: new Date().toISOString() } },
      },
    );
    if (!saved.matchedCount)
      return problem(
        "This submission changed. Reopen it before replying.",
        409,
      );
    return json({ ok: true });
  }
  if (data.settings.starter.board !== access.settings.starter.board)
    return problem("Create another lab to change boards.");
  const updated = await LabWorkspace.updateOne(
    { _id: id, revision: data.revision },
    {
      $set: { studio: data.settings },
      $inc: { revision: 1 },
    },
  );
  if (!updated.matchedCount)
    return problem(
      "Another educator updated this lab. Refresh to see the changes.",
      409,
    );
  return json({ ok: true });
}
