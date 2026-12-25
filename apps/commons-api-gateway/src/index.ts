import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { authenticate, signedPrincipalHeaders } from "./auth.js";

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
  });

  app.get("/", (c) =>
    c.json({
      name: "Commons API",
      version: "v1",
      documentation: "https://docs.agentcommons.io/api",
    }),
  );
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
      /^\/v1\/project-pages\/[^/]+(?:\/chat)?$/.test(targetPath)
        ? publicAssetRequestHeaders(c.req.raw.headers)
        : new Headers(c.req.raw.headers);
    headers.delete("host");
    headers.delete("content-length");
    headers.delete("authorization");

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
    const minute = Math.floor(Date.now() / 60_000);
    if (counterMinute !== minute) {
      counters.clear();
      counterMinute = minute;
    }
    const bucket = counters.get(principal.projectId ?? principal.actorId);
    const count = bucket?.minute === minute ? bucket.count + 1 : 1;
    counters.set(principal.projectId ?? principal.actorId, { minute, count });
    if (count > Number(process.env.RATE_LIMIT_PER_MINUTE ?? 600)) {
      return c.json(
        {
          error: {
            type: "rate_limit_error",
            message: "Rate limit exceeded",
            requestId: c.get("requestId"),
          },
        },
        429,
      );
    }
    // Client correlation IDs can repeat across retries or tenants. Each
    // project request must receive its own usage record.
    if (principal.credentialType === "project_api_key") {
      const id = "req_" + randomUUID();
      c.set("requestId", id);
      c.header("x-request-id", id);
    }
    c.set("principal", principal);
    const restricted = principal.credentialType === "project_api_key" &&
      principal.scopes.some(scope => /^(runtime|distribution|storage|billing):/.test(scope));
    if ((c.req.path.startsWith("/v1/storage/") || c.req.path === "/v1/project-billing") && !restricted)
      return c.json({ error: { type: "permission_error", message: "Use a scoped project credential" } }, 403);
    const required = restricted ? partnerScope(c.req.method, c.req.path) : requiredScope(c.req.method, c.req.path);
    const granted = new Set(principal.scopes);
    if ((restricted && !required && c.req.path !== "/v1/identity") || (required && !granted.has(required))) {
      return c.json(
        {
          error: {
            type: "permission_error",
            message: required ? `Credential requires scope: ${required}` : "Route unavailable for this credential",
            requestId: c.get("requestId"),
          },
        },
        403,
      );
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
    void recordUsage({
      requestId: c.get("requestId"),
      principal: c.get("principal"),
      service,
      method: c.req.method,
      path: incoming.pathname.replace(/^\/v1\/runtime\/media\/[a-f0-9-]{36}$/, "/v1/runtime/media/:id").replace(/^\/v1\/storage\/objects\/[a-f0-9-]{36}$/, "/v1/storage/objects/:id"),
      statusCode: response.status,
      durationMs: Date.now() - start,
      responseBytes: Number(response.headers.get("content-length")) || null,
    });
    return new Response(response.body, {
      status: response.status,
      headers: outputHeaders,
    });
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

async function recordUsage(event: {
  requestId: string;
  principal: NonNullable<Variables["principal"]>;
  service: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  responseBytes: number | null;
}) {
  const url = process.env.COMMONS_IDENTITY_PLATFORM_URL;
  const secret = process.env.COMMONS_GATEWAY_INTERNAL_SECRET;
  if (!url || !secret) return;
  try {
    await fetch(`${url.replace(/\/$/, "")}/internal/usage`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-commons-internal-secret": secret,
      },
      signal: AbortSignal.timeout(3000),
      redirect: "error",
      body: JSON.stringify({
        requestId: event.requestId,
        projectId: event.principal.projectId,
        workspaceId: event.principal.workspaceId,
        actorId: event.principal.actorId,
        actorType: event.principal.actorType,
        service: event.service,
        method: event.method,
        path: event.path,
        statusCode: event.statusCode,
        durationMs: event.durationMs,
        responseBytes: event.responseBytes,
      }),
    });
  } catch {
    // Usage telemetry must never break an API request.
  }
}

const app = createGatewayApp();
if (process.env.COMMONS_GATEWAY_NO_LISTEN !== "true") {
  serve(
    { fetch: app.fetch, port: Number(process.env.PORT ?? 8080) },
    ({ port }) => console.log(`Commons API gateway listening on ${port}`),
  );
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

function requiredScope(method: string, path: string) {
  if (path.startsWith("/v1/runtime/decisions")) return "runtime:decisions";
  if (path.startsWith("/v1/runtime/media")) return "runtime:media";
  if (path.startsWith("/v1/runtime/speech")) return "runtime:speech";
  if (path.startsWith("/v1/realtime/")) return "runtime:realtime";
  if (path.startsWith("/v1/distribution/")) {
    return path.endsWith("/claim") ? "distribution:claim" : "distribution:read";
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
  if (method === "POST" && path === "/v1/runtime/media") return "runtime:media";
  if (method === "GET" && /^\/v1\/runtime\/media\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(path)) return "runtime:media";
  if (method === "POST" && path === "/v1/realtime/calls") return "runtime:realtime";
  const call = /^\/v1\/realtime\/calls\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(\/messages)?$/.exec(path);
  if (call && (call[1] ? method === "POST" : method === "GET" || method === "DELETE")) return "runtime:realtime";
  if (method === "GET" && path === "/v1/project-billing") return "billing:read";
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
