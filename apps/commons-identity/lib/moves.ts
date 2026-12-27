import { createHmac, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { projectAccess } from "./platform-api.js";
import { audit, can, forbidden, PlatformError, workspaceFor, type Database } from "./workspaces.js";

type Holder = { principalId: string; workspaceId: string };
type Move = { projectId: string; from: Holder; to: Holder; agentIds?: string[] };

/** Agent Commons keeps an app's agents, files, limits and usage, so it moves them. */
async function askApi(step: "preview" | "move", move: Move) {
  const base = process.env.AGENT_COMMONS_API_URL ?? process.env.SIGNUP_CREDITS_API_URL;
  const secret = process.env.COMMONS_GATEWAY_INTERNAL_SECRET;
  const unavailable = () =>
    new PlatformError(503, "move_unavailable", "Projects cannot be moved right now. Nothing has changed. Try again in a moment.");
  if (!base || !secret) throw unavailable();
  const path = `/v1/app-owner/${step}`;
  const request = {
    timestamp: Math.floor(Date.now() / 1000).toString(),
    id: `move_${randomUUID()}`, actor: "commons-identity", type: "service", scopes: "projects:move",
  };
  const response = await fetch(base.replace(/\/$/, "") + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-commons-timestamp": request.timestamp,
      "x-commons-request-id": request.id,
      "x-commons-actor-id": request.actor,
      "x-commons-actor-type": request.type,
      "x-commons-workspace-id": "",
      "x-commons-project-id": "",
      "x-commons-scopes": request.scopes,
      "x-commons-signature": createHmac("sha256", secret)
        .update([request.timestamp, "POST", path, request.id, request.actor, request.type, "", "", request.scopes].join("\n"))
        .digest("base64url"),
    },
    body: JSON.stringify(move),
    signal: AbortSignal.timeout(20_000),
    redirect: "error",
  }).catch(() => null);
  if (!response?.ok) {
    console.error("Moving a project failed", { projectId: move.projectId, step, status: response?.status ?? "no answer" });
    throw unavailable();
  }
  return ((await response.json()) as { data: Record<string, any> }).data;
}

/** Who may move it, and between which two accounts. */
async function planMove(database: Database, projectId: string, userId: string, workspaceId: unknown) {
  const access = await projectAccess(database, projectId, userId);
  // Making a project is not enough. This hands over what the workspace pays for.
  if (!can(access.role, "projects.manage")) throw forbidden("Only an owner or admin can move a project.");
  if (typeof workspaceId !== "string" || !workspaceId)
    throw new PlatformError(400, "workspace_needed", "Choose the workspace to move it to.");
  const target = await workspaceFor(database, workspaceId, userId);
  if (!can(target.role, "projects.manage"))
    throw forbidden("You need to be an owner or admin of the workspace you move it to.");
  if (target.id === access.workspace.id)
    throw new PlatformError(409, "already_there", "The project is already in this workspace.");
  if (target.kind === "personal")
    throw new PlatformError(409, "personal_workspace", "Move it to a team workspace, so it can belong to more than one person.");
  if (access.project.status === "suspended")
    throw forbidden("This project is suspended. Contact support.");
  return {
    access, target,
    move: {
      projectId,
      from: { principalId: access.principalId, workspaceId: access.workspace.id },
      to: { principalId: target.id, workspaceId: target.id },
    },
  };
}

export async function previewMove(database: Database, projectId: string, userId: string, workspaceId: unknown) {
  const { access, target, move } = await planMove(database, projectId, userId, workspaceId);
  const [found, counted] = await Promise.all([
    askApi("preview", move),
    database.query(
      `select
         (select count(*)::int from commons_project_api_key where project_id = $1 and kind = 'standard'
            and status = 'active' and (expires_at is null or expires_at > now())) as keys,
         (select count(*)::int from commons_workspace_membership a where a.workspace_id = $2 and a.status = 'active'
            and not exists (select 1 from commons_workspace_membership b
              where b.workspace_id = $3 and b.user_id = a.user_id and b.status = 'active')) as leaving`,
      [projectId, access.workspace.id, target.id],
    ),
  ]);
  const { keys, leaving } = counted.rows[0]!;
  return {
    from: access.workspace, to: { id: target.id, name: target.name, kind: target.kind },
    /** Working keys. They stay the same, so the app needs no change. */
    keys,
    /** People here who are not in the other workspace, and lose access. */
    leaving,
    ...found,
  };
}

/**
 * Keys are looked up on every request, so the project answers for its new
 * owner from the very next one. The row changes last and only if Agent Commons
 * has moved its side, and both sides can safely be asked again.
 */
export async function moveProject(
  pool: Pool,
  projectId: string,
  userId: string,
  input: { workspaceId?: unknown; agentIds?: unknown },
) {
  const { access, target, move } = await planMove(pool, projectId, userId, input.workspaceId);
  // Left out, the project takes every agent that only it runs, so its app keeps
  // working and so do the others.
  const agentIds = input.agentIds === undefined
    ? ((await askApi("preview", move)).agents as { agentId: string; others: number }[]).filter((agent) => !agent.others).map((agent) => agent.agentId)
    : input.agentIds;
  if (!Array.isArray(agentIds) || agentIds.length > 200 || agentIds.some((id) => typeof id !== "string"))
    throw new PlatformError(400, "invalid_agents", "agentIds is a list of agent IDs.");
  const client = await pool.connect();
  let agents: string[];
  try {
    await client.query("begin");
    const taken = await client.query(
      `update commons_project p set workspace_id = $2, principal_id = $2, updated_at = now(),
              slug = case when exists (select 1 from commons_project o where o.workspace_id = $2 and o.slug = p.slug)
                          then p.slug || '-' || substr(md5(p.id), 1, 6) else p.slug end
        where id = $1 and workspace_id = $3 returning id`,
      [projectId, target.id, access.workspace.id],
    );
    if (!taken.rows[0])
      throw new PlatformError(409, "already_moved", "Someone has just moved this project. Reload the page.");
    // A playground key belongs to a person's session in the old workspace.
    await client.query(
      `update commons_project_api_key set status = 'revoked', revoked_at = now()
        where project_id = $1 and kind = 'playground' and status = 'active'`,
      [projectId],
    );
    const detail = { from: access.workspace.name, to: target.name };
    for (const [workspaceId, action] of [[access.workspace.id, "project.moved_out"], [target.id, "project.moved_in"]] as const)
      await audit(client, { workspaceId, projectId, userId, action, target: access.project.name, detail });
    agents = (await askApi("move", { ...move, agentIds })).agents ?? [];
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return { ...(await projectAccess(pool, projectId, userId)), agents };
}
