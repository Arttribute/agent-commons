import type { Feed } from "@/lib/code-lab/guidance";
import type { StudioDraft } from "@/lib/code-lab/studio-draft";
import type { ExperienceDocument } from "@/types/experience";
import type { SkillChallenge, SkillPack } from "@/types/skills";
import type { ProgrammeOperation } from "@/lib/educator-programme-schema";
import type {
  LiveActivity,
  LiveSessionAccess,
  LiveSessionPace,
  LiveSessionPart,
  LiveSessionSettings,
} from "@/types/live-session";

export type EducatorCopilotActionMode = "manual" | "auto";

export type EducatorCopilotActionStatus =
  | "proposed"
  | "applying"
  | "applied"
  | "rejected"
  | "blocked"
  | "failed";

export type EducatorCopilotActionSafety =
  | "client_safe"
  | "content_write"
  | "programme_write"
  | "sensitive_blocked";

type ActionBase = {
  id: string;
  label: string;
  reason?: string;
  preview?: string;
  status: EducatorCopilotActionStatus;
  safety: EducatorCopilotActionSafety;
  result?: string;
};

export type EducatorCopilotLessonDraft = {
  feed?: Feed;
  title: string;
  duration?: string;
  description?: string;
  assetUrl?: string;
  assetAlt?: string;
  isFree?: boolean;
};

export type EducatorCopilotCourseMaterialDraft = {
  id: string;
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  kind: "presentation" | "pdf";
  visibility: "course" | "live" | "educator";
  textPreview?: string;
  ownerPrincipalId: string;
  existing?: boolean;
};

export type EducatorCopilotLiveSessionDraft = {
  title: string;
  description?: string;
  pace: LiveSessionPace;
  access: LiveSessionAccess;
  activities: LiveActivity[];
  parts: LiveSessionPart[];
  settings: LiveSessionSettings;
  materials?: EducatorCopilotCourseMaterialDraft[];
};

export type EducatorCopilotAction =
  | (ActionBase & { type: "programme_operation"; operation: ProgrammeOperation })
  | (ActionBase & {
      type: "navigate";
      href: string;
    })
  | (ActionBase & {
      type: "highlight";
      selector: string;
    })
  | (ActionBase & {
      type: "update_course_lesson";
      courseSlug: string;
      moduleIndex: number;
      lessonIndex: number;
      patch: Partial<EducatorCopilotLessonDraft>;
    })
  | (ActionBase & {
      type: "add_lesson";
      courseSlug: string;
      moduleIndex: number;
      lesson: EducatorCopilotLessonDraft;
    })
  | (ActionBase & {
      type: "add_module";
      courseSlug: string;
      module: {
        title: string;
        description?: string;
        assignment?: string;
        lessons: EducatorCopilotLessonDraft[];
      };
      position?: number;
    })
  | (ActionBase & {
      type: "update_module";
      courseSlug: string;
      moduleIndex: number;
      patch: {
        title?: string;
        description?: string;
        assignment?: string;
      };
    })
  | (ActionBase & {
      type: "update_course_overview";
      courseSlug: string;
      patch: {
        tagline?: string;
        description?: string;
        longDescription?: string;
        level?: "beginner" | "intermediate" | "advanced";
        duration?: string;
        tags?: string[];
      };
    })
  | (ActionBase & {
      type: "create_skill_path";
      courseSlug: string;
      skillPath: SkillPack;
    })
  | (ActionBase & {
      type: "update_skill_path";
      courseSlug: string;
      skillPackSlug: string;
      patch: Partial<Omit<SkillPack, "challenges">> & {
        challenges?: SkillChallenge[];
      };
    })
  | (ActionBase & {
      type: "update_skill_challenge";
      courseSlug: string;
      skillPackSlug?: string;
      challengeId: string;
      patch: Partial<Omit<SkillChallenge, "id" | "day">>;
    })
  | (ActionBase & {
      type: "update_experience_world";
      courseSlug: string;
      experienceId: string;
      baseVersion: number;
      document: ExperienceDocument;
    })
  | (ActionBase & {
      type: "create_studio_lab";
      courseSlug: string;
      lab: StudioDraft;
    })
  | (ActionBase & {
      type: "create_live_session";
      courseSlug: string;
      session: EducatorCopilotLiveSessionDraft;
    })
  | (ActionBase & {
      type: "update_live_session";
      feed?: Feed;
      courseSlug: string;
      sessionId: string;
      baseVersion: number;
      patch: Partial<EducatorCopilotLiveSessionDraft>;
    });

export type EducatorCopilotToolActivity = {
  tool: string;
  label: string;
  status: "running" | "done" | "error";
};

export type EducatorCopilotMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  attachments?: EducatorCopilotAttachment[];
  actions?: EducatorCopilotAction[];
  activity?: EducatorCopilotToolActivity[];
};

export type EducatorCopilotAttachment = {
  name: string;
  type: string;
  size: number;
  textPreview?: string;
  fileId?: string;
  status?: "uploaded" | "extracted" | "failed";
};

export type EducatorCopilotPageContext = {
  path: string;
  page: string;
  title?: string;
  visibleText?: string;
  selection?: string;
  formFields?: Record<string, string>;
  uiMap?: Array<{
    label: string;
    type: string;
    selector: string;
    href?: string;
  }>;
};

export type EducatorCopilotSessionSummary = {
  id: string;
  title: string;
  actionMode: EducatorCopilotActionMode;
  currentPath?: string;
  updatedAt: string;
  createdAt: string;
};

export type EducatorCopilotProfile = {
  actionMode: EducatorCopilotActionMode;
  agentId?: string;
  agentReady: boolean;
  copilotName: string;
  customInstructions?: string;
  modelProvider?: string;
  modelId?: string;
  effectiveModel?: string;
  identityLinked: boolean;
  connectionStatus:
    | "ready"
    | "account_unlinked"
    | "reauthorization_required"
    | "service_unavailable"
    | "provisioning_failed";
  connectionMessage?: string;
};

export type EducatorCopilotMemory = {
  id: string;
  type?: string;
  content: string;
  importance?: number;
  createdAt?: string;
};

export type EducatorCopilotConnector = {
  id: string;
  name: string;
  description?: string;
  connectionType: string;
  status?: string;
  toolsDiscovered?: number;
  lastError?: string | null;
};
