process.env.COMMONS_GATEWAY_NO_LISTEN = "true";
process.env.RATE_LIMIT_PER_MINUTE = "10";
// Leaving the upstream unset makes the public-route assertions below
// self-evident: a route that reaches `publicProxy` answers 503
// ("not configured"), which is only possible if it skipped the credential
// check. Anything still gated answers 401 before proxying.
delete process.env.AGENT_COMMONS_INTERNAL_URL;
delete process.env.COMMON_OS_INTERNAL_URL;
export {};

const { createGatewayApp, publicAssetRequestHeaders, requiredScope } = await import(
  "../src/index.js"
);
const app = createGatewayApp();

const failures: string[] = [];

for (const path of ["/v1/socials/agent", "/v1/socials/agent/x/posts", "/v1/mcp/tools/tool",
  "/v1/connected-apps/reviews/review", "/v1/oauth/connections/grant"]) {
  for (const method of ["GET", "HEAD", "POST", "PATCH", "DELETE"]) {
    const expected = ["GET", "HEAD"].includes(method) ? "agents:read" : "agents:write";
    if (requiredScope(method, path) !== expected) failures.push(`${method} ${path} should require ${expected}`);
  }
}

const sanitizedPublicHeaders = publicAssetRequestHeaders({
  authorization: "Bearer should-not-leave-the-gateway",
  cookie: "session=should-not-leave-the-gateway",
  "proxy-authorization": "Basic should-not-leave-the-gateway",
  "x-owner-id": "owner-1",
  "x-initiator": "user-1",
  "x-commons-actor-id": "actor-1",
  "x-commons-signature": "forged",
  accept: "text/html",
});
for (const sensitiveHeader of [
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-owner-id",
  "x-initiator",
  "x-commons-actor-id",
  "x-commons-signature",
]) {
  if (sanitizedPublicHeaders.has(sensitiveHeader)) {
    failures.push(`public asset proxy leaked ${sensitiveHeader}`);
  }
}
if (sanitizedPublicHeaders.get("accept") !== "text/html") {
  failures.push("public asset proxy removed a harmless content header");
}

async function expectStatus(
  label: string,
  request: Promise<Response> | Response,
  expected: number,
) {
  const response = await request;
  if (response.status !== expected) {
    failures.push(`${label}: expected ${expected}, got ${response.status}`);
  }
}

await expectStatus("GET /health", app.request("/health"), 200);

/**
 * Routes that must answer without a Commons credential.
 *
 * The gateway authenticates every other `/v1/*` request before the upstream
 * Nest app is reached, so marking a handler `@Public()` downstream has no
 * effect on its own — the route has to be listed here too. Production served
 * a 401 plan catalog to signed-out visitors for exactly this reason, which
 * left /plans spinning forever. Keep this list and the gateway in step.
 */
const publicRoutes: Array<[string, RequestInit?]> = [
  ["/v1/desktop-search/search?q=python"],
  ["/v1/billing/catalog"],
  ["/v1/project-pages/ai-kids-hacker-camp"],
  ["/v1/project-pages/ai-kids-hacker-camp/chat", { method: "POST" }],
  ["/v1/project-page-sdk.js"],
  ["/v1/oauth/providers"],
  ["/v1/oauth/providers/google"],
  ["/v1/oauth/callback/google"],
  ["/v1/billing/webhook", { method: "POST" }],
  ["/v1/meeting-events/camera"],
  ["/v1/meeting-events/recall", { method: "POST" }],
  ["/v1/files/upload-direct?ticket=invalid", { method: "POST" }],
  ["/v1/previews/example-project/"],
  ["/v1/previews/example-project/assets/index.js"],
  ["/v1/shared/artifacts/example-opaque-token"],
  [
    "/v1/ui-plugin-host?entry=https%3A%2F%2Fapi.agentcommons.io%2Fv1%2Fpreviews%2Fexample-project%2Fdeployments%2F00000000-0000-4000-8000-000000000000%2F&commonsHostOrigin=https%3A%2F%2Fagentcommons.io",
  ],
];

for (const [path, init] of publicRoutes) {
  await expectStatus(
    `public ${init?.method ?? "GET"} ${path}`,
    app.request(path, init),
    503,
  );
}

await expectStatus("Camera only permits reads", app.request("/v1/meeting-events/camera", { method: "POST" }), 401);
await expectStatus("Recall only permits POST", app.request("/v1/meeting-events/recall"), 401);
await expectStatus(
  "page metadata is read-only",
  app.request("/v1/project-pages/camp", { method: "POST" }),
  401,
);

await expectStatus(
  "guest guide preflight",
  app.request("/v1/project-pages/camp/chat", {
    method: "OPTIONS",
    headers: {
      origin: "https://commonlab.agentcommons.io",
      "access-control-request-method": "POST",
    },
  }),
  204,
);
const guestCors = await app.request("/v1/project-pages/camp/chat", {
  method: "POST",
  headers: { origin: "https://commonlab.agentcommons.io" },
});
if (guestCors.headers.get("access-control-allow-origin") !== "*")
  failures.push("Guest guide must allow public page origins");

const desktopCors = await app.request(
  "/v1/files/upload-direct?ticket=invalid",
  {
    method: "OPTIONS",
    headers: {
      origin: "http://localhost:3100",
      "access-control-request-method": "POST",
    },
  },
);
if (desktopCors.headers.get("access-control-allow-origin") !== "*")
  failures.push(
    "Desktop Cloud upload preflight must allow the loopback app origin",
  );

/** Routes that carry user data and must stay behind the credential check. */
const protectedRoutes = [
  "/v1/runtime/decisions",
  "/v1/runtime/speech",
  "/v1/distribution/offers",
  "/v1/identity",
  "/v1/agents",
  "/v1/project-pages",
  "/v1/projects/00000000-0000-4000-8000-000000000000/pages",
  "/v1/flags",
  "/v1/billing/subscription",
  "/v1/billing/entitlements",
];

for (const path of protectedRoutes) {
  await expectStatus(`protected GET ${path}`, app.request(path), 401);
}

await expectStatus(
  "identity rejects unverified legacy credentials",
  app.request("/v1/identity", {
    headers: { authorization: "Bearer sk-ac-not-a-real-key" },
  }),
  401,
);
const securityLines: string[] = [];
const savedInfo = console.info;
try {
  console.info = (line) => securityLines.push(String(line));
  const denied = await app.request("/v1/agents/private-agent?code=private-code", {
    headers: { "x-request-id": "private-id" },
  });
  if (denied.status !== 401 || !denied.headers.get("cache-control")?.includes("no-store"))
    failures.push("a denied response must not be cacheable");
} finally {
  console.info = savedInfo;
}
if (securityLines.length !== 1 || securityLines[0].includes("private-") ||
    JSON.parse(securityLines[0]).securityEvent !== "access_denied")
  failures.push("the gateway should record only a safe access decision");
const nativeFetch = globalThis.fetch;
process.env.COMMONS_IDENTITY_PLATFORM_URL = "https://identity.invalid";
process.env.COMMONS_GATEWAY_INTERNAL_SECRET = "smoke-test-only";
globalThis.fetch = (async () =>
  Response.json({
    active: true,
    actorId: "usr_verified",
    actorType: "user",
    scopes: ["agents:read"],
    credentialType: "oauth",
  })) as typeof fetch;
const identityResponse = await app.request("/v1/identity", {
  headers: { authorization: "Bearer opaque-smoke-token" },
});
const identity = await identityResponse.json();
if (
  identityResponse.status !== 200 ||
  identity.actorId !== "usr_verified" ||
  identity.scopes[0] !== "agents:read" ||
  "legacyToken" in identity
)
  failures.push(
    "identity must return only the authenticated principal and grants",
  );
globalThis.fetch = nativeFetch;
delete process.env.COMMONS_IDENTITY_PLATFORM_URL;
delete process.env.COMMONS_GATEWAY_INTERNAL_SECRET;

for (const origin of [
  "https://arcade.agentcommons.io",
  "https://other-client.example",
]) {
  const preflight = await app.request("/v1/files/upload-direct", {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  if (
    preflight.status !== 204 ||
    preflight.headers.get("access-control-allow-origin") !== "*" ||
    preflight.headers.has("access-control-allow-credentials")
  )
    failures.push(
      "Ticket upload preflight must allow credential-free Commons clients",
    );
}
process.env.AGENT_COMMONS_INTERNAL_URL = "https://upstream.invalid";
globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
  const forwarded = new Headers(init.headers);
  for (const name of [
    "authorization",
    "cookie",
    "x-owner-id",
    "x-initiator",
    "x-commons-signature",
  ])
    if (forwarded.has(name)) failures.push(`Ticket upload leaked ${name}`);
  if (forwarded.get("content-type") !== "multipart/form-data; boundary=test")
    failures.push("Ticket upload lost its multipart content type");
  return Response.json(
    { message: "Invalid upload ticket" },
    {
      status: 403,
      headers: {
        "access-control-allow-origin": "https://www.agentcommons.io",
        "access-control-allow-credentials": "true",
      },
    },
  );
}) as typeof fetch;
const invalidTicket = await app.request(
  "/v1/files/upload-direct?ticket=invalid",
  {
    method: "POST",
    headers: {
      origin: "https://arcade.agentcommons.io",
      "content-type": "multipart/form-data; boundary=test",
      cookie: "private=secret",
      "x-owner-id": "spoofed",
      "x-initiator": "spoofed",
      "x-commons-signature": "spoofed",
      authorization: "Bearer ignored",
    },
    body: "test body",
  },
);
if (
  invalidTicket.status !== 403 ||
  invalidTicket.headers.get("access-control-allow-origin") !== "*" ||
  invalidTicket.headers.has("access-control-allow-credentials") ||
  invalidTicket.headers.get("cache-control") !== "no-store"
)
  failures.push(
    "Ticket upload must preserve rejection and replace upstream credentialed CORS",
  );
await expectStatus(
  "Upload ticket creation remains authenticated",
  app.request("/v1/files/upload-ticket", { method: "POST" }),
  401,
);
await expectStatus(
  "Direct upload is POST-only",
  app.request("/v1/files/upload-direct"),
  405,
);
for (const path of [
  "/.well-known/agent.json?agentId=one",
  "/v1/a2a/one/.well-known",
]) {
  let sent: { url: string; headers: Headers } | undefined;
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    sent = { url: String(url), headers: new Headers(init.headers) };
    return Response.json({ name: "Card" });
  }) as typeof fetch;
  await expectStatus(
    `${path} is public`,
    app.request(path, { headers: { "x-owner-id": "spoofed" } }),
    200,
  );
  if (sent?.url !== `https://upstream.invalid${path}`)
    failures.push(`${path}: forwarded to ${sent?.url}`);
  if (sent?.headers.get("x-forwarded-host") !== "api.agentcommons.io")
    failures.push(`${path}: the card must carry the public address`);
  if (sent?.headers.has("x-owner-id"))
    failures.push(`${path}: a public request must not claim an identity`);
}
globalThis.fetch = nativeFetch;
delete process.env.AGENT_COMMONS_INTERNAL_URL;

const previewResponse = await app.request("/v1/previews/example-project/");
if (previewResponse.headers.has("x-frame-options")) {
  failures.push("public preview: gateway must not add x-frame-options");
}
if (previewResponse.headers.get("access-control-allow-origin") !== "*") {
  failures.push("public preview: sandboxed modules require wildcard CORS");
}
if (previewResponse.headers.has("access-control-allow-credentials")) {
  failures.push("public preview: public assets must not allow credentials");
}

const pluginHostResponse = await app.request(
  "/v1/ui-plugin-host?entry=https%3A%2F%2Fapi.agentcommons.io%2Fv1%2Fpreviews%2Fexample-project%2Fdeployments%2F00000000-0000-4000-8000-000000000000%2F&commonsHostOrigin=https%3A%2F%2Fagentcommons.io",
);
if (pluginHostResponse.headers.has("x-frame-options")) {
  failures.push("UI plugin host: gateway must not add x-frame-options");
}
if (pluginHostResponse.headers.get("access-control-allow-origin") !== "*") {
  failures.push("UI plugin host: opaque sandbox relay requires wildcard CORS");
}
if (pluginHostResponse.headers.has("access-control-allow-credentials")) {
  failures.push("UI plugin host: must not allow credentials");
}

if (failures.length > 0) {
  console.error("Gateway smoke test failed:");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `Gateway smoke test passed (${publicRoutes.length} public, ${protectedRoutes.length} protected routes verified).`,
);

await import("./partner-smoke.js");
