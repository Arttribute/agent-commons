import { NextRequest, NextResponse } from "next/server";
import { requireEducator } from "@/lib/educator-auth";
import { applyEducatorCopilotAction } from "@/lib/educator-copilot-tools";
import EducatorCopilotSession from "@/models/EducatorCopilotSession";
import type { EducatorCopilotAction } from "@/types/educator-copilot";

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const result = await requireEducator();
  if (result.error || !result.session) return result.error;

  const body = (await req.json().catch(() => ({}))) as {
    sessionId?: string;
    actionId?: string;
    decision?: "approve" | "reject";
  };
  if (
    !body ||
    typeof body.sessionId !== "string" ||
    !/^[a-f0-9]{24}$/i.test(body.sessionId) ||
    typeof body.actionId !== "string" ||
    !body.actionId ||
    body.actionId.length > 100 ||
    !["approve", "reject"].includes(body.decision || "")
  ) {
    return NextResponse.json(
      {
        error:
          "sessionId, actionId and an approve or reject decision are required.",
      },
      { status: 400 },
    );
  }

  const session = await EducatorCopilotSession.findOne({
    _id: body.sessionId,
    userId: result.session.userId,
    archived: { $ne: true },
  });
  if (!session) {
    return NextResponse.json({ error: "Session not found." }, { status: 404 });
  }

  let found: {
    messageIndex: number;
    actionIndex: number;
    action: EducatorCopilotAction;
  } | null = null;
  const sessionMessages = session.messages as Array<{
    actions?: EducatorCopilotAction[];
  }>;
  for (
    let messageIndex = 0;
    messageIndex < sessionMessages.length;
    messageIndex += 1
  ) {
    const actions = sessionMessages[messageIndex].actions || [];
    for (let actionIndex = 0; actionIndex < actions.length; actionIndex += 1) {
      const action = actions[actionIndex];
      if (action.id === body.actionId) {
        found = { messageIndex, actionIndex, action };
        break;
      }
    }
    if (found) break;
  }
  if (!found) {
    return NextResponse.json({ error: "Action not found." }, { status: 404 });
  }
  if (found.action.status !== "proposed") {
    return NextResponse.json(
      { error: `This action is already ${found.action.status}.` },
      { status: 409 },
    );
  }

  // Claim one stored action atomically. A second tab cannot send the same email
  // or publish the same proposal while the first request is still running.
  const actionPath = `messages.${found.messageIndex}.actions.${found.actionIndex}`;
  const claimed = await EducatorCopilotSession.updateOne(
    {
      _id: session._id,
      userId: result.session.userId,
      archived: { $ne: true },
      [`${actionPath}.id`]: body.actionId,
      [`${actionPath}.status`]: "proposed",
    },
    { $set: { [`${actionPath}.status`]: "applying" } },
  );
  if (!claimed.modifiedCount)
    return NextResponse.json(
      {
        error:
          "This action is already being handled. Reload the conversation for its result.",
      },
      { status: 409 },
    );

  const nextAction =
    body.decision === "reject"
      ? {
          ...found.action,
          status: "rejected" as const,
          result: "Rejected by educator.",
        }
      : await applyEducatorCopilotAction({
          user: {
            id: result.session.userId,
            email: result.session.email,
            role: result.session.role,
            accessToken: result.session.accessToken,
            accessTokenError: result.session.accessTokenError,
            identityUserId: result.session.identityUserId,
            identityWorkspaceId: result.session.identityWorkspaceId,
          },
          action: found.action,
        });

  await EducatorCopilotSession.updateOne(
    {
      _id: session._id,
      userId: result.session.userId,
      [`${actionPath}.id`]: body.actionId,
      [`${actionPath}.status`]: "applying",
    },
    { $set: { [actionPath]: nextAction } },
  );

  return NextResponse.json({
    action: nextAction,
    session: {
      id: String(session._id),
      title: session.title,
      actionMode: session.actionMode,
      currentPath: session.currentPath,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    },
  });
}
