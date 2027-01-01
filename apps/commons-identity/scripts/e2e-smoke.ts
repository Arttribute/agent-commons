import { readFile } from "fs/promises";
import { resolve } from "path";
import { createHash } from "crypto";
import { betterAuth } from "better-auth";
import { DataType, newDb } from "pg-mem";

process.env.COMMONS_IDENTITY_NO_LISTEN = "true";
process.env.BETTER_AUTH_URL = "http://identity.test";
process.env.COMMONS_IDENTITY_ISSUER = "http://identity.test/api/auth";
process.env.BETTER_AUTH_SECRET =
  "test-secret-that-is-deliberately-longer-than-thirty-two-characters";

const memory = newDb();
memory.public.registerFunction({
  name: "md5",
  args: [DataType.text],
  returns: DataType.text,
  implementation: (value: string) =>
    createHash("md5").update(value).digest("hex"),
});
const adapter = memory.adapters.createPg();
const database = new adapter.Pool();
await database.query(
  await readFile(resolve("migrations/better-auth.sql"), "utf8"),
);
await database.query(
  await readFile(resolve("migrations/001-commons-identity-domain.sql"), "utf8"),
);
await database.query(
  await readFile(resolve("migrations/002-api-platform.sql"), "utf8"),
);
await database.query(
  await readFile(resolve("migrations/005-profile-overrides.sql"), "utf8"),
);

const { commonsAuthOptions } = await import("../lib/auth-config");
await database.query(await readFile(resolve("migrations/006-signup-credits.sql"), "utf8"));
const { PLATFORM_SCHEMA } = await import("../lib/platform-schema");
await database.query(PLATFORM_SCHEMA);
const { ensureOAuthClient } = await import("../lib/oauth-client-store");
const { PLATFORM_SCOPES } = await import("../lib/platform-api");
const auth = betterAuth(commonsAuthOptions(database));
const { createIdentityApp } = await import("../src/index");
const app = createIdentityApp(auth as never, database as never);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const health = await app.request("http://identity.test/health");
assert(health.ok, "health endpoint failed");

const privateProfile = await app.request("http://identity.test/api/identity/me");
assert(privateProfile.status === 401, "profile must require a session");
assert(privateProfile.headers.get("cache-control")?.includes("no-store"), "cacheable profile");
const discovery = await app.request(
  "http://identity.test/api/auth/.well-known/openid-configuration",
);
assert(discovery.ok, `OIDC discovery failed: ${discovery.status}`);
const authorizationServerMetadata = await app.request(
  "http://identity.test/.well-known/oauth-authorization-server/api/auth",
);
assert(
  authorizationServerMetadata.ok,
  `OAuth authorization-server metadata failed: ${authorizationServerMetadata.status}`,
);

const webClient = await ensureOAuthClient(database, {
  name: "E2E Web",
  redirectUris: ["http://localhost:3999/api/auth/callback/commons"],
  grantTypes: ["authorization_code", "refresh_token"],
  requirePkce: true,
  skipConsent: true,
});
const authorize = await app.request(
  `http://identity.test/api/auth/oauth2/authorize?${new URLSearchParams({
    client_id: webClient.client_id,
    redirect_uri: "http://localhost:3999/api/auth/callback/commons",
    response_type: "code",
    scope: "openid email profile",
    state: "e2e-state",
    code_challenge: "0123456789012345678901234567890123456789012",
    code_challenge_method: "S256",
    resource: "commons-platform",
  })}`,
  { redirect: "manual" },
);
assert(
  authorize.status === 302 &&
    authorize.headers.get("location")?.includes("/sign-in"),
  `authorization did not redirect to sign-in: ${authorize.status}`,
);

const signup = await app.request(
  "http://identity.test/api/auth/sign-up/email",
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Identity Test",
      email: "identity-test@example.com",
      password: "correct-horse-battery-staple",
    }),
  },
);
assert(
  signup.ok,
  `email signup failed: ${signup.status} ${await signup.text()}`,
);

const user = await database.query(
  `select id, email, "defaultWorkspaceId" from "user" where email = $1`,
  ["identity-test@example.com"],
);
assert(
  user.rows[0]?.id?.startsWith("usr_"),
  "canonical user ID was not created",
);
assert(
  user.rows[0]?.defaultWorkspaceId?.startsWith("wsp_"),
  "personal workspace was not created",
);
await database.query(`update "user" set "emailVerified" = true where id = $1`, [
  user.rows[0].id,
]);
const signin = await app.request(
  "http://identity.test/api/auth/sign-in/email",
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "identity-test@example.com",
      password: "correct-horse-battery-staple",
    }),
  },
);
assert(
  signin.ok,
  `email sign-in failed: ${signin.status} ${await signin.text()}`,
);
const signinCookie = signin.headers.get("set-cookie")?.split(";")[0];
assert(signinCookie, "email sign-in did not create a browser session");

const platformAccessToken = "e2e-platform-access-token";
await database.query(
  `insert into "oauthAccessToken"
    (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
   values ($1, $2, $3, $4, $5, $6, $7)`,
  [
    crypto.randomUUID(),
    createHash("sha256").update(platformAccessToken).digest("base64url"),
    webClient.client_id,
    user.rows[0].id,
    new Date(Date.now() + 60_000),
    new Date(),
    JSON.stringify(["openid", "profile"]),
  ],
);
const profileBefore = await app.request(
  "http://identity.test/api/identity/me/profile",
  {
    headers: { Authorization: `Bearer ${platformAccessToken}` },
  },
);
assert(profileBefore.ok, `profile read failed: ${profileBefore.status}`);
const profileUpdated = await app.request(
  "http://identity.test/api/identity/me/profile",
  {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${platformAccessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: "Updated Commons Name" }),
  },
);
const updatedProfile = (await profileUpdated.json()) as {
  data?: { name?: string };
};
assert(
  profileUpdated.ok,
  `profile update failed: ${profileUpdated.status} ${JSON.stringify(updatedProfile)}`,
);
assert(
  updatedProfile.data?.name === "Updated Commons Name",
  "profile name did not persist",
);
const projectsResponse = await app.request(
  "http://identity.test/api/platform/projects",
  { headers: { Authorization: `Bearer ${platformAccessToken}` } },
);
assert(
  projectsResponse.ok,
  `bearer project listing failed: ${projectsResponse.status}`,
);
const projects = (await projectsResponse.json()) as {
  data?: Array<{ id: string }>;
};
assert(projects.data?.[0]?.id, "default developer project was not listed");

const projectKeyResponse = await app.request(
  `http://identity.test/api/platform/projects/${projects.data![0].id}/api-keys`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${platformAccessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: "E2E key",
      scopes: ["agents:create", "agents:read"],
    }),
  },
);
assert(
  projectKeyResponse.status === 201,
  `project key creation failed: ${projectKeyResponse.status}`,
);
const projectKey = (await projectKeyResponse.json()) as {
  data?: { id?: string; key?: string };
};
assert(
  projectKey.data?.key?.startsWith("csk_"),
  "project key secret was not returned",
);

const { introspectProjectApiKey, revokeProjectApiKey } = await import("../lib/platform-api.js");
const verified = await introspectProjectApiKey(database, projectKey.data!.key!);
assert(verified?.projectId === projects.data![0].id, "active project key was rejected");
await revokeProjectApiKey(database, projectKey.data!.id!, verified!.actorId);
assert(!await introspectProjectApiKey(database, projectKey.data!.key!), "revoked project key remained active");

const usagePath = `http://identity.test/api/platform/projects/${projects.data![0].id}/usage`;
const exportPath = usagePath.replace(/usage$/, "export");
assert((await app.request(exportPath)).status===401, "anonymous project export");
const exportHeaders = {Authorization: `Bearer ${platformAccessToken}`};
assert((await app.request(exportPath.replace(projects.data![0].id, "prj_not_mine"),{headers:exportHeaders})).status===403, "foreign export");
assert((await app.request(exportPath+"?cursor=invalid",{headers:exportHeaders})).status===400, "invalid cursor");
const exportedProject = await app.request(exportPath,{headers:exportHeaders});
const exportedText = await exportedProject.text();
assert(exportedProject.ok && exportedText.includes("E2E key") && !exportedText.includes(projectKey.data!.key!.slice(0,16)) && !exportedText.includes("key_hash"), "unsafe project export");
const anonymousUsage = await app.request(usagePath);
assert(anonymousUsage.status === 401, "anonymous project usage was accessible");
const foreignUsage = await app.request(
  "http://identity.test/api/platform/projects/prj_not_mine/usage",
  { headers: { Authorization: `Bearer ${platformAccessToken}` } },
);
assert(foreignUsage.status === 403, "foreign project usage was accessible");
const ownUsage = await app.request(usagePath, {
  headers: { Authorization: `Bearer ${platformAccessToken}` },
});
assert(ownUsage.ok, `project usage failed: ${ownUsage.status}`);
const usageBody = (await ownUsage.json()) as {
  data?: { summary?: { requests?: number }; recent?: unknown[] };
};
assert(
  usageBody.data?.summary?.requests === 0,
  "new project usage was not empty",
);
assert(usageBody.data?.recent?.length === 0, "new project had request events");
process.env.COMMONS_GATEWAY_INTERNAL_SECRET = "e2e-internal-secret";
const reportUsage = (body: unknown, secret = "e2e-internal-secret") =>
  app.request("http://identity.test/api/platform/internal/usage", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-commons-internal-secret": secret },
    body: JSON.stringify(body),
  });
const usageEvent = (requestId: string, projectId: string) => ({
  requestId, projectId, service: "agent-commons", method: "GET", path: "/v1/agents", statusCode: 200, durationMs: 34,
});
assert((await reportUsage({ events: [usageEvent("req_x", "p")] }, "wrong")).status === 401, "usage accepted without the gateway secret");
assert((await reportUsage({ events: [] })).status === 400, "empty usage batch accepted");
const batch = { events: [usageEvent("req_usage_e2e", projects.data![0].id), usageEvent("req_other", "prj_other")] };
assert((await reportUsage(batch)).status === 202, "usage batch failed");
// A repeated batch and the older single form are both safe.
assert((await reportUsage(batch)).status === 202, "repeated usage batch failed");
assert((await reportUsage(usageEvent("req_other_2", "prj_other"))).status === 202, "single usage event failed");
const populatedUsage = await app.request(usagePath, {
  headers: { Authorization: `Bearer ${platformAccessToken}` },
});
assert(
  populatedUsage.ok,
  `populated project usage failed: ${populatedUsage.status}`,
);
const populatedBody = (await populatedUsage.json()) as {
  data?: {
    summary?: { requests?: number };
    daily?: unknown[];
    recent?: unknown[];
  };
};
assert(
  populatedBody.data?.summary?.requests === 1,
  "project usage count is wrong",
);
assert(
  populatedBody.data?.daily?.length === 1,
  "project usage daily series is wrong",
);
assert(
  populatedBody.data?.recent?.length === 1,
  "project recent requests are wrong",
);

const desktopDevice = await app.request(
  "http://identity.test/api/auth/device/code",
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: "commons-desktop",
      scope: "openid profile email",
    }),
  },
);
assert(
  desktopDevice.ok,
  `desktop device authorization failed: ${desktopDevice.status}`,
);

const device = await app.request("http://identity.test/api/auth/device/code", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    client_id: "commons-cli",
    scope: "openid profile email",
  }),
});
assert(device.ok, `device authorization failed: ${device.status}`);
const deviceBody = await device.json();
assert(deviceBody.user_code && deviceBody.device_code, "device codes missing");
const deviceClaim = await app.request(
  `http://identity.test/api/auth/device?user_code=${encodeURIComponent(deviceBody.user_code)}`,
  { headers: { Cookie: signinCookie } },
);
assert(
  deviceClaim.ok,
  `device claim failed: ${deviceClaim.status} ${await deviceClaim.text()}`,
);
const deviceApproval = await app.request(
  "http://identity.test/api/auth/device/approve",
  {
    method: "POST",
    headers: {
      Cookie: signinCookie,
      "Content-Type": "application/json",
      Origin: "http://identity.test",
    },
    body: JSON.stringify({ userCode: deviceBody.user_code }),
  },
);
assert(
  deviceApproval.ok,
  `device approval failed: ${deviceApproval.status} ${await deviceApproval.text()}`,
);
const deviceTokenResponse = await app.request(
  "http://identity.test/api/auth/device/token",
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: deviceBody.device_code,
      client_id: "commons-cli",
    }),
  },
);
assert(
  deviceTokenResponse.ok,
  `device token exchange failed: ${deviceTokenResponse.status} ${await deviceTokenResponse.clone().text()}`,
);
const deviceToken = (await deviceTokenResponse.json()) as {
  access_token?: string;
};
assert(
  deviceToken.access_token,
  "device token response did not include a token",
);
const platformTokenResponse = await app.request(
  "http://identity.test/api/auth/token",
  { headers: { Authorization: `Bearer ${deviceToken.access_token}` } },
);
assert(
  platformTokenResponse.ok,
  `platform token exchange failed: ${platformTokenResponse.status} ${await platformTokenResponse.clone().text()}`,
);
const platformToken = (await platformTokenResponse.json()) as {
  token?: string;
};
assert(platformToken.token, "platform token response did not include a JWT");
const platformClaims = JSON.parse(
  Buffer.from(platformToken.token.split(".")[1]!, "base64url").toString("utf8"),
) as Record<string, unknown>;
assert(platformClaims.sub === user.rows[0].id, "CLI JWT has the wrong subject");
assert(
  Array.isArray(platformClaims.scopes) &&
    PLATFORM_SCOPES.every((scope) =>
      (platformClaims.scopes as unknown[]).includes(scope),
    ),
  "CLI JWT is missing Commons account platform scopes",
);

const jwks = await app.request(
  "http://identity.test/api/auth/.well-known/jwks.json",
);
assert(jwks.ok, `JWKS endpoint failed: ${jwks.status}`);

const serviceClient = await ensureOAuthClient(database, {
  name: "E2E Service",
  redirectUris: ["https://invalid.local/service"],
  grantTypes: ["client_credentials"],
  metadata: { serviceAccountId: "svc_e2e" },
});
const serviceTokenResponse = await app.request(
  "http://identity.test/api/auth/oauth2/token",
  {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(
        `${serviceClient.client_id}:${serviceClient.client_secret}`,
      ).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "activity:read",
      resource: "commons-platform",
    }).toString(),
  },
);
if (!serviceTokenResponse.ok) {
  throw new Error(
    `client credentials failed: ${serviceTokenResponse.status} ${await serviceTokenResponse.text()}`,
  );
}
const serviceToken = (await serviceTokenResponse.json()) as {
  access_token?: string;
};
const serviceClaims = JSON.parse(
  Buffer.from(serviceToken.access_token!.split(".")[1]!, "base64url").toString(
    "utf8",
  ),
) as Record<string, unknown>;
assert(
  serviceClaims.azp === serviceClient.client_id,
  `service token subject is incorrect: ${JSON.stringify(serviceClaims)}`,
);
assert(serviceClaims.actor_type === "service", "service actor type is missing");

assert(
  !["credits:write", "ops:read"].some((scope) =>
    (platformClaims.scopes as string[]).includes(scope),
  ),
  "Ordinary account JWTs must not grant credit administration",
);
const grantClient = await ensureOAuthClient(database, {
  name: "E2E Operations Grant",
  redirectUris: ["https://invalid.local/service"],
  grantTypes: ["client_credentials"],
  scopes: ["credits:write", "ops:read"],
  metadata: { serviceAccountId: "svc_ops_test", workspaceId: "ops:staging" },
});
async function creditToken(client: typeof grantClient) {
  return app.request("http://identity.test/api/auth/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${client.client_id}:${client.client_secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "credits:write ops:read",
      resource: "commons-platform",
    }).toString(),
  });
}
const grantResponse = await creditToken(grantClient);
assert(
  grantResponse.ok,
  `Explicitly scoped grant client failed: ${grantResponse.status}`,
);
const grantToken = await grantResponse.json();
const grantClaims = JSON.parse(
  Buffer.from(grantToken.access_token.split(".")[1], "base64url").toString(
    "utf8",
  ),
);
assert(grantClaims.scopes.includes("credits:write"), "Grant scope is missing");
assert(
  grantClaims.scopes.includes("ops:read"),
  "Operations read scope is missing",
);
assert(
  grantClaims.workspace_id === "ops:staging",
  "Operations environment binding is missing",
);
assert(
  (await creditToken(serviceClient)).status === 400,
  "Unregistered service must not acquire grant scope",
);

const lookup = (query: string, token = serviceToken.access_token!) =>
  app.request(`http://identity.test/api/identity/users/resolve?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
const byEmail = await lookup(`email=${encodeURIComponent(user.rows[0].email)}`);
assert(
  byEmail.ok,
  `JWT email lookup failed: ${byEmail.status} ${await byEmail.clone().text()}`,
);
assert(
  (await byEmail.json()).data.userId === user.rows[0].id,
  "Email lookup returned wrong user",
);
const byId = await lookup(`userId=${user.rows[0].id}`);
assert(byId.ok, `User ID lookup failed: ${byId.status}`);
assert(
  (await byId.json()).data.userId === user.rows[0].id,
  "ID lookup returned wrong user",
);
assert(
  (await lookup("userId=usr_missing")).status === 404,
  "Missing recipient must return 404",
);
assert(
  (await lookup(`userId=${user.rows[0].id}&email=someone@example.com`))
    .status === 400,
  "Ambiguous lookup must be rejected",
);
assert(
  (await lookup(`userId=${user.rows[0].id}`, platformToken.token)).status ===
    401,
  "User JWT must not access directory",
);
assert(
  (await lookup(`userId=${user.rows[0].id}`, platformAccessToken)).status ===
    401,
  "User opaque token must not access directory",
);
const parts = serviceToken.access_token!.split(".");
parts[1] = Buffer.from(
  JSON.stringify({ ...serviceClaims, actor_type: "service", azp: "forged" }),
).toString("base64url");
assert(
  (await lookup(`userId=${user.rows[0].id}`, parts.join("."))).status === 401,
  "Tampered JWT must be rejected",
);
await database.query(
  `update "oauthClient" set disabled = true where "clientId" = $1`,
  [serviceClient.client_id],
);
assert(
  (await lookup(`userId=${user.rows[0].id}`)).status === 401,
  "Disabled service must be rejected",
);

console.log(
  JSON.stringify(
    {
      health: true,
      discovery: true,
      authorizationServerMetadata: true,
      authorizationCodePkce: true,
      canonicalUser: user.rows[0].id,
      workspace: user.rows[0].defaultWorkspaceId,
      developerProjects: true,
      projectApiKeys: true,
      deviceCliSignIn: true,
      jwks: true,
      clientCredentials: true,
    },
    null,
    2,
  ),
);
await database.end();
