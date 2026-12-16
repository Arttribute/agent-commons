import { iceServers } from "@/lib/code-lab/ice";
import { isCall } from "@/lib/code-lab/guidance";
import { randomUUID } from "node:crypto";
import { studioAccess, problem } from "@/lib/code-lab/access";
import { callAction, callExpiry } from "@/lib/code-lab/guidance";
import LabCall from "@/models/LabCall";

function json(data: unknown) {
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const access = await studioAccess(id);
  if (access.error) return access.error;
  const parsed = callAction.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return problem("Invalid call request.");
  const { session, workspace, settings, manages } = access;
  const action = parsed.data,
    user = session.user;
  const name =
    user.name?.trim().slice(0, 100) || (manages ? "Educator" : "Learner");
  const role = manages ? { educatorId: user.id } : { learnerId: user.id };
  if (action.type === "end") {
    await LabCall.deleteOne({ workspaceId: id, ...role, key: action.key });
    return json({ ok: true });
  }
  if (!isCall(settings.feed) || settings.paused)
    return problem("Live help is off for this class.", 403);
  const filter = { workspaceId: id, revision: workspace.revision };
  if (action.type === "ice") return json({ iceServers: await iceServers() });
  if (action.type === "request") {
    if (manages) return problem("Learners start help requests.", 403);
    const key = randomUUID();
    await LabCall.updateOne(
      { workspaceId: id, learnerId: user.id },
      {
        $set: {
          ...filter,
          key,
          name,
          offer: action.offer,
          expiresAt: new Date(Date.now() + callExpiry),
        },
        $unset: { answer: "", educatorId: "", educatorName: "" },
      },
      { upsert: true },
    );
    return json({ key });
  }
  const active = { ...filter, key: action.key, expiresAt: { $gt: new Date() } };
  if (action.type === "answer") {
    if (!manages) return problem("Educator access required.", 403);
    const saved = await LabCall.updateOne(
      { ...active, educatorId: { $exists: false } },
      {
        $set: {
          answer: action.answer,
          educatorId: user.id,
          educatorName: name,
        },
      },
    );
    if (!saved.matchedCount)
      return problem("This request has expired or was already answered.", 409);
    return json({ ok: true });
  }
  const record = await LabCall.findOne({
    ...active,
    ...(manages ? { educatorId: { $exists: false } } : { learnerId: user.id }),
  });
  if (!record) return problem("This help request has ended.", 404);
  return json(
    manages
      ? { offer: record.offer, name: record.name }
      : { answer: record.answer, name: record.educatorName },
  );
}
