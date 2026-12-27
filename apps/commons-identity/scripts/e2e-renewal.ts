// How long people stay signed in, end to end against an in-memory database:
// a website renews from many places at once, and answers get lost on the way.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { betterAuth } from "better-auth";
import { DataType, newDb } from "pg-mem";

const IDENTITY = "http://identity.test";
process.env.COMMONS_IDENTITY_NO_LISTEN = "true";
process.env.BETTER_AUTH_URL = IDENTITY;
process.env.COMMONS_IDENTITY_ISSUER = `${IDENTITY}/api/auth`;
process.env.BETTER_AUTH_SECRET = "test-secret-that-is-deliberately-longer-than-thirty-two-characters";

const memory = newDb();
memory.public.registerFunction({
  name: "md5", args: [DataType.text], returns: DataType.text,
  implementation: (value: string) => createHash("md5").update(value).digest("hex"),
});
const database = new (memory.adapters.createPg().Pool)();
for (const migration of ["better-auth.sql", "001-commons-identity-domain.sql", "002-api-platform.sql", "005-profile-overrides.sql", "006-signup-credits.sql"])
  await database.query(await readFile(resolve("migrations", migration), "utf8"));

const { commonsAuthOptions, SIGNED_IN_FOR } = await import("../lib/auth-config");
const { PLATFORM_SCHEMA } = await import("../lib/platform-schema");
await database.query(PLATFORM_SCHEMA);
const { ensureOAuthClient } = await import("../lib/oauth-client-store");
const { createIdentityApp } = await import("../src/index");
const auth = betterAuth(commonsAuthOptions(database));
const app = createIdentityApp(auth as never, database as never);

const DAY = 24 * 60 * 60 * 1000;
const hash = (value: string) => createHash("sha256").update(value).digest("base64url");
const client = async (name: string) => {
  const made = await ensureOAuthClient(database, {
    name, redirectUris: ["https://www.test/callback"], grantTypes: ["authorization_code", "refresh_token"],
  });
  return { id: made.client_id, secret: made.client_secret as string | undefined };
};
const website = await client("Website"), open = await client("Public app");
await database.query(
  `update "oauthClient" set public = true, "clientSecret" = null, "tokenEndpointAuthMethod" = 'none' where "clientId" = $1`,
  [open.id],
);
open.secret = undefined;
await database.query(
  `insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ('usr_ada', 'Ada', 'ada@example.test', true, now(), now())`,
);

/** A browser that has signed in to an app. */
async function signIn(to: typeof website, days = 30) {
  const token = `refresh-${randomUUID()}`;
  await database.query(
    `insert into "oauthRefreshToken" (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes) values ($1, $2, $3, 'usr_ada', $4, now(), $5)`,
    [randomUUID(), hash(token), to.id, new Date(Date.now() + days * DAY), JSON.stringify(["openid", "offline_access", "agents:read"])],
  );
  return token;
}
async function renew(to: typeof website, token: string, secret = to.secret, extra: Record<string, string> = {}) {
  const response = await app.request(`${IDENTITY}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token", refresh_token: token, client_id: to.id, ...(secret ? { client_secret: secret } : {}), ...extra,
    }).toString(),
  });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}
const signedIn = async (access: string) =>
  (await app.request(`${IDENTITY}/api/identity/me/profile`, { headers: { Authorization: `Bearer ${access}` } })).status === 200;
const kept = async (token: string) =>
  (await database.query(`select "expiresAt", revoked from "oauthRefreshToken" where token = $1`, [hash(token)])).rows[0];
const count = async (of: typeof website) =>
  Number((await database.query(`select count(*) as n from "oauthRefreshToken" where "clientId" = $1`, [of.id])).rows[0].n);

const laptop = await signIn(website, 2), phone = await signIn(website);

const first = await renew(website, laptop);
assert.equal(first.status, 200, JSON.stringify(first.body));
assert.equal(first.body.refresh_token, laptop, "a website keeps its refresh token");
assert.equal(first.body.expires_in, 900);
assert(await signedIn(first.body.access_token), "the new access token works");
assert(new Date((await kept(laptop)).expiresAt).getTime() > Date.now() + 29 * DAY, "each renewal starts a new full lifetime");

// Two tabs and a dozen requests, all fifteen minutes later.
const many = await Promise.all(Array.from({ length: 12 }, () => renew(website, laptop)));
assert.deepEqual(many.map((one) => one.status), Array(12).fill(200));
assert((await Promise.all(many.map((one) => signedIn(one.body.access_token)))).every(Boolean), "every parallel answer works");
assert(await signedIn(first.body.access_token), "earlier access tokens keep working until they expire");
// The laptop closed before the answer arrived, so it asks again with what it has.
assert.equal((await renew(website, laptop)).status, 200);
assert.equal(await count(website), 2, "renewing leaves nothing behind");

const signed = await renew(website, laptop, website.secret, { resource: "commons-platform" });
assert.equal(signed.body.access_token.split(".").length, 3, "asking for the platform still gives a signed token");
assert.equal(signed.body.refresh_token, laptop);

// The refresh token alone is worth nothing without the app's secret.
for (const secret of ["wrong", undefined]) {
  const refused = await renew(website, laptop, secret === undefined ? "" : secret);
  assert(refused.status >= 400 && refused.status < 500, `a renewal without the secret answered ${refused.status}`);
}
assert((await renew(open, laptop)).status >= 400, "another app cannot use it");
assert.equal((await renew(website, laptop)).status, 200, "and a refused try changes nothing");
assert.equal(await count(website), 2);

// Signing out ends that browser only, however often its old token comes back.
const out = await app.request(`${IDENTITY}/api/auth/oauth2/revoke`, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ token: laptop, token_type_hint: "refresh_token", client_id: website.id, client_secret: website.secret! }).toString(),
});
assert(out.ok, `revoking answered ${out.status}`);
for (let i = 0; i < 3; i += 1) {
  const refused = await renew(website, laptop);
  assert.deepEqual([refused.status, refused.body.error], [400, "invalid_grant"]);
}
assert(!(await signedIn(first.body.access_token)), "its access tokens end with it");
assert.equal((await renew(website, phone)).status, 200, "the phone stays signed in");

const old = await signIn(website, -1);
assert.equal((await renew(website, old)).body.error, "invalid_grant");

// An app that cannot keep a secret still gets a new token each time.
const spa = await signIn(open);
const next = await renew(open, spa);
assert.equal(next.status, 200, JSON.stringify(next.body));
assert.notEqual(next.body.refresh_token, spa);
assert.equal((await renew(open, spa)).status, 400);

// The CLI and the desktop app use the Commons session itself. A week-old one
// from before sign-ins lasted longer gets the full time on its next use.
await database.query(
  `insert into "session" (id, token, "userId", "expiresAt", "createdAt", "updatedAt") values ('ses_cli', 'cli-session-token', 'usr_ada', $1, $2, $2)`,
  [new Date(Date.now() + 2 * DAY), new Date(Date.now() - 5 * DAY)],
);
const cli = await app.request(`${IDENTITY}/api/auth/token`, { headers: { Authorization: "Bearer cli-session-token" } });
assert.equal(cli.status, 200);
const session = (await database.query(`select "expiresAt" from "session" where id = 'ses_cli'`)).rows[0];
assert(new Date(session.expiresAt).getTime() > Date.now() + 29 * DAY, "using the CLI extends its sign-in");

const { sessionConfig } = await auth.$context;
assert.deepEqual([sessionConfig.expiresIn, sessionConfig.updateAge], [SIGNED_IN_FOR, 24 * 60 * 60]);
assert.equal(SIGNED_IN_FOR, 30 * 24 * 60 * 60);

console.log(JSON.stringify({ renewal: true, parallel: true, lostAnswer: true, secretRequired: true, signOut: true, publicApps: true, cli: true }));
process.exit(0);
