import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { createHash } from "node:crypto";
import type { auth } from "../lib/auth.js";
import type { pool } from "../lib/db.js";
import {
  createProject,
  createProjectApiKey,
  exportableProject,
  introspectProjectApiKey,
  listProjectApiKeys,
  listProjects,
  PLATFORM_SCOPES,
  revokeProjectApiKey,
} from "../lib/platform-api.js";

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

  router.get("/projects", async (c) => {
    const user = await sessionUser(c.req.raw);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const result = await listProjects(database, user.id);
    return c.json({ data: result.rows });
  });

  router.post("/projects", async (c) => {
    const user = await sessionUser(c.req.raw);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const body = await c.req.json<{
      workspaceId?: string;
      name?: string;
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
    try {
      const project = await createProject(database, {
        userId: user.id,
        workspaceId: body.workspaceId,
        name: body.name.trim(),
        environment: body.environment,
      });
      return c.json({ data: project }, 201);
    } catch (error) {
      if ((error as Error).message === "workspace_forbidden") {
        return c.json({ error: "forbidden" }, 403);
      }
      throw error;
    }
  });

  router.get("/projects/:projectId/api-keys", async (c) => {
    const user = await sessionUser(c.req.raw);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    try {
      const result = await listProjectApiKeys(
        database,
        c.req.param("projectId"),
        user.id,
      );
      return c.json({ data: result.rows });
    } catch {
      return c.json({ error: "forbidden" }, 403);
    }
  });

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
    const membership = await database.query(
      `select 1 from commons_project p
       join commons_workspace_membership m on m.workspace_id = p.workspace_id
       where p.id = $1 and m.user_id = $2 and m.status = 'active'`,
      [projectId, user.id],
    );
    if (!membership.rows[0]) return c.json({ error: "forbidden" }, 403);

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
    try {
      const key = await createProjectApiKey(database, {
        projectId: c.req.param("projectId"),
        userId: user.id,
        name: body.name.trim(),
        scopes: body.scopes,
        expiresAt: body.expiresAt,
      });
      return c.json({ data: key }, 201);
    } catch {
      return c.json({ error: "forbidden" }, 403);
    }
  });

  router.delete("/api-keys/:keyId", async (c) => {
    const user = await sessionUser(c.req.raw);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    try {
      await revokeProjectApiKey(database, c.req.param("keyId"), user.id);
      return c.body(null, 204);
    } catch {
      return c.json({ error: "forbidden" }, 403);
    }
  });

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
    ];
    const rows = events.map((_, row) =>
      `(${fields.map((_, field) => `$${row * fields.length + field + 1}`).join(",")})`,
    );
    await database.query(
      `insert into commons_api_usage_event
        (request_id, project_id, workspace_id, actor_id, actor_type, service,
         method, path, status_code, duration_ms, response_bytes)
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
