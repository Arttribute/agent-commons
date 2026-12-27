/**
 * Workspaces, roles, invitations, keys, logs and stats against a real
 * Postgres. Set PLATFORM_TEST_DATABASE_URL to a disposable database.
 */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";

const connectionString = process.env.PLATFORM_TEST_DATABASE_URL;
if (!connectionString) throw new Error("PLATFORM_TEST_DATABASE_URL is required");
process.env.COMMONS_IDENTITY_NO_LISTEN = "true";
process.env.BETTER_AUTH_URL = "http://identity.test";
process.env.BETTER_AUTH_SECRET = "test-secret-that-is-deliberately-longer-than-thirty-two-characters";
process.env.COMMONS_GATEWAY_INTERNAL_SECRET = "internal-test-secret";
process.env.RETURN_TO_AGENT_COMMONS = "https://app.test/login";
delete process.env.RESEND_API_KEY;

const schema = `platform_test_${randomBytes(4).toString("hex")}`;
const admin = new Pool({ connectionString, max: 1 });
await admin.query(`create schema ${schema}`);
const database = new Pool({ connectionString, max: 6, options: `-c search_path=${schema}` });
const log = console.log;
const emails: string[] = [];
console.log = (...values: unknown[]) =>
  String(values[0]).startsWith("[identity-email]") ? void emails.push(String(values[0])) : log(...values);

try {
  for (const file of ["better-auth", "001-commons-identity-domain", "002-api-platform"])
    await database.query(await readFile(resolve(`migrations/${file}.sql`), "utf8"));

  // Someone who was here before this release.
  const person = async (id: string, options: { verified?: boolean } = {}) => {
    const user = `usr_${id}`;
    await database.query(
      `insert into "user" (id, name, email, "emailVerified", "defaultWorkspaceId") values ($1, $2, $3, $4, $5)`,
      [user, id[0]!.toUpperCase() + id.slice(1), `${id}@example.com`, options.verified ?? true, `wsp_${id}`],
    );
    await database.query(
      `insert into commons_workspace (id, name, slug, kind) values ($1, $2, $3, 'personal')`,
      [`wsp_${id}`, `${id} workspace`, id],
    );
    await database.query(
      `insert into commons_workspace_membership (id, workspace_id, user_id, role) values ($1, $2, $3, 'owner')`,
      [`mem_${id}`, `wsp_${id}`, user],
    );
    await database.query(
      `insert into "oauthAccessToken" (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
       values ($1, $2, 'app', $3, now() + interval '1 hour', now(), '[]')`,
      [`tok_${id}`, createHash("sha256").update(`token-${id}`).digest("base64url"), user],
    );
    return user;
  };
  await database.query(
    `insert into "oauthClient" (id, "clientId", "redirectUris") values ('app', 'app', '[]')`,
  );
  await person("ada");
  const oldKey = "csk_live_from_before";
  await database.query(
    `insert into commons_project (id, workspace_id, created_by_user_id, name, slug) values ('prj_old', 'wsp_ada', 'usr_ada', 'Old', 'old')`,
  );
  await database.query(
    `insert into commons_project_api_key (id, project_id, key_prefix, key_hash, name, scopes, created_by_user_id)
     values ('key_old', 'prj_old', 'csk_live_from', $1, 'Old key', '{agents:run,storage:read}', 'usr_ada')`,
    [createHash("sha256").update(oldKey).digest("hex")],
  );

  const { PLATFORM_SCHEMA } = await import("../lib/platform-schema.js");
  await database.query(await readFile(resolve("migrations/005-profile-overrides.sql"), "utf8"));
  await database.query(PLATFORM_SCHEMA);
  await database.query(PLATFORM_SCHEMA); // Runs on every start.

  const { createIdentityApp } = await import("../src/index.js");
  const noSession = { api: { getSession: async () => null } };
  const app = createIdentityApp(noSession as never, database as never);

  const call = async (who: string | null, method: string, path: string, body?: unknown) => {
    const response = await app.request(`http://identity.test/api/platform${path}`, {
      method,
      headers: {
        ...(who ? { authorization: `Bearer token-${who}` } : {}),
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const json = text ? JSON.parse(text) : null;
    return { status: response.status, data: json?.data, error: json?.error, code: json?.code };
  };
  const internal = async (path: string, body: unknown) => {
    const response = await app.request(`http://identity.test/api/platform/internal/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-commons-internal-secret": "internal-test-secret" },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return text ? JSON.parse(text) : response.status;
  };
  const introspect = (key: string) => internal("api-keys/introspect", { key });
  const ok = (result: { status: number; error?: string }, status = 200) =>
    assert.equal(result.status, status, `expected ${status}, got ${result.status}: ${result.error}`);

  // Existing keys keep working as the person who made the project.
  const before = await introspect(oldKey);
  assert.equal(before.actorId, "usr_ada");
  assert.equal(before.workspaceId, "wsp_ada");
  assert.equal(before.keyId, "key_old");

  for (const id of ["ben", "cy", "dee", "eve"]) await person(id);
  await person("fay", { verified: false });

  // Signed-out callers see nothing.
  for (const path of ["/workspaces", "/projects", "/invites", "/projects/prj_old/logs", "/projects/prj_old/stats"])
    ok(await call(null, "GET", path), 401);
  ok(await call("ben", "GET", "/projects/prj_old/logs"), 403);
  ok(await call("ben", "GET", "/projects/prj_old/access"), 403);
  ok(await call("ben", "POST", "/projects/prj_old/playground-key"), 403);

  // Teams.
  ok(await call("ada", "POST", "/workspaces", { name: "" }), 400);
  ok(await call("ada", "POST", "/workspaces", { name: "Win a prize http://bad.example" }), 400);
  const team = await call("ada", "POST", "/workspaces", { name: "Rocket Lab" });
  ok(team, 201);
  const ws = team.data.id as string;
  assert.equal(team.data.role, "owner");
  assert(team.data.permissions.includes("workspace.close"));
  const listed = await call("ada", "GET", "/workspaces");
  assert.deepEqual(listed.data.map((w: any) => w.kind), ["personal", "team"]);
  ok(await call("ben", "GET", `/workspaces/${ws}`), 403);

  // Invitations.
  ok(await call("ada", "POST", "/workspaces/wsp_ada/invites", { email: "ben@example.com" }), 409);
  ok(await call("ada", "POST", `/workspaces/${ws}/invites`, { email: "nope" }), 400);
  ok(await call("ada", "POST", `/workspaces/${ws}/invites`, { email: "ben@example.com", role: "king" }), 400);
  const token = (link: string) => new URL(link).searchParams.get("token")!;
  const invite = async (who: string, role: string, by = "ada") => {
    const made = await call(by, "POST", `/workspaces/${ws}/invites`, { email: `${who}@example.com`, role });
    ok(made, 201);
    assert(made.data.link.startsWith("https://app.test/invite?token=inv_"));
    return made.data as { id: string; link: string; emailed: boolean };
  };
  const first = await invite("ben", "member");
  assert(first.emailed && emails.at(-1)!.includes("Join Rocket Lab"));
  const second = await invite("ben", "admin");
  ok(await call(null, "POST", "/invites/lookup", { token: token(first.link) }), 404); // Replaced.
  const seen = await call(null, "POST", "/invites/lookup", { token: token(second.link) });
  assert.deepEqual([seen.data.workspace, seen.data.role, seen.data.invitedBy], ["Rocket Lab", "admin", "Ada"]);
  assert(!("id" in seen.data));
  ok(await call("cy", "POST", "/invites/accept", { token: token(second.link) }), 403); // Not Cy's.
  ok(await call("ben", "POST", `/workspaces/${ws}/invites/${second.id}/resend`), 403);
  ok(await call("ada", "POST", `/workspaces/${ws}/invites/${second.id}/resend`), 429);
  await database.query(`update commons_workspace_invite set sent_at = now() - interval '5 minutes'`);
  const resent = await call("ada", "POST", `/workspaces/${ws}/invites/${second.id}/resend`);
  ok(resent);
  ok(await call("ben", "POST", "/invites/accept", { token: token(second.link) }), 404);
  const joined = await call("ben", "POST", "/invites/accept", { token: token(resent.data.link) });
  ok(joined);
  assert.equal(joined.data.role, "admin");
  ok(await call("ben", "POST", "/invites/accept", { token: token(resent.data.link) }), 410);
  ok(await call("ada", "POST", `/workspaces/${ws}/invites`, { email: "BEN@example.com" }), 409);

  // Without the link, an invitation waits in the app for a verified address.
  await invite("cy", "member", "ben");
  const waiting = await call("cy", "GET", "/invites");
  assert.equal(waiting.data.length, 1);
  ok(await call("dee", "POST", "/invites/accept", { inviteId: waiting.data[0].id }), 403);
  ok(await call("cy", "POST", "/invites/accept", { inviteId: waiting.data[0].id }));
  const fay = await invite("fay", "viewer");
  assert.equal((await call("fay", "GET", "/invites")).data.length, 0);
  ok(await call("fay", "POST", "/invites/accept", { inviteId: fay.id }), 403);
  await database.query(`update commons_workspace_invite set expires_at = now() - interval '1 second' where id = $1`, [fay.id]);
  ok(await call("fay", "POST", "/invites/accept", { token: token(fay.link) }), 410);
  ok(await call("cy", "DELETE", `/workspaces/${ws}/invites/${fay.id}`), 403);
  ok(await call("ben", "DELETE", `/workspaces/${ws}/invites/${fay.id}`), 204);
  for (const [who, role] of [["dee", "billing"], ["eve", "viewer"]] as const)
    ok(await call(who, "POST", "/invites/accept", { token: token((await invite(who, role)).link) }));
  const people = await call("cy", "GET", `/workspaces/${ws}/members`);
  assert.equal(people.data.members.length, 5);
  assert.deepEqual(people.data.invites, []); // Members do not see invitations.

  // Team work belongs to the team.
  ok(await call("eve", "POST", "/projects", { workspaceId: ws, name: "Nope" }), 403);
  ok(await call("dee", "POST", "/projects", { workspaceId: ws, name: "Nope" }), 403);
  const project = (await call("cy", "POST", "/projects", { workspaceId: ws, name: "Launch", environment: "development" })).data;
  const at = (path: string) => `/projects/${project.id}${path}`;
  const access = async (who: string) => (await call(who, "GET", at("/access"))).data;
  assert.equal((await access("ben")).principalId, ws);
  assert((await access("cy")).permissions.includes("projects.manage")); // Made it.
  assert(!(await access("dee")).permissions.includes("logs.read"));
  assert((await access("dee")).permissions.includes("billing.manage"));
  const made = await call("cy", "POST", at("/api-keys"), { name: "Server", scopes: ["runtime:chat", "storage:write"] });
  ok(made, 201);
  assert(made.data.key.startsWith("csk_test_"));
  const principal = await introspect(made.data.key);
  assert.deepEqual([principal.actorId, principal.workspaceId, principal.projectId], [ws, ws, project.id]);
  for (const who of ["dee", "eve"]) {
    ok(await call(who, "POST", at("/api-keys"), { name: "x" }), 403);
    ok(await call(who, "POST", at("/playground-key")), 403);
    ok(await call(who, "DELETE", `/api-keys/${made.data.id}`), 403);
    ok(await call(who, "PATCH", at(""), { name: "x" }), 403);
  }
  ok(await call("dee", "GET", at("/api-keys")), 403);
  assert.equal((await call("eve", "GET", at("/api-keys"))).data[0].createdBy, "Cy");
  assert(!JSON.stringify((await call("eve", "GET", at("/api-keys"))).data).includes(made.data.key));

  // Playground keys stay out of the list and expire within the hour.
  const play = await call("cy", "POST", at("/playground-key"));
  ok(play, 201);
  assert(new Date(play.data.expiresAt).getTime() - Date.now() <= 3_600_000);
  assert.equal((await introspect(play.data.key)).keyId, play.data.id);
  assert.equal((await call("cy", "GET", at("/api-keys"))).data.length, 1);
  ok(await call("ada", "DELETE", `/api-keys/${play.data.id}`), 403);

  // Rename and rotate.
  assert.equal((await call("cy", "PATCH", `/api-keys/${made.data.id}`, { name: "API server" })).data.name, "API server");
  ok(await call("cy", "POST", `/api-keys/${made.data.id}/rotate`, { graceHours: 9999 }), 400);
  const rotated = await call("ben", "POST", `/api-keys/${made.data.id}/rotate`, { graceHours: 1 });
  ok(rotated, 201);
  assert.deepEqual(rotated.data.scopes, ["runtime:chat", "storage:write"]);
  assert((await introspect(made.data.key)).active && (await introspect(rotated.data.key)).active);
  const again = await call("ben", "POST", `/api-keys/${rotated.data.id}/rotate`, { graceHours: 0 });
  assert.equal((await introspect(rotated.data.key)).active, false);
  assert((await introspect(again.data.key)).active);

  // Request logs. The gateway sends them in batches.
  const event = (n: number, extra: object = {}) => ({
    requestId: `req_${n}`, projectId: project.id, workspaceId: ws, actorId: ws, actorType: "user",
    service: "agent-commons", method: "POST", path: "/v1/chat/completions", statusCode: 200,
    durationMs: n * 10, responseBytes: 100, keyId: again.data.id, ...extra,
  });
  await internal("usage", { events: Array.from({ length: 120 }, (_, i) => event(i + 1)) });
  await internal("usage", { events: [
    event(500, { statusCode: 429, errorType: "rate_limit_error", errorMessage: "Too many requests" }),
    event(501, { statusCode: 500, errorType: "internal_error", keyId: play.data.id }),
    event(502, { method: "GET", path: "/v1/storage/objects/2123ab45-1212-4abc-b444-000000000000" }),
    event(503, { method: "GET", path: "/v1/storage/objects/3123ab45-1212-4abc-b444-000000000000" }),
    event(500, {}), // Sent twice.
  ] });
  // The older gateway sends one event without the new fields.
  const { keyId: _k, ...older } = event(504) as any;
  await internal("usage", older);
  ok(await call("dee", "GET", at("/logs")), 403);
  const pages: string[] = [];
  let cursor = "";
  do {
    const page: any = await call("eve", "GET", at(`/logs?limit=50${cursor && `&cursor=${encodeURIComponent(cursor)}`}`));
    ok(page);
    pages.push(...page.data.requests.map((r: any) => r.requestId));
    cursor = page.data.next ?? "";
  } while (cursor);
  assert.equal(pages.length, 125);
  assert.equal(new Set(pages).size, 125);
  const logs = async (query: string) => (await call("cy", "GET", at(`/logs?${query}`))).data.requests;
  assert.equal((await logs("status=error")).length, 2);
  assert.equal((await logs("status=4xx"))[0].errorMessage, "Too many requests");
  assert.equal((await logs("source=playground"))[0].requestId, "req_501");
  assert.equal((await logs("source=api&limit=100")).length, 100);
  assert.equal((await logs(`keyId=${play.data.id}`)).length, 1);
  assert.equal((await logs("path=/v1/storage")).length, 2);
  assert.equal((await logs("q=req_7")).length, 1);
  assert.equal((await logs("q=too%20many")).length, 1);
  assert.equal((await logs("q=%25")).length, 0);
  assert.equal((await logs(`q=${encodeURIComponent("'; drop table x; --")}`)).length, 0);
  assert.equal((await logs(`from=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`)).length, 0);
  ok(await call("cy", "GET", at("/logs?from=yesterday")), 400);
  ok(await call("cy", "GET", at("/logs?cursor=junk")), 400);
  assert.equal((await call("cy", "GET", at("/logs/req_500"))).data.statusCode, 429);
  ok(await call("cy", "GET", "/projects/prj_old/logs/req_500"), 403);
  ok(await call("ada", "GET", "/projects/prj_old/logs/req_500"), 404);

  for (const range of ["1h", "24h", "7d", "30d", "90d"]) {
    const { data } = await call("dee", "GET", at(`/stats?range=${range}`));
    assert.equal(data.totals.requests, 125, range);
    assert.equal(data.series.reduce((sum: number, p: any) => sum + p.requests, 0), 125, range);
    assert.equal(data.totals.clientErrors + data.totals.serverErrors, 2);
    assert.equal(data.previous.requests, 0);
    assert(data.totals.p95 >= data.totals.p50 && data.totals.p50 > 0);
    assert(data.series.length <= 91);
  }
  const stats = (await call("dee", "GET", at("/stats"))).data;
  assert.equal(stats.endpoints.find((e: any) => e.path === "/v1/storage/objects/:id").requests, 2);
  assert.equal(stats.keys[0].name, "API server");
  assert.equal(stats.errors.length, 2);
  ok(await call("dee", "GET", at("/stats?range=5y")), 400);
  assert.equal((await call("dee", "GET", `/workspaces/${ws}/traffic`)).data[0].requests, 125);

  // Changing the team.
  ok(await call("cy", "PATCH", `/workspaces/${ws}/members/usr_eve`, { role: "admin" }), 403);
  ok(await call("ben", "PATCH", `/workspaces/${ws}/members/usr_ada`, { role: "member" }), 403);
  ok(await call("ben", "PATCH", `/workspaces/${ws}/members/usr_ben`, { role: "owner" }), 403);
  ok(await call("ada", "PATCH", `/workspaces/${ws}/members/usr_ada`, { role: "member" }), 409);
  ok(await call("ada", "DELETE", `/workspaces/${ws}/members/usr_ada`), 409);
  ok(await call("ada", "PATCH", `/workspaces/${ws}/members/usr_ben`, { role: "owner" }));
  // Two owners stepping down together must leave one.
  const down = await Promise.all(["ada", "ben"].map((who) =>
    call(who, "PATCH", `/workspaces/${ws}/members/usr_${who}`, { role: "admin" })));
  const owners = await database.query(
    `select user_id from commons_workspace_membership where workspace_id = $1 and role = 'owner'`, [ws]);
  assert.equal(owners.rows.length, 1, JSON.stringify(down.map((d) => d.status)));
  const owner = String(owners.rows[0].user_id).slice(4);

  // Someone leaving takes their keys with them, unless the team keeps them.
  const cyKey = (await call("cy", "POST", at("/api-keys"), { name: "Cy" })).data;
  const play2 = (await call("cy", "POST", at("/playground-key"))).data;
  ok(await call("cy", "DELETE", `/workspaces/${ws}/members/usr_eve`), 403);
  ok(await call(owner, "DELETE", `/workspaces/${ws}/members/usr_cy?keepKeys=true`), 204);
  assert((await introspect(cyKey.key)).active);
  assert.equal((await introspect(play2.key)).active, false);
  ok(await call("cy", "GET", at("/access")), 403);
  ok(await call("eve", "DELETE", `/workspaces/${ws}/members/usr_eve`), 204);
  ok(await call("eve", "GET", `/workspaces/${ws}`), 403);

  // Archive, restore, close.
  ok(await call(owner, "PATCH", at(""), { status: "deleted" }), 400);
  ok(await call(owner, "PATCH", at(""), { status: "archived", name: "Launched" }));
  assert.equal((await introspect(cyKey.key)).active, false);
  ok(await call(owner, "POST", at("/api-keys"), { name: "x" }), 409);
  ok(await call(owner, "PATCH", at(""), { status: "active" }));
  assert((await introspect(cyKey.key)).active);
  const activity = (await call(owner, "GET", `/workspaces/${ws}/activity`)).data.events;
  for (const action of ["workspace.created", "member.invited", "member.joined", "key.rotated", "member.removed", "project.archived"])
    assert(activity.some((entry: any) => entry.action === action), action);
  ok(await call("dee", "GET", `/workspaces/${ws}/activity`), 403);
  ok(await call("dee", "DELETE", `/workspaces/${ws}`), 403);
  ok(await call("ada", "DELETE", "/workspaces/wsp_ada"), 409);
  ok(await call(owner, "DELETE", `/workspaces/${ws}`), 204);
  assert.equal((await introspect(cyKey.key)).active, false);
  ok(await call(owner, "GET", `/workspaces/${ws}`), 403);

  // Handing a live app to someone else, with the API's side played by a stand-in.
  const { createServer } = await import("node:http");
  const { createHmac } = await import("node:crypto");
  const asked: any[] = [];
  let answer = 200;
  const api = createServer((req, res) => {
    let text = "";
    req.on("data", (part) => (text += part)).on("end", () => {
      const from = (name: string) => String(req.headers[`x-commons-${name}`] ?? "");
      const signed = createHmac("sha256", "internal-test-secret").update([
        from("timestamp"), "POST", req.url, from("request-id"), from("actor-id"), from("actor-type"),
        from("workspace-id"), from("project-id"), from("scopes"),
      ].join("\n")).digest("base64url");
      assert.equal(from("signature"), signed);
      const body = JSON.parse(text);
      asked.push({ path: req.url, ...body });
      res.writeHead(answer, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: req.url!.endsWith("preview") ? { agents: [], pays: { active: true } } : { agents: body.agentIds } }));
    });
  });
  await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
  try {
    const olive = (await call("ada", "POST", "/workspaces", { name: "Olive" })).data.id as string;
    const move = (who: string, body: unknown) => call(who, "POST", "/projects/prj_old/move", body);
    delete process.env.AGENT_COMMONS_API_URL;
    delete process.env.SIGNUP_CREDITS_API_URL;
    ok(await move("ada", { workspaceId: olive }), 503);
    process.env.AGENT_COMMONS_API_URL = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
    ok(await move("ben", { workspaceId: olive }), 403);
    ok(await move("ada", {}), 400);
    ok(await move("ada", { workspaceId: "wsp_ada" }), 409);
    ok(await move("ada", { workspaceId: "wsp_ben" }), 403);
    ok(await move("ada", { workspaceId: olive, agentIds: "all" }), 400);
    ok(await call("ben", "GET", `/projects/prj_old/move?workspaceId=${olive}`), 403);
    const preview = await call("ada", "GET", `/projects/prj_old/move?workspaceId=${olive}`);
    ok(preview);
    assert.equal(preview.data.keys, 1);
    assert.equal(preview.data.leaving, 0);
    assert.equal(preview.data.pays.active, true);
    // If the API cannot move its side, nothing changes here either.
    answer = 500;
    ok(await move("ada", { workspaceId: olive }), 503);
    assert.equal((await introspect(oldKey)).workspaceId, "wsp_ada");
    answer = 200;
    const session = (await call("ada", "POST", "/projects/prj_old/playground-key")).data;
    const moved = await move("ada", { workspaceId: olive, agentIds: ["agent_1"] });
    ok(moved);
    assert.equal(moved.data.principalId, olive);
    assert.deepEqual(moved.data.agents, ["agent_1"]);
    assert.deepEqual(asked.at(-1), {
      path: "/v1/app-owner/move", projectId: "prj_old", agentIds: ["agent_1"],
      from: { principalId: "usr_ada", workspaceId: "wsp_ada" }, to: { principalId: olive, workspaceId: olive },
    });
    // The same key answers for its new owner at once.
    const after = await introspect(oldKey);
    assert.equal(after.actorId, olive);
    assert.equal(after.workspaceId, olive);
    assert.deepEqual(after.scopes, before.scopes);
    assert.equal((await introspect(session.key)).active, false);
    ok(await move("ada", { workspaceId: olive }), 409);

    // Back to her own workspace, where she owns it herself, and to the team again.
    const back = await move("ada", { workspaceId: "wsp_ada", agentIds: [] });
    ok(back);
    assert.equal(back.data.principalId, "usr_ada");
    assert.deepEqual(asked.at(-1)!.to, { principalId: "usr_ada", workspaceId: "wsp_ada" });
    const home = await introspect(oldKey);
    assert.equal(home.actorId, "usr_ada");
    assert.equal(home.workspaceId, "wsp_ada");
    assert.deepEqual(home.scopes, before.scopes);
    ok(await move("ada", { workspaceId: olive, agentIds: [] }));
    assert.equal((await introspect(oldKey)).actorId, olive);

    // The next owner is invited as one, and only by an owner.
    const asOwner = (by: string, who: string) =>
      call(by, "POST", `/workspaces/${olive}/invites`, { email: `${who}@example.com`, role: "owner" });
    ok(await call("ada", "POST", `/workspaces/${olive}/handover`, { userId: "usr_ben" }), 404);
    const forDee = await asOwner("ada", "dee");
    ok(forDee, 201);
    const admin2 = await call("ada", "POST", `/workspaces/${olive}/invites`, { email: "ben@example.com", role: "admin" });
    ok(await call("ben", "POST", "/invites/accept", { token: token(admin2.data.link) }));
    ok(await asOwner("ben", "cy"), 403);
    ok(await call("ben", "POST", `/workspaces/${olive}/handover`, { userId: "usr_ada" }), 403);
    ok(await call("ada", "POST", `/workspaces/${olive}/handover`, { userId: "usr_ben", role: "owner" }), 400);
    ok(await call("ada", "POST", `/workspaces/${olive}/handover`, { userId: "usr_ada" }), 400);
    ok(await call("ada", "POST", "/workspaces/wsp_ada/handover", { userId: "usr_ben" }), 409);
    const handed = await call("ada", "POST", `/workspaces/${olive}/handover`, { userId: "usr_ben", role: "viewer" });
    ok(handed);
    assert.equal(handed.data.role, "viewer");
    const people = (await call("ben", "GET", `/workspaces/${olive}/members`)).data.members;
    assert.deepEqual(Object.fromEntries(people.map((p: any) => [p.userId, p.role])), { usr_ada: "viewer", usr_ben: "owner" });
    // An invitation to own it ends with the ownership of whoever sent it.
    ok(await call("dee", "POST", "/invites/accept", { token: token(forDee.data.link) }), 410);
    assert.equal((await call("ben", "GET", "/projects/prj_old/api-keys")).data
      .find((key: any) => key.id === "key_old").creatorLeft, false);
    // The app never noticed, not even when the person who built it leaves.
    ok(await call("ada", "DELETE", `/workspaces/${olive}/members/usr_ada?keepKeys=true`), 204);
    assert.equal((await introspect(oldKey)).actorId, olive);
    ok(await call("ada", "GET", "/projects/prj_old/access"), 403);
    const left = async () => (await call("ben", "GET", "/projects/prj_old/api-keys")).data
      .find((key: any) => key.id === "key_old").creatorLeft;
    assert.equal(await left(), true);
    ok(await call("ben", "POST", "/api-keys/key_old/rotate", { graceHours: 24 }), 201);
    assert((await introspect(oldKey)).active);
    const said = (await call("ben", "GET", `/workspaces/${olive}/activity`)).data.events.map((entry: any) => entry.action);
    for (const action of ["project.moved_in", "workspace.handed_over", "member.left", "key.rotated"]) assert(said.includes(action), action);
  } finally {
    api.close();
  }

  // A malformed body is the caller's mistake, not ours.
  const broken = await app.request("http://identity.test/api/platform/workspaces", {
    method: "POST", headers: { authorization: "Bearer token-ada" }, body: "{",
  });
  assert.equal(broken.status, 400);
  assert.equal((await app.request("http://identity.test/platform")).headers.get("location"), "https://app.test/developers");
  log("Workspaces, roles, invitations, keys, logs and stats passed.");
} finally {
  await database.end();
  await admin.query(`drop schema ${schema} cascade`);
  await admin.end();
}
