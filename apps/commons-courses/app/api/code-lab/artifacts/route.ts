import { connectionIssue, reconnect } from "@/lib/commons-session";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { studioAccess, problem } from "@/lib/code-lab/access";
import {
  requestSchema,
  cloudAction,
  StudioError,
  cloudEnabled,
} from "@/lib/code-lab/cloud";
import { courseCopilotConnection } from "@/lib/course-copilot-connection";
import { defaultCourseAgents } from "@/lib/course-agent-defaults";

export const maxDuration = 60;
export async function POST(req: Request) {
  if (
    req.headers.get("x-commonlab-studio") !== "1" ||
    (req.headers.get("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin")
  )
    return problem("Open this action from your own lab.", 403);
  const session = await auth();
  const issue = connectionIssue(session, true);
  if (issue) return issue;
  if (!session?.user.identityUserId || !session.accessToken) return reconnect();
  const principal = session.user.identityUserId;
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return problem("Check the selected file, size or generation settings.");
  const { id, action } = parsed.data;
  const room = id ? await studioAccess(id) : undefined;
  if (room?.error) return room.error;
  if (room && !room.manages && !cloudEnabled(room.settings))
    return problem(
      "This class does not allow transfers to Library or Arcade right now.",
      403,
    );
  const base = (
    process.env.AGENT_COMMONS_API_URL ||
    process.env.NEXT_PUBLIC_AGENT_COMMONS_API_URL ||
    "https://api.agentcommons.io"
  ).replace(/\/$/, "");
  // Requests always use the signed-in owner's credentials. The lab agent is
  // provisioned only when that owner explicitly starts an Arcade project.
  const request = async (
    path: string,
    body?: unknown,
    method = body ? "POST" : "GET",
  ) => {
    const upload = body instanceof FormData;
    const response = await fetch(base + "/v1" + path, {
      method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(25000),
      headers: {
        Authorization: "Bearer " + session.accessToken,
        "x-initiator": principal,
        "x-owner-id": principal,
        ...(body && !upload ? { "Content-Type": "application/json" } : {}),
      },
      body: upload ? body : body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json().catch(() => null);
    if (response.status === 401) throw reconnect();
    if (!response.ok)
      throw new StudioError(
        response.status === 402
          ? "Check your available Commons credits."
          : response.status === 403
            ? "Your account does not have access to this item."
            : response.status === 429
              ? "Please wait a moment before trying again."
              : "Commons could not process this request. Check the file and model settings.",
      );
    return result?.data ?? result;
  };
  try {
    const result = await cloudAction(action, request, async () => {
      await connectDB();
      const connection = await courseCopilotConnection({
        agent: room?.agent ?? defaultCourseAgents[0],
        course: { title: room?.course.title ?? "CommonLab code lab" },
        courseId: room ? String(room.course._id) : "commonlab-code-lab",
        role: room?.role ?? "learner",
        actor: {
          userId: session.user.id,
          principalId: principal,
          workspaceId: session.user.identityWorkspaceId,
        },
      });
      return connection.agentId;
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof Response && e.status === 401) return e;
    return problem(
      e instanceof StudioError
        ? e.message
        : "This Commons service is unavailable. Your local project is unchanged.",
      e instanceof StudioError ? 400 : 502,
    );
  }
}
