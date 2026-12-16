import { allowedLevel } from "./assistance";
import { authorizeLabWorkspace } from "@/lib/lab-workspace-access";
import {
  normalizeCourseAgents,
  agentSupportsRole,
} from "@/lib/course-agent-defaults";
import { normalizeLiveLearnerCopilotPolicy } from "@/lib/live-copilot-policy";
import LiveSession from "@/models/LiveSession";
import LiveParticipant from "@/models/LiveParticipant";
import type { LiveLearnerCopilotPolicy } from "@/types/live-session";
import type { Settings } from "./project";

export function problem(error: string, status = 400) {
  return Response.json({ error }, { status });
}

export async function studioAccess(id: string) {
  const result = await authorizeLabWorkspace(id);
  if (result.error) return { error: result.error };
  const settings = result.workspace.studio as Settings | undefined;
  if (!settings) return { error: problem("Code lab not found.", 404) };
  const role = result.manages ? ("educator" as const) : ("learner" as const);
  const agent = normalizeCourseAgents(result.course.agents).find(
    (a) => a.enabled && agentSupportsRole(a, role),
  );
  let policy: LiveLearnerCopilotPolicy | undefined;
  if (!result.manages) {
    // A direct lab link must retain the classroom's copilot restrictions.
    const sessions = await LiveSession.find({
      courseId: result.course._id,
      "activities.labWorkspaceId": id,
      status:
        result.workspace.visibility === "live" ? { $ne: "draft" } : "live",
    }).select("_id settings.learnerCopilot access invitedEmails");
    const joined = !sessions.length
      ? []
      : await LiveParticipant.find({
          sessionId: { $in: sessions.map((s) => s._id) },
          userId: result.session.user.id,
        }).distinct("sessionId");
    const matches = sessions.filter(
      (s) =>
        joined.some((j) => String(j) === String(s._id)) &&
        (s.access !== "invited" ||
          s.invitedEmails?.includes(
            result.session.user.email?.trim().toLowerCase() || "",
          )),
    );
    if (result.workspace.visibility === "live" && !matches.length)
      return { error: problem("Join the live room to open this lab.", 403) };
    for (const room of matches) {
      const next = normalizeLiveLearnerCopilotPolicy(
        room.settings?.learnerCopilot,
      );
      if (!policy) policy = next;
      else
        for (const key of Object.keys(
          next,
        ) as (keyof LiveLearnerCopilotPolicy)[])
          policy[key] = policy[key] && next[key];
    }
  }
  const ceiling = allowedLevel(
    "run",
    !agent
      ? "off"
      : result.manages
        ? "run"
        : settings.paused
          ? "off"
          : settings.ai,
    policy,
  );
  const canCoach = ceiling !== "off";
  return {
    ...result,
    settings,
    canCoach,
    ceiling,
    policy,
    role,
    agent,
    error: null,
  };
}
