import type { CommonsClient } from "@agent-commons/sdk";
import { describeEducatorConsole } from "@/lib/educator-nav";
import { Types } from "mongoose";
import type { CopilotUser } from "@/lib/educator-copilot-agent";
import {
  educatorCopilotToolCatalog,
  executeEducatorCopilotTool,
  type CopilotToolContext,
} from "@/lib/educator-copilot-tools";
import { buildManagedCoursesFilter } from "@/lib/educator-auth";
import Course from "@/models/Course";
import Enrollment from "@/models/Enrollment";
import EducatorProfile from "@/models/EducatorProfile";
import ExperienceProject from "@/models/ExperienceProject";
import type { IEducatorCopilotMaterial } from "@/models/EducatorCopilotSession";
import type {
  EducatorCopilotAction,
  EducatorCopilotActionMode,
  EducatorCopilotPageContext,
  EducatorCopilotToolActivity,
} from "@/types/educator-copilot";

export type CopilotStreamEvent =
  | { type: "status"; content: string }
  | { type: "token"; content: string }
  | { type: "activity"; activity: EducatorCopilotToolActivity }
  | { type: "error"; message: string };

export type CopilotTurnResult = {
  reply: string;
  actions: EducatorCopilotAction[];
  activity: EducatorCopilotToolActivity[];
  sessionTitle: string;
};

const TOOL_LABELS: Record<string, string> = {
  get_programme: "Reading programme and cohorts",
  get_programme_bookings: "Checking registrations and payments",
  create_programme: "Preparing programme draft",
  configure_programme: "Preparing programme changes",
  send_programme_receipt: "Preparing receipt email",
  invite_programme_collaborator: "Preparing collaborator invitation",
  get_programme_pages: "Reading programme pages",
  programme_page: "Preparing programme page",
  programme_files: "Organising programme files",
  get_programme_capabilities: "Checking connected production tools",
  list_courses: "Checking your courses",
  get_course: "Reading course structure",
  list_experiences: "Finding immersive experiences",
  get_experience: "Reading the world model",
  list_students: "Looking up students",
  get_student: "Looking up a student",
  get_course_analytics: "Crunching analytics",
  list_assignments: "Checking assignments and reviews",
  list_live_sessions: "Checking live sessions",
  get_live_session: "Reading the live programme",
  list_course_materials: "Checking course materials",
  read_course_resource: "Reading course source",
  read_attachment: "Reading attached file",
  update_lesson: "Drafting a lesson edit",
  add_lesson: "Drafting a new lesson",
  add_module: "Drafting a new module",
  update_module: "Drafting a module edit",
  update_course_overview: "Drafting overview copy",
  create_skill_path: "Drafting a new skill path",
  update_skill_path: "Drafting a skill path edit",
  update_skill_challenge: "Drafting a challenge edit",
  update_experience_world: "Validating a world edit",
  list_studio_labs: "Checking course labs",
  create_studio_lab: "Preparing a lab",
  create_live_session: "Designing a live session",
  update_live_session: "Updating the live programme",
  navigate: "Preparing navigation",
  highlight: "Locating page element",
  remember: "Saving a preference",
  recall_memories: "Recalling preferences",
};

export function toolActivityLabel(tool: string) {
  return TOOL_LABELS[tool] || `Running ${tool.replace(/_/g, " ")}`;
}

/**
 * Compact per-turn workspace snapshot injected into the agent's system prompt
 * via cliContext. Deep data is fetched on demand through the tool catalog.
 */
export async function buildWorkspaceSnapshot({
  user,
  actionMode,
  pageContext,
  materials,
  priorConversation,
  memories,
}: {
  user: CopilotUser;
  actionMode: EducatorCopilotActionMode;
  pageContext?: EducatorCopilotPageContext;
  materials: IEducatorCopilotMaterial[];
  priorConversation?: Array<{ role: string; content: string }>;
  memories?: Array<{ content: string; type?: string; savedAt?: string }>;
}) {
  const filter =
    user.role === "admin"
      ? {}
      : buildManagedCoursesFilter({
          userId: user.id,
          email: user.email,
          role: user.role,
        });
  const courses = await Course.find(filter)
    .select("_id title slug published courseType modules updatedAt activeCohortId cohorts")
    .sort({ updatedAt: -1 })
    .limit(40)
    .lean();
  const educatorProfile = (await EducatorProfile.findOne({ userId: user.id })
    .select("displayName bio organization plan")
    .lean()) as
    | {
        displayName?: string;
        bio?: string;
        organization?: string;
        plan?: string;
      }
    | null;
  const [enrollmentCounts, experienceCounts] = await Promise.all([
    Enrollment.aggregate([
      { $match: { courseId: { $in: courses.map((c) => c._id) } } },
      { $group: { _id: "$courseId", students: { $sum: 1 } } },
    ]),
    ExperienceProject.aggregate([
      { $match: { courseId: { $in: courses.map((c) => c._id) } } },
      { $group: { _id: "$courseId", experiences: { $sum: 1 } } },
    ]),
  ]);
  const studentsByCourse = new Map<string, number>(
    enrollmentCounts.map((row: { _id: Types.ObjectId; students: number }) => [
      String(row._id),
      row.students,
    ])
  );
  const experiencesByCourse = new Map<string, number>(
    experienceCounts.map(
      (row: { _id: Types.ObjectId; experiences: number }) => [
        String(row._id),
        row.experiences,
      ],
    ),
  );

  const currentSlug = extractCourseSlug(pageContext?.path || "");
  const lines: string[] = [];

  lines.push("EDUCATOR WORKSPACE SNAPSHOT");
  lines.push(
    `Educator: ${user.name || "Unknown"}${user.email ? ` <${user.email}>` : ""} (role: ${user.role || "educator"})`
  );
  if (educatorProfile) {
    lines.push(
      `Teaching profile: ${[
        educatorProfile.displayName,
        educatorProfile.organization,
        educatorProfile.plan ? `${educatorProfile.plan} plan` : undefined,
      ]
        .filter(Boolean)
        .join(" · ")}`
    );
    if (educatorProfile.bio) {
      lines.push(`Teaching bio: ${truncate(educatorProfile.bio, 600)}`);
    }
  }
  lines.push(
    `Action mode: ${actionMode.toUpperCase()} — ${
      actionMode === "auto"
        ? "course content tools apply immediately; programme operations queue a concrete approval."
        : "write tools queue proposals the educator must approve; say so when you use them."
    }`
  );

  lines.push("");
  lines.push(`Managed courses (${courses.length}):`);
  if (!courses.length) {
    lines.push("- none yet (they can create one at /educator/courses/new)");
  }
  for (const course of courses) {
    const modules = (course.modules as Array<{ lessons?: unknown[] }>) || [];
    const lessonCount = modules.reduce((sum, mod) => sum + (mod.lessons?.length || 0), 0);
    if (course.cohorts?.length) {
      const active = course.cohorts.find((c: { id: string }) => c.id === course.activeCohortId);
      lines.push(`  Cohorts: ${course.cohorts.length}; featured: ${active ? `${active.id}, ${active.when}, ${active.currency} ${active.price}, ${active.status}` : "none"}. Read get_programme before operations.`);
    }
    lines.push(
      `- "${course.title}" | slug: ${course.slug} | ${course.published ? "published" : "draft"} | ${
        studentsByCourse.get(String(course._id)) || 0
      } students | ${modules.length} modules / ${lessonCount} lessons | ${
        experiencesByCourse.get(String(course._id)) || 0
      } immersive experiences${
        course.slug === currentSlug ? " | ← currently open in the UI" : ""
      }`
    );
  }

  lines.push("");
  lines.push("Navigation map (use with the navigate tool; query views like ?tab= are linkable):");
  lines.push(describeEducatorConsole());

  if (pageContext) {
    lines.push("");
    lines.push("Current page:");
    lines.push(`- path: ${pageContext.path}`);
    if (pageContext.title) lines.push(`- title: ${pageContext.title}`);
    if (pageContext.selection) {
      lines.push(`- educator's selected text: "${truncate(pageContext.selection, 500)}"`);
    }
    const uiLabels = (pageContext.uiMap || [])
      .slice(0, 40)
      .map((item) => `${item.label} (${item.type})`);
    if (uiLabels.length) {
      lines.push(`- visible UI targets (usable with highlight): ${uiLabels.join("; ")}`);
    }
    if (pageContext.visibleText) {
      lines.push(`- visible text excerpt: ${truncate(pageContext.visibleText, 1200)}`);
    }
  }

  if (materials.length) {
    lines.push("");
    lines.push("Files uploaded in this session (read them with read_attachment):");
    for (const material of materials) {
      lines.push(
        `- ${material.name} (${material.type}, ${Math.round(material.size / 1024)} KB, ${material.text.length} extracted chars)${
          material.text ? ` — starts: "${truncate(material.text, 200)}"` : ""
        }`
      );
    }
  }

  if (memories?.length) {
    lines.push("");
    lines.push("Remembered educator preferences and context (apply when relevant):");
    for (const memory of memories.slice(0, 12)) {
      lines.push(
        `- ${truncate(memory.content, 500)}${memory.type ? ` [${memory.type}]` : ""}`
      );
    }
  }

  if (priorConversation?.length) {
    lines.push("");
    lines.push("Earlier conversation in this session (before it was linked to you):");
    for (const message of priorConversation.slice(-8)) {
      lines.push(`${message.role === "user" ? "Educator" : "Copilot"}: ${truncate(message.content, 400)}`);
    }
  }

  return lines.join("\n");
}

/**
 * Run one copilot turn as a single streamed Agent Commons run. Tool calls the
 * agent makes come back as cli_tool_request events, get executed locally with
 * the educator's authorization, and their results are posted back so the run
 * continues — all within this one stream.
 */
export async function streamEducatorCopilotTurn({
  client,
  agentId,
  agentSessionId,
  user,
  message,
  actionMode,
  pageContext,
  materials,
  attachmentFileIds,
  priorConversation,
  onEvent,
}: {
  client: CommonsClient;
  agentId: string;
  agentSessionId?: string;
  user: CopilotUser;
  message: string;
  actionMode: EducatorCopilotActionMode;
  pageContext?: EducatorCopilotPageContext;
  materials: IEducatorCopilotMaterial[];
  attachmentFileIds?: string[];
  priorConversation?: Array<{ role: string; content: string }>;
  onEvent: (event: CopilotStreamEvent) => void | Promise<void>;
}): Promise<CopilotTurnResult> {
  const actions: EducatorCopilotAction[] = [];
  const activity: EducatorCopilotToolActivity[] = [];
  const toolCtx: CopilotToolContext = {
    user,
    actionMode,
    pageContext,
    materials,
    client,
    agentId,
    agentSessionId,
    recordAction: (action) => actions.push(action),
  };

  const cliContext = await buildWorkspaceSnapshot({
    user,
    actionMode,
    pageContext,
    materials,
    priorConversation,
    memories: await retrieveEducatorMemories(client, agentId, message),
  });

  let reply = "";
  let finalText = "";

  const stream = client.agents.stream({
    agentId,
    sessionId: agentSessionId,
    initiatorId: user.identityUserId || user.id,
    messages: [{ role: "user", content: message }],
    cliContext,
    cliTools: educatorCopilotToolCatalog.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    })),
    attachments: attachmentFileIds?.length
      ? attachmentFileIds.map((fileId) => ({ fileId }))
      : undefined,
  });

  for await (const event of stream) {
    if (event.type === "token" && event.content) {
      // Only surface final-answer tokens; commentary phases stay internal.
      if (!event.phase || event.phase === "final_answer") {
        reply += event.content;
        await onEvent({ type: "token", content: event.content });
      }
    } else if (event.type === "cli_tool_request") {
      const toolName = (event.tool || event.toolName || "tool") as string;
      const requestId = event.requestId as string | undefined;
      const args =
        event.args && typeof event.args === "object"
          ? (event.args as Record<string, unknown>)
          : typeof event.args === "string"
            ? safeParse(event.args)
            : {};
      const entry: EducatorCopilotToolActivity = {
        tool: toolName,
        label: toolActivityLabel(toolName),
        status: "running",
      };
      activity.push(entry);
      await onEvent({ type: "activity", activity: { ...entry } });

      const result = await executeEducatorCopilotTool(toolCtx, toolName, args);
      entry.status = result.includes('"error"') ? "error" : "done";
      await onEvent({ type: "activity", activity: { ...entry } });

      if (requestId) {
        await postCliToolResult(client, requestId, result);
      }
    } else if (event.type === "toolStart" || event.type === "tool") {
      const toolName = event.toolName || event.tool || event.name;
      if (toolName && event.type === "toolStart") {
        await onEvent({ type: "status", content: toolActivityLabel(String(toolName)) });
      }
    } else if (event.type === "status") {
      const content =
        (typeof event.content === "string" && event.content) ||
        (typeof event.message === "string" && event.message) ||
        "";
      if (content) await onEvent({ type: "status", content });
    } else if (event.type === "final") {
      finalText = extractEventText(event);
    } else if (event.type === "error" || event.type === "failed") {
      const errorMessage =
        (typeof event.message === "string" && event.message) ||
        (typeof event.content === "string" && event.content) ||
        "The copilot run failed.";
      await onEvent({ type: "error", message: errorMessage });
    }
  }

  let text = reply.trim() || finalText.trim();
  if (!text) {
    text = actions.length
      ? "I've prepared the actions below."
      : "I couldn't produce a reply for that — try rephrasing or asking again.";
    await onEvent({ type: "token", content: text });
  }

  return {
    reply: text,
    actions,
    activity,
    sessionTitle: summarizeSessionTitle(message),
  };
}

/** Post a locally-executed tool result back so the waiting agent run continues. */
async function postCliToolResult(
  client: CommonsClient,
  requestId: string,
  result: string
) {
  try {
    await client.agents.submitCliToolResult(requestId, result);
  } catch (error) {
    console.error("[educator-copilot] failed to post tool result:", error);
  }
}

async function retrieveEducatorMemories(
  client: CommonsClient,
  agentId: string,
  query: string
) {
  try {
    const result = await client.memory.retrieve(
      agentId,
      query.trim() || "educator teaching preferences",
      12
    );
    return (result.data || []).map((memory) => ({
      content: memory.content,
      type: memory.memoryType,
      savedAt: memory.createdAt,
    }));
  } catch {
    return [];
  }
}

function extractEventText(event: unknown): string {
  const record = event && typeof event === "object" ? (event as Record<string, unknown>) : {};
  const payload =
    record.payload && typeof record.payload === "object"
      ? (record.payload as Record<string, unknown>)
      : {};
  for (const candidate of [record.content, payload.content, payload.text, payload.message]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate;
  }
  return "";
}

function safeParse(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function summarizeSessionTitle(message: string) {
  const cleaned = message.replace(/\s+/g, " ").trim();
  return cleaned.length > 50 ? `${cleaned.slice(0, 50)}…` : cleaned || "Copilot session";
}

export function extractCourseSlug(path: string) {
  const match = path.match(/\/educator\/courses\/([^/?#]+)/);
  return match?.[1] || null;
}

function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
