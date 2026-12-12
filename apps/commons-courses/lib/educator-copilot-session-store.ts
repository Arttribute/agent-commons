import EducatorCopilotSession from "@/models/EducatorCopilotSession";
import type {
  IEducatorCopilotMessage,
  IEducatorCopilotSession,
} from "@/models/EducatorCopilotSession";

/** Append without replacing approval states changed during a long agent run. */
export async function appendEducatorCopilotMessage(
  sessionId: string,
  userId: string,
  message: IEducatorCopilotMessage,
  patch: Record<string, unknown> = {},
) {
  const session = await EducatorCopilotSession.findOneAndUpdate(
    { _id: sessionId, userId, archived: { $ne: true } },
    { $push: { messages: message }, $set: patch },
    { new: true },
  );
  if (!session) throw new Error("Copilot session is no longer available");
  return session as IEducatorCopilotSession;
}
