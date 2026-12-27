import { createHash, randomBytes } from "node:crypto";
import { createCommonsId } from "./ids.js";
import {
  audit, can, cleanName, forbidden, permissionsFor, PlatformError, roleOf, workspaceFor,
  type Database, type Permission, type Role,
} from "./workspaces.js";

export const PLATFORM_SCOPES = [
  "agents:create",
  "agents:read",
  "agents:write",
  "agents:run",
  "compute:read",
  "compute:write",
  "activity:read",
  "usage:read",
  "runtime:chat",
  "runtime:transcribe",
  "runtime:decisions",
  "runtime:speech",
  "runtime:realtime",
  "runtime:media",
  "distribution:read",
  "distribution:claim",
  "billing:read",
  "storage:read",
  "storage:write",
  "storage:delete",
] as const;

const isScope = (value: string) => PLATFORM_SCOPES.includes(value as (typeof PLATFORM_SCOPES)[number]);

const hashKey = (value: string) =>
  createHash("sha256").update(value).digest("hex");

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "project"
  );
}

export const ENVIRONMENTS = ["production", "staging", "development"] as const;

export async function listProjects(database: Database, userId: string) {
  const result = await database.query(
    `select p.id, p.workspace_id as "workspaceId", p.name, p.slug, p.description,
            p.environment, p.status, p.created_at as "createdAt",
            w.name as "workspaceName", w.kind as "workspaceKind", m.role,
            p.created_by_user_id = $1 as mine
       from commons_project p
       join commons_workspace w on w.id = p.workspace_id
       join commons_workspace_membership m on m.workspace_id = p.workspace_id
      where m.user_id = $1 and m.status = 'active'
      order by p.created_at desc`,
    [userId],
  );
  return { rows: result.rows.map((row) => ({ ...row, role: roleOf(row.role) })) };
}

export async function createProject(
  database: Database,
  input: {
    userId: string;
    workspaceId: string;
    name: string;
    description?: string | null;
    environment?: string;
  },
) {
  const workspace = await workspaceFor(database, input.workspaceId, input.userId, "projects.create");
  const name = cleanName(input.name, "Project name", 80);
  const result = await database.query(
    `insert into commons_project
       (id, workspace_id, created_by_user_id, name, slug, environment, description, principal_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id, workspace_id as "workspaceId", name, slug, environment, description,
               status, created_at as "createdAt"`,
    [
      createCommonsId("project"),
      input.workspaceId,
      input.userId,
      name,
      `${slugify(name)}-${randomBytes(3).toString("hex")}`,
      input.environment ?? "production",
      input.description?.trim().slice(0, 280) || null,
      // Work done for a team belongs to the team, not to whoever set it up.
      workspace.kind === "personal" ? null : workspace.id,
    ],
  );
  const project = result.rows[0]!;
  await audit(database, {
    workspaceId: workspace.id, projectId: project.id, userId: input.userId,
    action: "project.created", target: name, detail: { environment: project.environment },
  });
  return project;
}

export type ProjectAccess = {
  project: {
    id: string; name: string; slug: string; description: string | null; environment: string;
    status: string; workspaceId: string; createdAt: string; updatedAt: string;
  };
  workspace: { id: string; name: string; kind: string };
  role: Role;
  permissions: Permission[];
  /** Who owns this project's agents, files and balance on the API. */
  principalId: string;
  userId: string;
  creator: boolean;
};

export async function projectAccess(
  database: Database,
  projectId: string,
  userId: string,
  permission?: Permission,
): Promise<ProjectAccess> {
  const result = await database.query(
    `select p.id, p.name, p.slug, p.description, p.environment, p.status,
            p.workspace_id as "workspaceId", p.created_at as "createdAt", p.updated_at as "updatedAt",
            p.created_by_user_id as "createdBy", p.principal_id as "principalId",
            w.name as "workspaceName", w.kind as "workspaceKind", m.role
       from commons_project p
       join commons_workspace w on w.id = p.workspace_id
       join commons_workspace_membership m on m.workspace_id = p.workspace_id
      where p.id = $1 and m.user_id = $2 and m.status = 'active'`,
    [projectId, userId],
  );
  const row = result.rows[0];
  if (!row) throw forbidden("You do not have access to this project.");
  const { createdBy, principalId, workspaceName, workspaceKind, role: held, ...project } = row;
  const role = roleOf(held);
  const creator = createdBy === userId;
  // People look after the projects they made.
  const own: Permission[] = creator && can(role, "projects.create") ? ["projects.manage", "limits.manage"] : [];
  const permissions = [...new Set([...permissionsFor(role), ...own])];
  if (permission && !permissions.includes(permission)) throw forbidden();
  return {
    project: project as ProjectAccess["project"],
    workspace: { id: project.workspaceId, name: workspaceName, kind: workspaceKind },
    role,
    permissions,
    principalId: principalId ?? createdBy,
    userId,
    creator,
  };
}

export async function exportableProject(database: Database, projectId: string, userId: string) {
  const access = await projectAccess(database, projectId, userId).catch(() => null);
  if (!access || !(access.creator || can(access.role, "projects.manage"))) return undefined;
  const { id, name, environment, slug, status, workspaceId, createdAt, updatedAt } = access.project;
  return { id, name, environment, slug, status, workspaceId, createdAt, updatedAt };
}

export async function updateProject(
  database: Database,
  projectId: string,
  userId: string,
  input: { name?: unknown; description?: unknown; environment?: unknown; status?: unknown },
) {
  const { project } = await projectAccess(database, projectId, userId, "projects.manage");
  const name = input.name === undefined ? project.name : cleanName(input.name, "Project name", 80);
  const description =
    input.description === undefined
      ? project.description
      : String(input.description ?? "").trim().slice(0, 280) || null;
  const environment = input.environment === undefined ? project.environment : String(input.environment);
  if (!ENVIRONMENTS.includes(environment as (typeof ENVIRONMENTS)[number]))
    throw new PlatformError(400, "invalid_environment", "Environment must be production, staging or development.");
  const status = input.status === undefined ? project.status : String(input.status);
  if (status !== project.status && !(status === "active" || status === "archived"))
    throw new PlatformError(400, "invalid_status", "Status must be active or archived.");
  // Only we suspend a project, so nobody else can lift that.
  if (status !== project.status && project.status === "suspended")
    throw forbidden("This project is suspended. Contact support.");
  const result = await database.query(
    `update commons_project
        set name = $2, description = $3, environment = $4, status = $5, updated_at = now()
      where id = $1
      returning id, workspace_id as "workspaceId", name, slug, description, environment,
                status, created_at as "createdAt", updated_at as "updatedAt"`,
    [projectId, name, description, environment, status],
  );
  const action =
    status !== project.status
      ? status === "archived" ? "project.archived" : "project.restored"
      : "project.updated";
  await audit(database, {
    workspaceId: project.workspaceId, projectId, userId, action, target: name,
    detail: name === project.name ? {} : { from: project.name },
  });
  return result.rows[0]!;
}

/** Everything except credentials that hand work to partners or read spending. */
const GENERAL_SCOPES = PLATFORM_SCOPES.filter((s) => !/^(runtime|distribution|storage|billing):/.test(s));
const PLAYGROUND_SCOPES = PLATFORM_SCOPES.filter((s) => !s.startsWith("distribution:"));

const KEY_FIELDS = `id, project_id as "projectId", key_prefix as "keyPrefix", name,
  scopes, status, expires_at as "expiresAt", last_used_at as "lastUsedAt", created_at as "createdAt"`;

async function insertKey(
  database: Database,
  input: {
    projectId: string; environment: string; name: string; scopes: readonly string[];
    expiresAt: string | null; userId: string; kind?: "standard" | "playground";
  },
) {
  const mode = input.environment === "production" ? "live" : "test";
  const raw = `csk_${mode}_${randomBytes(32).toString("base64url")}`;
  const result = await database.query(
    `insert into commons_project_api_key
       (id, project_id, key_prefix, key_hash, name, scopes, expires_at,
        created_by_user_id, kind)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning ${KEY_FIELDS}`,
    [
      createCommonsId("apiKey"),
      input.projectId,
      raw.slice(0, 16),
      hashKey(raw),
      input.name,
      [...input.scopes],
      input.expiresAt,
      input.userId,
      input.kind ?? "standard",
    ],
  );
  return { ...result.rows[0]!, key: raw } as Record<string, any> & { id: string; key: string };
}

/** Storage and spending were limited to the project's own people before roles existed. */
function mayGrant(access: ProjectAccess, scopes: readonly string[]) {
  if (!scopes.some((scope) => scope.startsWith("storage:") || scope === "billing:read")) return true;
  return access.workspace.kind !== "personal" || access.creator || can(access.role, "projects.manage");
}

export async function createProjectApiKey(
  database: Database,
  input: {
    projectId: string;
    userId: string;
    name: string;
    scopes?: string[];
    expiresAt?: string | null;
  },
) {
  const access = await projectAccess(database, input.projectId, input.userId, "keys.create");
  if (access.project.status !== "active")
    throw new PlatformError(409, "project_inactive", "Restore this project before creating keys.");
  const scopes = (input.scopes?.length ? input.scopes : GENERAL_SCOPES).filter(isScope);
  if (!mayGrant(access, scopes)) throw forbidden();
  const name = cleanName(input.name, "Key name", 80);
  const key = await insertKey(database, {
    projectId: input.projectId, environment: access.project.environment, name, scopes,
    expiresAt: input.expiresAt ?? null, userId: input.userId,
  });
  await audit(database, {
    workspaceId: access.workspace.id, projectId: input.projectId, userId: input.userId,
    action: "key.created", target: name, detail: { keyId: key.id, prefix: key.keyPrefix },
  });
  return key;
}

/** A key for one person's playground session. It is short lived and never listed. */
export async function createPlaygroundKey(database: Database, projectId: string, userId: string) {
  const access = await projectAccess(database, projectId, userId, "playground.run");
  if (access.project.status !== "active")
    throw new PlatformError(409, "project_inactive", "This project is not active.");
  await database.query(
    `delete from commons_project_api_key
      where project_id = $1 and kind = 'playground' and expires_at < now() - interval '30 days'`,
    [projectId],
  );
  const scopes = mayGrant(access, PLAYGROUND_SCOPES)
    ? PLAYGROUND_SCOPES
    : PLAYGROUND_SCOPES.filter((scope) => !scope.startsWith("storage:") && scope !== "billing:read");
  return insertKey(database, {
    projectId, environment: access.project.environment, name: "Playground", scopes,
    expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(), userId, kind: "playground",
  });
}

export async function listProjectApiKeys(
  database: Database,
  projectId: string,
  userId: string,
) {
  await projectAccess(database, projectId, userId, "keys.read");
  return database.query(
    `select k.id, k.project_id as "projectId", k.key_prefix as "keyPrefix", k.name,
            k.scopes, k.status, k.expires_at as "expiresAt",
            k.last_used_at as "lastUsedAt", k.created_at as "createdAt",
            k.created_by_user_id as "createdById", u.name as "createdBy",
            not exists (select 1 from commons_project p
              join commons_workspace_membership m on m.workspace_id = p.workspace_id
              where p.id = k.project_id and m.user_id = k.created_by_user_id and m.status = 'active') as "creatorLeft"
       from commons_project_api_key k
       left join "user" u on u.id = k.created_by_user_id
      where k.project_id = $1 and k.kind = 'standard' order by k.created_at desc`,
    [projectId],
  );
}

/** The caller may change a key they made, or any key if they manage keys. */
async function editableKey(database: Database, keyId: string, userId: string) {
  const found = await database.query(
    `select id, project_id as "projectId", name, scopes, status, key_prefix as "keyPrefix",
            created_by_user_id as "createdBy", expires_at as "expiresAt"
       from commons_project_api_key where id = $1 and kind = 'standard'`,
    [keyId],
  );
  const key = found.rows[0];
  if (!key) throw forbidden("This key does not exist or is not yours to change.");
  const access = await projectAccess(database, key.projectId, userId);
  const allowed =
    can(access.role, "keys.manage") ||
    ((key.createdBy === userId || access.creator) && can(access.role, "keys.create"));
  if (!allowed) throw forbidden("Only the person who made this key, or an admin, can change it.");
  return { key, access };
}

export async function renameProjectApiKey(database: Database, keyId: string, userId: string, name: unknown) {
  const { key, access } = await editableKey(database, keyId, userId);
  const next = cleanName(name, "Key name", 80);
  const result = await database.query(
    `update commons_project_api_key set name = $2 where id = $1 returning ${KEY_FIELDS}`,
    [keyId, next],
  );
  await audit(database, {
    workspaceId: access.workspace.id, projectId: key.projectId, userId,
    action: "key.renamed", target: next, detail: { from: key.name },
  });
  return result.rows[0]!;
}

export async function rotateProjectApiKey(
  database: Database,
  keyId: string,
  userId: string,
  graceHours: number,
) {
  const { key, access } = await editableKey(database, keyId, userId);
  if (key.status !== "active" || (key.expiresAt && new Date(key.expiresAt) <= new Date()))
    throw new PlatformError(409, "key_inactive", "This key no longer works. Create a new one instead.");
  if (access.project.status !== "active")
    throw new PlatformError(409, "project_inactive", "Restore this project first.");
  if (!mayGrant(access, key.scopes)) throw forbidden();
  const next = await insertKey(database, {
    projectId: key.projectId, environment: access.project.environment, name: key.name,
    scopes: key.scopes, expiresAt: key.expiresAt, userId,
  });
  if (graceHours > 0)
    await database.query(
      `update commons_project_api_key
          set expires_at = least(coalesce(expires_at, 'infinity'), now() + $2 * interval '1 hour')
        where id = $1`,
      [keyId, graceHours],
    );
  else
    await database.query(
      `update commons_project_api_key set status = 'revoked', revoked_at = now() where id = $1`,
      [keyId],
    );
  await audit(database, {
    workspaceId: access.workspace.id, projectId: key.projectId, userId,
    action: "key.rotated", target: key.name, detail: { graceHours, keyId: next.id, prefix: next.keyPrefix },
  });
  return next;
}

export async function revokeProjectApiKey(
  database: Database,
  keyId: string,
  userId: string,
) {
  const { key, access } = await editableKey(database, keyId, userId);
  await database.query(
    `update commons_project_api_key
        set status = 'revoked', revoked_at = now()
      where id = $1`,
    [keyId],
  );
  await audit(database, {
    workspaceId: access.workspace.id, projectId: key.projectId, userId,
    action: "key.revoked", target: key.name, detail: { prefix: key.keyPrefix },
  });
}

export async function introspectProjectApiKey(
  database: Database,
  rawKey: string,
) {
  const result = await database.query(
    `select k.id as "keyId", k.project_id as "projectId", k.scopes,
            p.workspace_id as "workspaceId", p.principal_id as "principalId",
            p.created_by_user_id as "userId", p.status as "projectStatus",
            owner.user_id as "ownerId",
            k.last_used_at as "lastUsedAt", k.created_by_user_id as issuer, issuer.role as "issuerRole"
       from commons_project_api_key k
       join commons_project p on p.id = k.project_id
       left join commons_workspace_membership owner
         on owner.user_id = p.created_by_user_id and owner.workspace_id = p.workspace_id and owner.status = 'active'
       left join commons_workspace_membership issuer
         on issuer.user_id = k.created_by_user_id and issuer.workspace_id=p.workspace_id and issuer.status='active'
      where k.key_hash = $1 and k.status = 'active'
        and (k.expires_at is null or k.expires_at > now())`,
    [hashKey(rawKey)],
  );
  const record = result.rows[0];
  if (!record || record.projectStatus !== "active") return null;
  if (!record.principalId) {
    // A personal project acts as its creator, so it stops when they are gone.
    if (!record.ownerId) return null;
    if (record.scopes?.some((scope: string) => (scope.startsWith("storage:") || scope === "billing:read")) &&
        record.issuer !== record.userId && !["owner","admin"].includes(record.issuerRole)) return null;
  }
  if (!record.lastUsedAt || Date.now() - new Date(record.lastUsedAt).getTime() >= 60_000) {
    void database
    .query(
      `update commons_project_api_key set last_used_at = now() where id = $1
       and (last_used_at is null or last_used_at < now() - interval '1 minute')`,
      [record.keyId],
    )
    .catch(() => {});
  }
  return {
    active: true,
    actorId: record.principalId ?? record.userId,
    actorType: "user",
    workspaceId: record.workspaceId,
    projectId: record.projectId,
    keyId: record.keyId,
    scopes: record.scopes ?? [],
    credentialType: "project_api_key",
  };
}
