import type { DeveloperApiKey, DeveloperProject } from "./types";

export type WorkspaceRole = "owner" | "admin" | "member" | "billing" | "viewer";
export type Workspace = {
  id: string;
  name: string;
  slug: string;
  kind: "personal" | "team";
  role: WorkspaceRole;
  /** What you may do here, such as `keys.create`. */
  permissions: string[];
  members?: number;
  projects?: number;
  createdAt: string;
};
export type WorkspaceMember = {
  userId: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: WorkspaceRole;
  joinedAt: string;
  /** Active API keys this person created. */
  keys: number;
  you: boolean;
};
export type WorkspaceInvite = {
  id: string;
  email: string;
  role: WorkspaceRole;
  sentAt: string;
  expiresAt: string;
  expired: boolean;
  invitedBy: string | null;
};
/** `link` opens the invitation. Share it yourself when `emailed` is false. */
export type SentInvite = Pick<WorkspaceInvite, "id" | "email" | "role" | "sentAt" | "expiresAt"> & { link: string; emailed: boolean };
/** An invitation waiting for the person who is signed in. */
export type ReceivedInvite = {
  id: string;
  workspace: string;
  role: WorkspaceRole;
  invitedBy: string | null;
  expiresAt: string;
};
export type WorkspaceActivity = { id: string; action: string; at?: string; [key: string]: unknown };

export type ProjectAccess = {
  project: DeveloperProject;
  workspace: { id: string; name: string; kind: "personal" | "team" };
  role: WorkspaceRole;
  permissions: string[];
};

export type AppAllowance = { answersAtOnce: number; requestsPerMinute: number; userAnswersAtOnce: number; userRequestsPerMinute: number };
/** What moving a project would take along, and whether its new workspace can pay. */
export type ProjectMove = {
  from: { id: string; name: string; kind: "personal" | "team" };
  to: { id: string; name: string; kind: "personal" | "team" };
  /** Working keys. They stay the same, so the app needs no change. */
  keys: number;
  /** People who lose access because they are not in the other workspace. */
  leaving: number;
  files: { bytes: number; count: number };
  /** Agents the project has run in the last 90 days. Choose which ones go with it. */
  agents: {
    agentId: string; name: string; avatar: string | null; calls: number;
    /** Other projects of the same owner that run this agent, and would lose it. */
    others: number;
    /** Its wallet, and any money in it, goes along. */
    wallet: boolean;
    /** Skills and tools of yours that stay with you. */
    skills: number; tools: number;
  }[];
  limits: { now: AppAllowance; after: AppAllowance };
  pays: { active: boolean; balanceUsd: number; credits: number };
};

export type StatsRange = "1h" | "24h" | "7d" | "30d" | "90d";
type Counts = {
  requests: number;
  clientErrors: number;
  serverErrors: number;
  /** Median response time in milliseconds. */
  p50: number;
  /** 95 in 100 requests finish within this many milliseconds. */
  p95: number;
};
export type ProjectStats = {
  range: StatsRange;
  from: string;
  bucketSeconds: number;
  totals: Counts & { lastAt: string | null };
  /** The same length of time just before. */
  previous: Counts;
  series: (Omit<Counts, "p50" | "p95"> & { at: string; p50: number | null; p95: number | null })[];
  endpoints: (Counts & { method: string; path: string })[];
  keys: (Counts & { keyId: string | null; name: string | null; kind: string | null; prefix: string | null; lastAt: string })[];
  errors: { statusCode: number; type: string | null; message: string | null; requests: number; lastAt: string }[];
};

export type RequestLog = {
  id: string;
  requestId: string;
  service: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  firstByteMs: number | null;
  responseBytes: number | null;
  errorType: string | null;
  errorMessage: string | null;
  keyId: string | null;
  keyName: string | null;
  keyPrefix: string | null;
  source: "standard" | "playground";
  createdAt: string;
};
export type RequestLogFilters = {
  /** `error` for every failure, a class such as `4xx`, or one code such as `429`. */
  status?: string;
  keyId?: string;
  method?: string;
  source?: "api" | "playground";
  /** Start of the path, such as `/v1/agents`. */
  path?: string;
  /** Part of a path or error, or a full request ID. */
  q?: string;
  from?: string;
  to?: string;
  /** `next` from the page before. */
  cursor?: string;
  /** Up to 100. */
  limit?: number;
};

type Send = <T>(method: string, path: string, body?: unknown) => Promise<T>;
const id = encodeURIComponent;
const search = (filters: Record<string, string | number | undefined>) => {
  const entries = Object.entries(filters).filter(([, value]) => value !== undefined && value !== "");
  return entries.length ? "?" + new URLSearchParams(entries.map(([key, value]) => [key, String(value)])) : "";
};

/** Teams, roles, keys, logs and statistics, for the person who signed in. */
export function platformApi(send: Send) {
  const space = (workspaceId: string) => `/api/platform/workspaces/${id(workspaceId)}`;
  const project = (projectId: string) => `/api/platform/projects/${id(projectId)}`;
  return {
    /** Every role with what it may do. */
    roles: () => send<{ data: { roles: WorkspaceRole[]; permissions: Record<string, WorkspaceRole[]> } }>("GET", "/api/platform/roles"),

    listWorkspaces: () => send<{ data: Workspace[] }>("GET", "/api/platform/workspaces"),
    createWorkspace: (params: { name: string }) => send<{ data: Workspace }>("POST", "/api/platform/workspaces", params),
    renameWorkspace: (workspaceId: string, name: string) => send<{ data: Workspace }>("PATCH", space(workspaceId), { name }),
    /** Stops every key in the workspace at once. Only its owner can do this. */
    closeWorkspace: (workspaceId: string) => send<void>("DELETE", space(workspaceId)),
    /** Who changed what, newest first. */
    activity: (workspaceId: string, before?: string) => send<{ data: { events: WorkspaceActivity[]; next: string | null } }>("GET", `${space(workspaceId)}/activity${search({ before })}`),

    listMembers: (workspaceId: string) => send<{ data: { members: WorkspaceMember[]; invites: WorkspaceInvite[] } }>("GET", `${space(workspaceId)}/members`),
    setRole: (workspaceId: string, userId: string, role: WorkspaceRole) =>
      send<{ data: { members: WorkspaceMember[]; invites: WorkspaceInvite[] } }>("PATCH", `${space(workspaceId)}/members/${id(userId)}`, { role }),
    /** The keys this person created stop working too, unless `keepKeys` is set. */
    removeMember: (workspaceId: string, userId: string, options: { keepKeys?: boolean } = {}) =>
      send<void>("DELETE", `${space(workspaceId)}/members/${id(userId)}${options.keepKeys ? "?keepKeys=true" : ""}`),

    /** Makes someone in the workspace its owner, and gives you another role. Only an owner can do this. */
    handOver: (workspaceId: string, params: { userId: string; role?: Exclude<WorkspaceRole, "owner"> }) =>
      send<{ data: Workspace }>("POST", `${space(workspaceId)}/handover`, params),

    /** Emails a link that lasts seven days. Only an owner can invite another owner. */
    invite: (workspaceId: string, params: { email: string; role?: WorkspaceRole }) =>
      send<{ data: SentInvite }>("POST", `${space(workspaceId)}/invites`, params),
    resendInvite: (workspaceId: string, inviteId: string) =>
      send<{ data: SentInvite }>("POST", `${space(workspaceId)}/invites/${id(inviteId)}/resend`),
    cancelInvite: (workspaceId: string, inviteId: string) => send<void>("DELETE", `${space(workspaceId)}/invites/${id(inviteId)}`),
    /** Invitations waiting for you. */
    receivedInvites: () => send<{ data: ReceivedInvite[] }>("GET", "/api/platform/invites"),
    acceptInvite: (invite: { inviteId: string } | { token: string }) => send<{ data: Workspace }>("POST", "/api/platform/invites/accept", invite),

    getProject: (projectId: string) => send<{ data: ProjectAccess }>("GET", `${project(projectId)}/access`),
    /** Rename, describe, archive or restore a project. An archived project's keys stop working. */
    updateProject: (projectId: string, changes: { name?: string; description?: string | null; environment?: DeveloperProject["environment"]; status?: "active" | "archived" }) =>
      send<{ data: DeveloperProject }>("PATCH", project(projectId), changes),
    /** What moving the project to another workspace would do. Changes nothing. */
    previewMove: (projectId: string, workspaceId: string) =>
      send<{ data: ProjectMove }>("GET", `${project(projectId)}/move${search({ workspaceId })}`),
    /** Moves a live project to another workspace where you are an owner or admin. Its keys, files, limits and history go along, and its app keeps running.
     * Leave out `agentIds` to take every agent that no other project of yours runs. */
    moveProject: (projectId: string, params: { workspaceId: string; agentIds?: string[] }) =>
      send<{ data: ProjectAccess & { agents: string[] } }>("POST", `${project(projectId)}/move`, params),
    renameApiKey: (keyId: string, name: string) => send<{ data: DeveloperApiKey }>("PATCH", `/api/platform/api-keys/${id(keyId)}`, { name }),
    /** A new key with the same permissions. The old one keeps working for `graceHours`, 24 unless you say otherwise. */
    rotateApiKey: (keyId: string, graceHours = 24) =>
      send<{ data: DeveloperApiKey & { key: string } }>("POST", `/api/platform/api-keys/${id(keyId)}/rotate`, { graceHours }),

    /** Requests, failures and response times. */
    stats: (projectId: string, range: StatsRange = "24h") => send<{ data: ProjectStats }>("GET", `${project(projectId)}/stats${search({ range })}`),
    /** Every request the project made, newest first. Message content is never kept. */
    logs: (projectId: string, filters: RequestLogFilters = {}) => send<{ data: { requests: RequestLog[]; next: string | null } }>("GET", `${project(projectId)}/logs${search(filters)}`),
    log: (projectId: string, requestId: string) => send<{ data: RequestLog }>("GET", `${project(projectId)}/logs/${id(requestId)}`),
  };
}
