import { timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { createHash } from "node:crypto";
import type { auth } from "../lib/auth.js";
import type { pool } from "../lib/db.js";
import { sendIdentityEmail } from "../lib/auth-config.js";
import {
  projectLogs, projectRequest, projectStats, statsRange, workspaceTraffic,
} from "../lib/observability.js";
import {
  createPlaygroundKey,
  createProject,
  createProjectApiKey,
  exportableProject,
  introspectProjectApiKey,
  listProjectApiKeys,
  listProjects,
  PLATFORM_SCOPES,
  projectAccess,
  renameProjectApiKey,
  revokeProjectApiKey,
  rotateProjectApiKey,
  updateProject,
} from "../lib/platform-api.js";
import { moveProject, previewMove } from "../lib/moves.js";
import {
  acceptInvite, changeRole, closeWorkspace, createInvite, createWorkspace, handOver, invitesFor,
  listActivity, listMembers, listWorkspaces, lookupInvite, PERMISSIONS, PlatformError,
  removeMember, renameWorkspace, renewInvite, revokeInvite, ROLES, workspaceFor,
} from "../lib/workspaces.js";
import { escapeHtml } from "./ui.js";

const ROLE_TEXT: Record<string, string> = {
  owner: "an owner", admin: "an admin", member: "a member", billing: "a billing manager", viewer: "a viewer",
};

function secureEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createPlatformRouter(
  authService: typeof auth,
  database: typeof pool,
) {
  const router = new Hono();

  router.onError((error, c) => {
    if (error instanceof PlatformError)
      return c.json({ error: error.message, code: error.code }, error.status);
    if (error instanceof SyntaxError)
      return c.json({ error: "Send a JSON body.", code: "invalid_json" }, 400);
    throw error;
  });

  type User = {
    id: string; name?: string | null; email?: string | null;
    emailVerified?: boolean | null; image?: string | null;
  };
  /** Everything a person does here needs them, and is never cached. */
  function signedIn(handler: (c: Context, user: User) => Promise<Response>) {
    return async (c: Context) => {
      c.header("Cache-Control", "private, no-store");
      const user = (await sessionUser(c.req.raw)) as User | null;
      if (!user) return c.json({ error: "unauthorized" }, 401);
      return handler(c, user);
    };
  }
  const param = (c: Context, name: string) => c.req.param(name) as string;
  const appOrigin = () =>
    new URL(process.env.RETURN_TO_AGENT_COMMONS ?? "https://www.agentcommons.io/login").origin;

  /** The invitation stands even if the email fails: the sender gets the link too. */
  async function sendInvite(
    user: User,
    { invite, token, workspace }: Awaited<ReturnType<typeof createInvite>>,
  ) {
    const link = `${appOrigin()}/invite?token=${token}`;
    const inviter = escapeHtml(user.name || user.email || "A teammate");
    const emailed = await sendIdentityEmail({
      to: invite.email,
      from: process.env.AGENT_COMMONS_ONBOARDING_FROM_EMAIL ??
        process.env.IDENTITY_FROM_EMAIL ?? "Agent Commons <onboarding-agentcommons@agentcommons.io>",
      subject: `Join ${workspace.name} on Agent Commons`,
      heading: `Join ${escapeHtml(workspace.name)}`,
      body: `${inviter} invited you to work together on Agent Commons as ${ROLE_TEXT[invite.role]}.
        This invitation is for ${escapeHtml(invite.email)} and works for 7 days. If you were not expecting it, you can ignore this email.`,
      url: link,
      action: "Accept invitation",
    }).then(() => true, (error) => {
      console.error("Invitation email failed", error instanceof Error ? error.message : error);
      return false;
    });
    return { ...invite, link, emailed };
  }

  async function sessionUser(request: Request) {
    const session = await authService.api.getSession({
      headers: request.headers,
    });
    if (session?.user) return session.user;

    // Product apps keep the Commons OAuth access token in their server-side
    // session. Accept that token here so they can proxy developer-project
    // management without forwarding cross-domain browser cookies.
    const bearer = (request.headers.get("authorization") ?? "").replace(
      /^Bearer\s+/i,
      "",
    );
    if (!bearer) return null;
    const result = await database.query(
      `select u.id, u.name, u.email, u."emailVerified",
              u.image, u."defaultWorkspaceId"
         from "oauthAccessToken" t
         join "user" u on u.id = t."userId"
        where t.token = $1 and t."expiresAt" > now()
        limit 1`,
      [createHash("sha256").update(bearer).digest("base64url")],
    );
    return result.rows[0] ?? null;
  }

  router.get("/scopes", (c) => c.json({ data: PLATFORM_SCOPES }));

  router.get("/roles", (c) => c.json({ data: { roles: ROLES, permissions: PERMISSIONS } }));

  router.get("/workspaces", signedIn(async (c, user) =>
    c.json({ data: await listWorkspaces(database, user.id) })));
  router.post("/workspaces", signedIn(async (c, user) =>
    c.json({ data: await createWorkspace(database, user.id, await c.req.json()) }, 201)));
  router.get("/workspaces/:workspaceId", signedIn(async (c, user) =>
    c.json({ data: await workspaceFor(database, param(c, "workspaceId"), user.id) })));
  router.patch("/workspaces/:workspaceId", signedIn(async (c, user) =>
    c.json({ data: await renameWorkspace(database, param(c, "workspaceId"), user.id, await c.req.json()) })));
  router.delete("/workspaces/:workspaceId", signedIn(async (c, user) => {
    await closeWorkspace(database, param(c, "workspaceId"), user.id);
    return c.body(null, 204);
  }));
  router.get("/workspaces/:workspaceId/traffic", signedIn(async (c, user) => {
    await workspaceFor(database, param(c, "workspaceId"), user.id, "usage.read");
    return c.json({ data: await workspaceTraffic(database, param(c, "workspaceId")) });
  }));
  router.get("/workspaces/:workspaceId/activity", signedIn(async (c, user) =>
    c.json({ data: await listActivity(database, param(c, "workspaceId"), user.id, c.req.query("before")) })));

  router.get("/workspaces/:workspaceId/members", signedIn(async (c, user) =>
    c.json({ data: await listMembers(database, param(c, "workspaceId"), user.id) })));
  router.patch("/workspaces/:workspaceId/members/:userId", signedIn(async (c, user) => {
    const { role } = await c.req.json<{ role?: unknown }>();
    await changeRole(database, param(c, "workspaceId"), user.id, param(c, "userId"), role);
    return c.json({ data: await listMembers(database, param(c, "workspaceId"), user.id) });
  }));
  router.delete("/workspaces/:workspaceId/members/:userId", signedIn(async (c, user) => {
    await removeMember(database, param(c, "workspaceId"), user.id, param(c, "userId"), {
      revokeKeys: c.req.query("keepKeys") !== "true",
    });
    return c.body(null, 204);
  }));

  router.post("/workspaces/:workspaceId/handover", signedIn(async (c, user) => {
    await handOver(database, param(c, "workspaceId"), user.id, await c.req.json());
    return c.json({ data: await workspaceFor(database, param(c, "workspaceId"), user.id) });
  }));

  router.post("/workspaces/:workspaceId/invites", signedIn(async (c, user) => {
    const made = await createInvite(database, param(c, "workspaceId"), user, await c.req.json());
    return c.json({ data: await sendInvite(user, made) }, 201);
  }));
  router.post("/workspaces/:workspaceId/invites/:inviteId/resend", signedIn(async (c, user) => {
    const made = await renewInvite(database, param(c, "workspaceId"), user.id, param(c, "inviteId"));
    return c.json({ data: await sendInvite(user, made) });
  }));
  router.delete("/workspaces/:workspaceId/invites/:inviteId", signedIn(async (c, user) => {
    await revokeInvite(database, param(c, "workspaceId"), user.id, param(c, "inviteId"));
    return c.body(null, 204);
  }));

  router.get("/invites", signedIn(async (c, user) => c.json({ data: await invitesFor(database, user) })));
  router.post("/invites/lookup", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const { token } = await c.req.json<{ token?: unknown }>();
    return c.json({ data: await lookupInvite(database, token) });
  });
  router.post("/invites/accept", signedIn(async (c, user) =>
    c.json({ data: await acceptInvite(database, user, await c.req.json()) })));

  router.get("/projects", signedIn(async (c, user) =>
    c.json({ data: (await listProjects(database, user.id)).rows })));

  router.post("/projects", signedIn(async (c, user) => {
    const body = await c.req.json<{
      workspaceId?: string;
      name?: string;
      description?: string;
      environment?: string;
    }>();
    if (!body.workspaceId || !body.name?.trim()) {
      return c.json({ error: "workspaceId and name are required" }, 400);
    }
    if (
      body.environment &&
      !["production", "development", "staging"].includes(body.environment)
    ) {
      return c.json(
        { error: "environment must be production, development, or staging" },
        400,
      );
    }
    const project = await createProject(database, {
      userId: user.id,
      workspaceId: body.workspaceId,
      name: body.name.trim(),
      description: typeof body.description === "string" ? body.description : null,
      environment: body.environment,
    });
    return c.json({ data: project }, 201);
  }));

  router.patch("/projects/:projectId", signedIn(async (c, user) =>
    c.json({ data: await updateProject(database, param(c, "projectId"), user.id, await c.req.json()) })));
  router.get("/projects/:projectId/move", signedIn(async (c, user) =>
    c.json({ data: await previewMove(database, param(c, "projectId"), user.id, c.req.query("workspaceId")) })));
  router.post("/projects/:projectId/move", signedIn(async (c, user) =>
    c.json({ data: await moveProject(database, param(c, "projectId"), user.id, await c.req.json()) })));
  router.get("/projects/:projectId/access", signedIn(async (c, user) =>
    c.json({ data: await projectAccess(database, param(c, "projectId"), user.id) })));
  router.post("/projects/:projectId/playground-key", signedIn(async (c, user) =>
    c.json({ data: await createPlaygroundKey(database, param(c, "projectId"), user.id) }, 201)));

  router.get("/projects/:projectId/stats", signedIn(async (c, user) => {
    const range = statsRange(c.req.query("range"));
    await projectAccess(database, param(c, "projectId"), user.id, "usage.read");
    return c.json({ data: await projectStats(database, param(c, "projectId"), range) });
  }));
  router.get("/projects/:projectId/logs", signedIn(async (c, user) => {
    await projectAccess(database, param(c, "projectId"), user.id, "logs.read");
    return c.json({ data: await projectLogs(database, param(c, "projectId"), c.req.query()) });
  }));
  router.get("/projects/:projectId/logs/:requestId", signedIn(async (c, user) => {
    await projectAccess(database, param(c, "projectId"), user.id, "logs.read");
    return c.json({ data: await projectRequest(database, param(c, "projectId"), param(c, "requestId")) });
  }));

  router.get("/projects/:projectId/api-keys", signedIn(async (c, user) =>
    c.json({ data: (await listProjectApiKeys(database, param(c, "projectId"), user.id)).rows })));

  router.get("/projects/:projectId/export", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const user = await sessionUser(c.req.raw);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const id = c.req.param("projectId");
    const project = await exportableProject(database, id, user.id);
    if (!project) return c.json({ error: "forbidden" }, 403);
    const cursor = c.req.query("cursor") || "";
    if (cursor && (!/^\d{1,19}-\d{1,19}$/.test(cursor) ||
        cursor.split("-").some(n => BigInt(n) > BigInt("9223372036854775807"))))
      return c.json({ error: "Invalid cursor" }, 400);
    const [after, end] = cursor ? cursor.split("-") : ["0", (await database.query(
      "select coalesce(max(id),0)::text as last from commons_api_usage_event where project_id=$1", [id]
    )).rows[0].last];
    const usage = await database.query(
      `select id::text as seq, request_id as "requestId", service, method, path, status_code as "statusCode",
              duration_ms as "durationMs", response_bytes as "responseBytes", created_at as "createdAt"
       from commons_api_usage_event where project_id=$1 and id>$2::bigint and id<=$3::bigint
       order by id limit 501`, [id, after, end],
    );
    const events = usage.rows.slice(0,500);
    const next = usage.rows.length>500 ? events[499].seq+"-"+end : null;
    const keys = cursor ? undefined : (await listProjectApiKeys(database,id,user.id)).rows.map(
      ({id,name,status,scopes,createdAt,lastUsedAt,expiresAt}) => ({id,name,status,scopes,createdAt,lastUsedAt,expiresAt})
    );
    return c.json({data:{project,keys,events,next}});
  });

  router.get("/projects/:projectId/usage", async (c) => {
    const user = await sessionUser(c.req.raw);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const projectId = c.req.param("projectId");
    await projectAccess(database, projectId, user.id, "usage.read");

    const [summary, daily, recent, operations] = await Promise.all([
      database.query(
        `select count(*)::int as "requests",
                count(*) filter (where status_code >= 400)::int as "errors",
                coalesce(avg(duration_ms)::int, 0) as "averageLatencyMs"
         from commons_api_usage_event
         where project_id = $1 and created_at >= now() - interval '7 days'`,
        [projectId],
      ),
      database.query(
        `select created_at::date as day,
                count(*)::int as requests,
                count(*) filter (where status_code >= 400)::int as errors
         from commons_api_usage_event
         where project_id = $1 and created_at >= now() - interval '7 days'
         group by created_at::date order by created_at::date`,
        [projectId],
      ),
      database.query(
        `select request_id as "requestId", method, path, status_code as "statusCode",
                duration_ms as "durationMs", created_at as "createdAt"
         from commons_api_usage_event where project_id = $1
         order by created_at desc limit 20`,
        [projectId],
      ),
      database.query(
        `select service, path, count(*)::int as requests,
                count(*) filter (where status_code >= 400)::int as errors,
                coalesce(avg(duration_ms)::int, 0) as "averageLatencyMs"
           from commons_api_usage_event
          where project_id = $1 and created_at >= now() - interval '7 days'
          group by service, path order by requests desc limit 100`,
        [projectId],
      ),
    ]);
    return c.json({ data: { summary: summary.rows[0], daily: daily.rows, recent: recent.rows, operations: operations.rows } });
  });

  router.post("/projects/:projectId/api-keys", async (c) => {
    const user = await sessionUser(c.req.raw);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const body = await c.req.json<{
      name?: string;
      scopes?: string[];
      expiresAt?: string | null;
    }>();
    if (!body.name?.trim()) return c.json({ error: "name is required" }, 400);
    const invalidScope = body.scopes?.find(
      (scope) => !PLATFORM_SCOPES.includes(scope as any),
    );
    if (invalidScope) {
      return c.json({ error: `unsupported scope: ${invalidScope}` }, 400);
    }
    if (body.expiresAt) {
      const expiresAt = new Date(body.expiresAt);
      if (
        Number.isNaN(expiresAt.getTime()) ||
        expiresAt.getTime() <= Date.now()
      ) {
        return c.json(
          { error: "expiresAt must be a future ISO 8601 timestamp" },
          400,
        );
      }
    }
    c.header("Cache-Control", "private, no-store");
    const key = await createProjectApiKey(database, {
      projectId: c.req.param("projectId"),
      userId: user.id,
      name: body.name.trim(),
      scopes: body.scopes,
      expiresAt: body.expiresAt,
    });
    return c.json({ data: key }, 201);
  });

  router.patch("/api-keys/:keyId", signedIn(async (c, user) => {
    const { name } = await c.req.json<{ name?: unknown }>();
    return c.json({ data: await renameProjectApiKey(database, param(c, "keyId"), user.id, name) });
  }));
  router.post("/api-keys/:keyId/rotate", signedIn(async (c, user) => {
    const { graceHours = 24 } = await c.req.json<{ graceHours?: number }>().catch(() => ({ graceHours: 24 }));
    if (!Number.isInteger(graceHours) || graceHours < 0 || graceHours > 168)
      return c.json({ error: "graceHours must be a whole number from 0 to 168" }, 400);
    return c.json({ data: await rotateProjectApiKey(database, param(c, "keyId"), user.id, graceHours) }, 201);
  }));
  router.delete("/api-keys/:keyId", signedIn(async (c, user) => {
    await revokeProjectApiKey(database, param(c, "keyId"), user.id);
    return c.body(null, 204);
  }));

  router.post("/internal/api-keys/introspect", async (c) => {
    const expected = process.env.COMMONS_GATEWAY_INTERNAL_SECRET ?? "";
    const provided = c.req.header("x-commons-internal-secret") ?? "";
    if (!expected || !secureEqual(expected, provided)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    const body = await c.req.json<{ key?: string }>();
    if (!body.key?.startsWith("csk_")) {
      return c.json({ active: false });
    }
    const principal = await introspectProjectApiKey(database, body.key);
    return c.json(principal ?? { active: false });
  });

  router.post("/internal/oauth-tokens/introspect", async (c) => {
    const expected = process.env.COMMONS_GATEWAY_INTERNAL_SECRET ?? "";
    const provided = c.req.header("x-commons-internal-secret") ?? "";
    if (!expected || !secureEqual(expected, provided)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    const body = await c.req.json<{ token?: string }>();
    if (!body.token) return c.json({ active: false });
    const result = await database.query(
      `select
         t."userId" as "actorId",
         u."defaultWorkspaceId" as "workspaceId",
         t.scopes,
         t."clientId",
         t."expiresAt"
       from "oauthAccessToken" t
       join "user" u on u.id = t."userId"
       where t.token = $1
         and t."expiresAt" > now()
       limit 1`,
      [createHash("sha256").update(body.token).digest("base64url")],
    );
    const token = result.rows[0];
    if (!token) return c.json({ active: false });
    return c.json({
      active: true,
      actorId: token.actorId,
      actorType: "user",
      workspaceId: token.workspaceId,
      projectId: null,
      scopes: Array.isArray(token.scopes) ? token.scopes : [],
      credentialType: "oauth",
      clientId: token.clientId,
      expiresAt: token.expiresAt,
    });
  });

  router.post("/internal/usage", async (c) => {
    const expected = process.env.COMMONS_GATEWAY_INTERNAL_SECRET ?? "";
    const provided = c.req.header("x-commons-internal-secret") ?? "";
    if (!expected || !secureEqual(expected, provided)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    const body = await c.req.json<Record<string, unknown>>();
    // The gateway sends requests together. A single one is the older form.
    const events = Array.isArray(body.events) ? body.events : [body];
    if (!events.length || events.length > 1_000)
      return c.json({ error: "Send 1 to 1000 events" }, 400);
    const fields = [
      "requestId", "projectId", "workspaceId", "actorId", "actorType", "service",
      "method", "path", "statusCode", "durationMs", "responseBytes",
      "keyId", "errorType", "errorMessage", "firstByteMs",
    ];
    const rows = events.map((_, row) =>
      `(${fields.map((_, field) => `$${row * fields.length + field + 1}`).join(",")})`,
    );
    await database.query(
      `insert into commons_api_usage_event
        (request_id, project_id, workspace_id, actor_id, actor_type, service,
         method, path, status_code, duration_ms, response_bytes,
         api_key_id, error_type, error_message, first_byte_ms)
       values ${rows.join(",")}
       on conflict (request_id) do nothing`,
      events.flatMap((event: Record<string, unknown>) =>
        fields.map((field) => event?.[field] ?? null),
      ),
    );
    return c.body(null, 202);
  });

  return router;
}
