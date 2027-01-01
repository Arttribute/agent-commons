import { createHash, randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { authenticate, callerKey, signedPrincipalHeaders } from "./auth.js";
import { describeError, flushUsage, recordUsage } from "./usage.js";

type Variables = {
  principal: Awaited<ReturnType<typeof authenticate>>;
  requestId: string;
};

export function createGatewayApp() {
  const app = new Hono<{ Variables: Variables }>();
  const counters = new Map<string, { minute: number; count: number }>();

  let counterMinute = 0;
  const securityHeaders = secureHeaders();
  app.use("*", async (c, next) => {
    // The upload ticket is the sole authority for this one endpoint. Browsers
    // send no cookies or bearer tokens, so Arcade and other Commons clients
    // can upload large originals directly rather than through a web function.
    if (c.req.path === "/v1/files/upload-direct") {
      if (c.req.method !== "POST" && c.req.method !== "OPTIONS")
        return c.json({ error: "Method not allowed" }, 405);
      const headers = () => {
        c.header("access-control-allow-origin", "*");
        c.header("access-control-allow-methods", "POST, OPTIONS");
        c.header("access-control-allow-headers", "content-type");
        c.header("access-control-allow-credentials", undefined);
        c.header("cross-origin-resource-policy", "cross-origin");
        c.header("cache-control", "no-store");
      };
      if (c.req.method === "OPTIONS") {
        headers();
        return c.body(null, 204);
      }
      await securityHeaders(c, next);
      // Replace upstream CORS even on invalid/expired ticket responses.
      headers();
      return;
    }
    if (/^\/v1\/project-pages\/[^/]+\/chat$/.test(c.req.path)) {
      c.header("access-control-allow-origin", "*");
      c.header("access-control-allow-methods", "POST, OPTIONS");
      c.header("access-control-allow-headers", "content-type");
      if (c.req.method === "OPTIONS") return c.body(null, 204);
      return next();
    }
    // Published code-project previews provide their own deliberately strict
    // sandbox policy. The gateway default includes X-Frame-Options:
    // SAMEORIGIN, which prevents these cross-origin previews from loading in
    // the Commons plugin iframe.
    if (isPluginFramePath(c.req.path)) return next();
    return securityHeaders(c, next);
  });
  const crossOriginHeaders = cors({
    origin: (origin) => {
      const allowed = (process.env.CORS_ORIGINS ?? "")
        .split(",")
        .map((value) => value.trim());
      return allowed.includes(origin) ||
        /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin)
        ? origin
        : (allowed[0] ?? "");
    },
    allowHeaders: [
      "authorization",
      "content-type",
      "idempotency-key",
      "x-request-id",
    ],
    exposeHeaders: ["x-request-id", "x-commons-service"],
  });
  app.use("*", async (c, next) => {
    if (/^\/v1\/project-pages\/[^/]+\/chat$/.test(c.req.path)) {
      c.header("access-control-allow-origin", "*");
      c.header("access-control-allow-methods", "POST, OPTIONS");
      c.header("access-control-allow-headers", "content-type");
      if (c.req.method === "OPTIONS") return c.body(null, 204);
      return next();
    }
    // A sandboxed plugin frame intentionally has an opaque `null` origin.
    // Public preview modules therefore need wildcard CORS and no credentials;
    // the preview proxy below applies that narrower policy.
    if (isPluginFramePath(c.req.path)) return next();
    return crossOriginHeaders(c, next);
  });
  app.use("*", async (c, next) => {
    const supplied = c.req.header("x-request-id");
    const requestId = supplied && /^[A-Za-z0-9_.:-]{1,100}$/.test(supplied)
      ? supplied : `req_${randomUUID()}`;
    c.set("requestId", requestId);
    c.header("x-request-id", requestId);
    await next();

    const status = c.res.status;
    const principal = c.get("principal");
    const securityEvent = status === 401 || status === 403 ? "access_denied"
      : status === 429 ? "rate_limited" : status >= 500 ? "service_error" : undefined;
    // Preserve explicitly public routes and their cache behaviour. Do not
    // attach a reader or tee to the upstream body (voice, video and SSE).
    if ((principal || securityEvent) && !c.res.headers.get("cache-control")?.includes("no-store")) {
      c.header("cache-control", "private, no-store");
    }
    if (securityEvent) {
      // A correlation ID may come from a client. Pseudonymise it in the same
      // way as the downstream API. Never log paths, legacy tokens or headers.
      const ref = (value: string) => createHash("sha256").update("commons-audit-v1:").update(value).digest("hex").slice(0, 32);
      console.info(JSON.stringify({
        securityEvent, service: "gateway", at: new Date().toISOString(),
        eventId: randomUUID(), requestRef: ref(c.get("requestId")),
        method: c.req.method, status,
        actorType: principal?.actorType, authMethod: principal?.credentialType,
        actorRef: principal?.actorId ? ref(principal.actorId) : undefined,
      }));
    }
  });

  app.get("/", (c) =>
    c.json({
      name: "Commons API",
      version: "v1",
      documentation: "https://docs.agentcommons.io/docs/api",
    }),
  );
  // Tells OAuth clients and agents where to get a credential for this API.
  app.get("/.well-known/oauth-protected-resource", (c) => {
    const issuer = process.env.COMMONS_IDENTITY_ISSUER;
    c.header("cache-control", "public, max-age=3600");
    c.header("access-control-allow-origin", "*");
    return c.json({
      resource: publicApiUrl(),
      resource_name: "Agent Commons API",
      authorization_servers: issuer ? [issuer] : [],
      bearer_methods_supported: ["header"],
      scopes_supported: [...new Set(Object.values(ROUTE_SCOPES).flat())],
      resource_documentation: "https://docs.agentcommons.io/docs/authentication",
    });
  });
  app.get("/health", (c) =>
    c.json({ status: "ok", service: "commons-api-gateway" }),
  );

  async function publicProxy(
    c: any,
    service: "agent-commons",
    baseUrl: string | undefined,
    targetPath: string,
  ) {
    const isPluginFrame = isPluginFramePath(targetPath);
    if (isPluginFrame) {
      c.header("access-control-allow-origin", "*");
      c.header("cross-origin-resource-policy", "cross-origin");
    }
    if (!baseUrl) {
      return c.json(
        {
          error: {
            type: "service_unavailable",
            message: `${service} is not configured`,
            requestId: c.get("requestId"),
          },
        },
        503,
      );
    }
    const url = new URL(targetPath, `${baseUrl.replace(/\/$/, "")}/`);
    const incoming = new URL(c.req.url);
    url.search = incoming.search;
    const headers =
      isPluginFrame ||
      targetPath === "/v1/files/upload-direct" ||
      isAgentCardPath(targetPath) ||
      /^\/v1\/project-pages\/[^/]+(?:\/chat)?$/.test(targetPath)
        ? publicAssetRequestHeaders(c.req.raw.headers)
        : new Headers(c.req.raw.headers);
    headers.delete("host");
    headers.delete("content-length");
    headers.delete("authorization");
    if (targetPath === "/v1/meeting-events/camera") {
      url.search = "";
      for (const key of Array.from(headers.keys())) headers.delete(key);
    }
    if (targetPath === "/v1/meeting-events/recall") {
      for (const key of Array.from(headers.keys())) {
        if (!["content-type", "webhook-id", "webhook-timestamp", "webhook-signature"].includes(key)) headers.delete(key);
      }
    }
    // A card tells other agents where to send work, so it needs this address.
    if (isAgentCardPath(targetPath))
      headers.set("x-forwarded-host", new URL(publicApiUrl()).host);

    const response = await fetch(url, {
      method: c.req.method,
      headers,
      body:
        c.req.method === "GET" || c.req.method === "HEAD"
          ? undefined
          : c.req.raw.body,
      redirect: "manual",
      duplex: "half",
    } as RequestInit);
    const outputHeaders = new Headers(response.headers);
    if (/^\/v1\/project-pages\/[^/]+\/chat$/.test(targetPath)) {
      outputHeaders.set("access-control-allow-origin", "*");
      outputHeaders.delete("access-control-allow-credentials");
      outputHeaders.set("cache-control", "no-store");
    }
    if (isPluginFrame) {
      outputHeaders.set("access-control-allow-origin", "*");
      outputHeaders.delete("access-control-allow-credentials");
      outputHeaders.set("cross-origin-resource-policy", "cross-origin");
    }
    outputHeaders.set("x-request-id", c.get("requestId"));
    outputHeaders.set("x-commons-service", service);
    return new Response(response.body, {
      status: response.status,
      headers: outputHeaders,
    });
  }

  app.get("/v1/desktop-search/search", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );

  app.get("/v1/oauth/providers", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  app.get("/v1/oauth/providers/:providerKey", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  app.get("/v1/oauth/callback/:providerKey", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  // Plan and top-up pricing is public marketing data with no user context. The
  // /plans page renders it for signed-out visitors, so it must not sit behind
  // the credential check below.
  app.get("/v1/billing/catalog", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  // What we offer and what it costs. Published prices, with no user context.
  for (const path of ["/v1/models", "/v1/models/:model{.+}", "/v1/catalog"])
    app.get(path, (c) =>
      publicProxy(
        c,
        "agent-commons",
        process.env.AGENT_COMMONS_INTERNAL_URL,
        c.req.path,
      ),
    );
  // How agents on other platforms find an agent its owner made discoverable.
  for (const path of ["/.well-known/agent.json", "/v1/a2a/:agentId/.well-known"])
    app.get(path, (c) =>
      publicProxy(
        c,
        "agent-commons",
        process.env.AGENT_COMMONS_INTERNAL_URL,
        c.req.path,
      ),
    );
  app.get("/v1/meeting-events/camera", (c) =>
    publicProxy(c, "agent-commons", process.env.AGENT_COMMONS_INTERNAL_URL, c.req.path),
  );
  // Only this POST can deliver signed Recall utterances. Preserve the raw
  // bytes and webhook headers for verification with the per-meeting key.
  app.post("/v1/meeting-events/recall", (c) =>
    publicProxy(c, "agent-commons", process.env.AGENT_COMMONS_INTERNAL_URL, c.req.path),
  );
  // Stripe posts webhooks with no Commons credential (it authenticates via the
  // stripe-signature header, verified downstream). Pass it through publicly,
  // preserving the raw body for signature verification.
  app.post("/v1/billing/webhook", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  // Published code projects are intentionally public, unguessable preview
  // assets. The upstream only serves projects whose visibility is public and
  // whose latest deployment is ready. They must bypass credential auth so an
  // isolated iframe can load HTML and relative assets without receiving a
  // Commons bearer token.
  app.get("/v1/previews/*", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  app.get("/v1/project-page-sdk.js", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  // Read-only published page metadata; no owner or source data is returned.
  app.get("/v1/project-pages/:slug", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  app.post("/v1/project-pages/:slug/chat", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  // A revocable, expiring artifact capability is authenticated by its opaque
  // token downstream. It must remain reachable to signed-out recipients; the
  // Nest service applies token hashing, expiry, revocation, and rate limits.
  app.get("/v1/shared/artifacts/:token", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  // Trusted relay around an opaque generated-app iframe. It carries no user
  // data or credential and must be frameable from the configured Commons app
  // origin, just like the immutable preview it contains.
  app.get("/v1/ui-plugin-host", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );
  // Desktop Cloud uploads use a short-lived HMAC ticket in place of a bearer
  // token so files can bypass the web function's small request-body limit.
  app.post("/v1/files/upload-direct", (c) =>
    publicProxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );

  app.use("/v1/*", async (c, next) => {
    let principal;
    try {
      principal = await authenticate(c.req.header("authorization"));
    } catch {
      return c.json({error: {type: "service_unavailable", message: "Identity temporarily unavailable", requestId: c.get("requestId")}}, 503);
    }
    if (!principal) {
      c.header(
        "www-authenticate",
        `Bearer resource_metadata="${publicApiUrl()}/.well-known/oauth-protected-resource"`,
      );
      return c.json(
        {
          error: {
            type: "authentication_error",
            message: "Missing or invalid Commons credential",
            requestId: c.get("requestId"),
          },
        },
        401,
      );
    }
    // Client correlation IDs can repeat across retries or tenants. Each
    // project request must receive its own usage record.
    if (principal.credentialType === "project_api_key") {
      const id = "req_" + randomUUID();
      c.set("requestId", id);
      c.header("x-request-id", id);
    }
    // An app's owner sees the requests we turned away beside the rest.
    const started = Date.now();
    const refuse = (statusCode: 403 | 429, error: { type: string; code?: string; message: string }) => {
      recordUsage({
        requestId: c.get("requestId"), principal, service: "gateway",
        method: c.req.method, path: c.req.path, statusCode,
        durationMs: Date.now() - started, responseBytes: null,
        errorType: error.code ?? error.type, errorMessage: error.message,
      });
      return c.json({ error: { ...error, requestId: c.get("requestId") } }, statusCode);
    };
    const minute = Math.floor(Date.now() / 60_000);
    if (counterMinute !== minute) {
      counters.clear();
      counterMinute = minute;
    }
    const caller = callerKey(principal);
    const bucket = counters.get(caller);
    const count = bucket?.minute === minute ? bucket.count + 1 : 1;
    counters.set(caller, { minute, count });
    // The API knows an app's plan and settings, and counts exactly across
    // instances. This is only a ceiling that no app should ever reach.
    const most =
      principal.credentialType === "project_api_key"
        ? Number(process.env.APP_RATE_LIMIT_PER_MINUTE ?? 100_000)
        : Number(process.env.RATE_LIMIT_PER_MINUTE ?? 600);
    if (count > most) {
      c.header("retry-after", String(Math.max(1, 60 - Math.floor((Date.now() / 1000) % 60))));
      return refuse(429, {
        type: "rate_limit_error",
        code: "gateway_rate_limit",
        message: "Rate limit exceeded",
      });
    }
    c.set("principal", principal);
    const restricted = principal.credentialType === "project_api_key" &&
      principal.scopes.some(scope => /^(runtime|distribution|storage|billing):/.test(scope));
    if ((c.req.path.startsWith("/v1/storage/") || c.req.path === "/v1/project-billing" || c.req.path === "/v1/project-usage") && !restricted)
      return refuse(403, { type: "permission_error", message: "Use a scoped project credential" });
    const required = restricted ? partnerScope(c.req.method, c.req.path) : requiredScope(c.req.method, c.req.path, principal.credentialType === "oauth" && principal.actorType === "service");
    const granted = new Set(principal.scopes);
    if ((restricted && !required && c.req.path !== "/v1/identity") || (required && !granted.has(required))) {
      return refuse(403, {
        type: "permission_error",
        message: required ? `Credential requires scope: ${required}` : "Route unavailable for this credential",
      });
    }
    await next();
  });

  // Platform clients can resolve either an opaque OAuth token or a signed JWT
  // without receiving the internal gateway secret or decoding unverified data.
  app.get("/v1/identity", (c) => {
    const principal = c.get("principal");
    if (!principal || principal.credentialType === "legacy")
      return c.json(
        { error: "A verified Commons identity credential is required" },
        401,
      );
    c.header("Cache-Control", "no-store");
    return c.json({
      actorId: principal.actorId,
      actorType: principal.actorType,
      scopes: principal.scopes,
      credentialType: principal.credentialType,
    });
  });

  async function proxy(
    c: any,
    service: "agent-commons" | "common-os",
    baseUrl: string | undefined,
    targetPath: string,
  ) {
    if (!baseUrl) {
      return c.json(
        {
          error: {
            type: "service_unavailable",
            message: `${service} is not configured`,
            requestId: c.get("requestId"),
          },
        },
        503,
      );
    }
    const start = Date.now();
    const url = new URL(targetPath, `${baseUrl.replace(/\/$/, "")}/`);
    const incoming = new URL(c.req.url);
    url.search = incoming.search;
    const headers = new Headers(c.req.raw.headers);
    headers.delete("host");
    headers.delete("content-length");
    headers.delete("authorization");
    // Principal metadata is set exclusively by this gateway.
    const internal: string[] = [];
    headers.forEach((_, name) => { if (name.startsWith("x-commons-")) internal.push(name); });
    for (const name of internal) headers.delete(name);
    if (c.get("principal").credentialType === "project_api_key") {
      for (const name of ["cookie", "x-owner-id", "x-initiator", "proxy-authorization"]) headers.delete(name);
    }
    if (
      c.get("principal").credentialType === "legacy" ||
      (service === "common-os" && targetPath === "/auth/tenant")
    ) {
      headers.set(
        "authorization",
        c.get("principal").credentialType === "legacy"
          ? `Bearer ${c.get("principal").legacyToken}`
          : c.req.header("authorization")!,
      );
    }
    if (c.get("principal").credentialType !== "legacy") {
      const signed = signedPrincipalHeaders(
        c.get("principal"),
        c.req.method,
        targetPath,
        c.get("requestId"),
      );
      Object.entries(signed).forEach(([key, value]) => headers.set(key, value));
    }
    const response = await fetch(url, {
      method: c.req.method,
      headers,
      body:
        c.req.method === "GET" || c.req.method === "HEAD"
          ? undefined
          : c.req.raw.body,
      redirect: "manual",
      duplex: "half",
    } as RequestInit);
    const outputHeaders = new Headers(response.headers);
    if (/^\/v1\/project-pages\/[^/]+\/chat$/.test(targetPath)) {
      outputHeaders.set("access-control-allow-origin", "*");
      outputHeaders.delete("access-control-allow-credentials");
      outputHeaders.set("cache-control", "no-store");
    }
    outputHeaders.set("x-request-id", c.get("requestId"));
    outputHeaders.set("x-commons-service", service);
    const firstByteMs = Date.now() - start;
    const record = (bytes: number | null, error: { errorType?: string; errorMessage?: string } = {}) =>
      recordUsage({
        requestId: c.get("requestId"),
        principal: c.get("principal"),
        service,
        method: c.req.method,
        path: incoming.pathname.replace(/^\/v1\/runtime\/media\/[a-f0-9-]{36}$/, "/v1/runtime/media/:id").replace(/^\/v1\/storage\/objects\/[a-f0-9-]{36}$/, "/v1/storage/objects/:id"),
        statusCode: response.status,
        durationMs: Date.now() - start,
        firstByteMs,
        responseBytes: bytes,
        ...error,
      });
    const init = { status: response.status, headers: outputHeaders };
    const length = Number(response.headers.get("content-length")) || null;
    const json = response.headers.get("content-type")?.includes("json");
    if (response.status >= 400 && json && (length ?? 0) < 65_536) {
      const text = await response.text();
      record(Buffer.byteLength(text), describeError(text));
      outputHeaders.delete("content-length");
      outputHeaders.delete("content-encoding");
      return new Response(text, init);
    }
    if (!response.body) {
      record(length);
      return new Response(null, init);
    }
    // Recorded once the answer has been sent, so a stream shows its real length.
    return new Response(measured(response.body, record), init);
  }

  app.all("/v1/compute/*", (c) => {
    const path = c.req.path.replace(/^\/v1\/compute/, "") || "/";
    return proxy(c, "common-os", process.env.COMMON_OS_INTERNAL_URL, path);
  });
  app.all("/v1/*", (c) =>
    proxy(
      c,
      "agent-commons",
      process.env.AGENT_COMMONS_INTERNAL_URL,
      c.req.path,
    ),
  );

  app.notFound((c) =>
    c.json(
      {
        error: {
          type: "not_found",
          message: "API route not found",
          requestId: c.get("requestId"),
        },
      },
      404,
    ),
  );
  app.onError((error, c) => {
    console.error(error);
    return c.json(
      {
        error: {
          type: "internal_error",
          message: "An internal error occurred",
          requestId: c.get("requestId"),
        },
      },
      500,
    );
  });
  return app;
}

const app = createGatewayApp();
if (process.env.COMMONS_GATEWAY_NO_LISTEN !== "true") {
  const server = serve(
    { fetch: app.fetch, port: Number(process.env.PORT ?? 8080) },
    ({ port }) => console.log(`Commons API gateway listening on ${port}`),
  );
  // Let answers in progress finish when a deploy replaces this instance.
  process.once("SIGTERM", () => {
    const finished = new Promise<void>((done) => server.close(() => done()));
    const limit = new Promise<void>((done) => setTimeout(done, 24_000));
    void Promise.race([finished, limit])
      .then(flushUsage)
      .finally(() => process.exit(0));
  });
}

export default app;

function isPluginFramePath(path: string) {
  return (
    path === "/v1/project-page-sdk.js" ||
    path === "/v1/ui-plugin-host" ||
    path === "/v1/previews" ||
    path.startsWith("/v1/previews/")
  );
}

function publicApiUrl() {
  return process.env.COMMONS_API_PUBLIC_URL ?? "https://api.agentcommons.io";
}

function isAgentCardPath(path: string) {
  return (
    path === "/.well-known/agent.json" ||
    /^\/v1\/a2a\/[^/]+\/\.well-known$/.test(path)
  );
}

/**
 * Public preview and relay responses never need a Commons identity. Strip all
 * ambient browser credentials and gateway delegation headers before the
 * request reaches the API service. This keeps the public content origin
 * cookieless even when it currently shares the public API hostname.
 */
export function publicAssetRequestHeaders(input: HeadersInit) {
  const headers = new Headers(input);
  for (const name of [
    "host",
    "content-length",
    "authorization",
    "proxy-authorization",
    "cookie",
    "x-owner-id",
    "x-initiator",
    "x-user-id",
    "x-user-email",
    "x-commons-actor-id",
    "x-commons-actor-type",
    "x-commons-workspace-id",
    "x-commons-project-id",
    "x-commons-scopes",
    "x-commons-request-id",
    "x-commons-timestamp",
    "x-commons-signature",
    "x-commons-internal-secret",
  ]) {
    headers.delete(name);
  }
  return headers;
}

/** Passes a body through unchanged and reports its size when it ends. */
export function measured(body: ReadableStream<Uint8Array>, done: (bytes: number) => void) {
  const reader = body.getReader();
  let bytes = 0;
  let reported = false;
  const report = () => {
    if (reported) return;
    reported = true;
    done(bytes);
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          report();
          controller.close();
          return;
        }
        bytes += next.value.byteLength;
        controller.enqueue(next.value);
      } catch (error) {
        report();
        controller.error(error);
      }
    },
    async cancel(reason) {
      report();
      await reader.cancel(reason);
    },
  });
}

/**
 * Agents and their computers, for a project key that also uses the runtime.
 * This stays a closed list: anything missing here is refused.
 */
const AGENT_ROUTES: [method: string, path: RegExp, scope: string][] = [
  ["GET", /^\/v1\/agents$/, "agents:read"],
  ["POST", /^\/v1\/agents$/, "agents:create"],
  ["GET", /^\/v1\/agents\/[\w:.-]{1,128}$/, "agents:read"],
  ["PUT", /^\/v1\/agents\/[\w:.-]{1,128}$/, "agents:write"],
  ["GET", /^\/v1\/agents\/[\w:.-]{1,128}\/computer(?:\/(?:config|events|files\/read))?$/, "compute:read"],
  ["PUT", /^\/v1\/agents\/[\w:.-]{1,128}\/computer\/config$/, "compute:write"],
  ["POST", /^\/v1\/agents\/[\w:.-]{1,128}\/computer\/(?:wake|sleep|restart|commands|exec|files\/write|browser\/open)$/, "compute:write"],
];
const AGENT_NAMES_IN_USE = /^\/v1\/agents\/(?:run|runs|sessions|tools|tts|cli-tool-result|preferred-connections)(?:\/|$)/;

/** What a developer can ask for, listed for OAuth discovery. */
const ROUTE_SCOPES = {
  agents: ["agents:create", "agents:read", "agents:write", "agents:run", "activity:read"],
  compute: ["compute:read", "compute:write"],
  runtime: ["runtime:chat", "runtime:decisions", "runtime:speech", "runtime:transcribe", "runtime:realtime", "runtime:media"],
  storage: ["storage:read", "storage:write", "storage:delete"],
  usage: ["usage:read", "billing:read", "people:credits"],
};

export function requiredScope(method: string, path: string, service = false) {
  // The signed-in Commons app runs its own agent over voice. Only its
  // delegated service can open, speak and end calls with agents:run. Project keys
  // still require runtime:realtime, as do transcript and steering requests.
  if (service && ((method === "POST" && path === "/v1/realtime/calls") ||
    (method === "POST" && /^\/v1\/realtime\/calls\/[0-9a-f-]{36}\/speech$/.test(path)) ||
    (method === "DELETE" && /^\/v1\/realtime\/calls\/[0-9a-f-]{36}$/.test(path)))) return "agents:run";
  if (method === "POST" && /^\/v1\/realtime\/calls\/[0-9a-f-]{36}\/speech$/.test(path)) return "runtime:speech";
  if (path === "/v1/chat/completions") return "runtime:chat";
  if (path.startsWith("/v1/runtime/decisions")) return "runtime:decisions";
  if (path.startsWith("/v1/runtime/media")) return "runtime:media";
  if (path.startsWith("/v1/runtime/speech")) return "runtime:speech";
  if (path.startsWith("/v1/realtime/")) return "runtime:realtime";
  if (path.startsWith("/v1/distribution/")) {
    return path.endsWith("/claim") ? "distribution:claim" : "distribution:read";
  }
  if (/^\/v1\/(?:socials|mcp|connected-apps|oauth)(?:\/|$)/.test(path)) {
    return method === "GET" || method === "HEAD" ? "agents:read" : "agents:write";
  }
  if (path.includes("/activity")) return "activity:read";
  if (path.startsWith("/v1/compute")) {
    return method === "GET" || method === "HEAD"
      ? "compute:read"
      : "compute:write";
  }
  if (/\/agents\/(?:run|[^/]+\/trigger)/.test(path)) return "agents:run";
  if (path.startsWith("/v1/agents")) {
    if (method === "POST" && /^\/v1\/agents\/?$/.test(path)) {
      return "agents:create";
    }
    return method === "GET" || method === "HEAD"
      ? "agents:read"
      : "agents:write";
  }
  if (path.startsWith("/v1/usage")) return "usage:read";
  return undefined;
}

// New partner keys explicitly opt into this closed list. Older general-purpose
// credentials retain their current route policy. Never interpret an unclassified
// endpoint as a grant to a restricted project.
export function partnerScope(method: string, path: string) {
  if (method === "GET" && path === "/v1/agents/tts/voices") return "agents:read";
  if (method === "POST" && /^\/v1\/realtime\/calls\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/speech$/.test(path)) return "runtime:speech";
  if (method === "POST" && path === "/v1/chat/completions") return "runtime:chat";
  if (!AGENT_NAMES_IN_USE.test(path)) {
    const route = AGENT_ROUTES.find(([verb, pattern]) => verb === method && pattern.test(path));
    if (route) return route[2];
  }
  if (method === "POST" && path === "/v1/runtime/media") return "runtime:media";
  if (method === "GET" && /^\/v1\/runtime\/media\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(path)) return "runtime:media";
  if (method === "POST" && path === "/v1/realtime/calls") return "runtime:realtime";
  const call = /^\/v1\/realtime\/calls\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(\/messages)?$/.exec(path);
  if (call && (call[1] ? method === "POST" : method === "GET" || method === "DELETE")) return "runtime:realtime";
  if (method === "GET" && (path === "/v1/project-billing" || path === "/v1/project-usage")) return "billing:read";
  const person = /^\/v1\/project-people(?:\/[A-Za-z0-9_-]{1,64}(\/credits)?)?$/.exec(path);
  if (person && (method === "GET" ? !person[1] : person[1] ? method === "POST" : method === "DELETE" && path !== "/v1/project-people")) return "people:credits";
  if (method === "GET" && path === "/v1/storage/objects") return "storage:read";
  if (/^\/v1\/storage\/objects\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(path)) {
    if (method === "GET") return "storage:read";
    if (method === "POST") return "storage:write";
    if (method === "DELETE") return "storage:delete";
  }
  if (method === "GET" && path === "/v1/distribution/offers") return "distribution:read";
  if (method !== "POST") return undefined;
  if (path === "/v1/runtime/decisions") return "runtime:decisions";
  if (path === "/v1/runtime/speech") return "runtime:speech";
  if (path === "/v1/audio/transcriptions") return "runtime:transcribe";
  if (path === "/v1/agents/run" || path === "/v1/agents/run/stream") return "agents:run";
  if (/^\/v1\/distribution\/offers\/[0-9a-f-]{36}\/claim$/i.test(path)) return "distribution:claim";
  if (/^\/v1\/distribution\/offers\/[0-9a-f-]{36}\/open$/i.test(path)) return "distribution:read";
  return undefined;
}
