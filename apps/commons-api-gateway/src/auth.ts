import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

export interface GatewayPrincipal {
  actorId: string;
  actorType: "user" | "agent" | "service";
  workspaceId?: string | null;
  projectId?: string | null;
  /** The project key that was used, so its owner can tell their keys apart. */
  keyId?: string | null;
  scopes: string[];
  credentialType: "oauth" | "project_api_key" | "legacy";
  legacyToken?: string;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

function identityJwks() {
  if (!jwks) {
    const url = process.env.COMMONS_IDENTITY_JWKS_URL;
    if (!url) throw new Error("COMMONS_IDENTITY_JWKS_URL is required");
    jwks = createRemoteJWKSet(new URL(url));
  }
  return jwks;
}

/** Whose requests are counted together. Older keys are told apart by the key. */
export function callerKey(principal: GatewayPrincipal) {
  if (principal.legacyToken)
    return createHash("sha256").update(principal.legacyToken).digest("hex");
  return principal.projectId ?? principal.actorId;
}

// Share a single outstanding identity lookup for simultaneous requests on a
// project. Do not cache the result: revocation applies to the very next lookup.
const pending = new Map<string, Promise<GatewayPrincipal | null>>();
// Keys that have worked on this instance keep their own room in the queue, so
// a flood of made-up keys cannot lock out apps that are already running.
const familiar = new Set<string>();
let strangers = 0;
async function projectPrincipal(token: string) {
  if (!/^csk_[A-Za-z0-9_-]{1,250}$/.test(token)) return null;
  const url = process.env.COMMONS_IDENTITY_PLATFORM_URL;
  const secret = process.env.COMMONS_GATEWAY_INTERNAL_SECRET;
  if (!url || !secret) throw new Error("Gateway identity configuration missing");
  const key = createHash("sha256").update(token).digest("hex");
  const existing = pending.get(key);
  if (existing) return existing;
  const known = familiar.has(key);
  if (known ? pending.size >= 2048 : strangers >= 128)
    throw new Error("Identity queue full");
  if (!known) strangers += 1;
  const result = fetch(url.replace(/\/$/, "") + "/internal/api-keys/introspect", {
    method: "POST",
    headers: { "content-type": "application/json", "x-commons-internal-secret": secret },
    body: JSON.stringify({ key: token }),
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  }).then(async response => {
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const principal = await response.json() as GatewayPrincipal & {active?: boolean};
    const valid = principal.active === true && principal.credentialType === "project_api_key" &&
      principal.projectId && principal.workspaceId && principal.actorId && Array.isArray(principal.scopes);
    if (!valid) {
      familiar.delete(key);
      return null;
    }
    if (familiar.size >= 20_000) familiar.clear();
    familiar.add(key);
    return principal;
  }).finally(() => {
    pending.delete(key);
    if (!known) strangers -= 1;
  });
  pending.set(key, result);
  return result;
}

export async function authenticate(
  authorization: string | undefined,
): Promise<GatewayPrincipal | null> {
  const token = authorization?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  if (
    token.startsWith("sk-ac-") ||
    token.startsWith("cos_live_") ||
    token.startsWith("cos_agent_")
  ) {
    return {
      actorId: "legacy",
      actorType: token.startsWith("cos_agent_") ? "agent" : "user",
      scopes: [
        "agents:create",
        "agents:read",
        "agents:write",
        "agents:run",
        "compute:read",
        "compute:write",
        "activity:read",
      ],
      credentialType: "legacy",
      legacyToken: token,
    };
  }

  if (token.startsWith("csk_")) return projectPrincipal(token);

  try {
    const { payload } = await jwtVerify(token, identityJwks(), {
      issuer: process.env.COMMONS_IDENTITY_ISSUER,
      audience: process.env.COMMONS_IDENTITY_AUDIENCE ?? "commons-platform",
      algorithms: ["ES256"],
    });
    const actorId =
      typeof payload.sub === "string"
        ? payload.sub
        : typeof payload.azp === "string"
          ? payload.azp
          : null;
    if (!actorId) return null;
    const rawScope = payload.scope ?? payload.scopes;
    const scopes = Array.isArray(rawScope)
      ? rawScope.map(String)
      : typeof rawScope === "string"
        ? rawScope.split(" ").filter(Boolean)
        : [];
    return {
      actorId,
      actorType:
        payload.actor_type === "agent" || payload.actor_type === "service"
          ? payload.actor_type
          : "user",
      workspaceId:
        typeof payload.workspace_id === "string"
          ? payload.workspace_id
          : null,
      projectId:
        typeof payload.project_id === "string" ? payload.project_id : null,
      scopes,
      credentialType: "oauth",
    };
  } catch {
    const platformUrl = process.env.COMMONS_IDENTITY_PLATFORM_URL;
    const secret = process.env.COMMONS_GATEWAY_INTERNAL_SECRET;
    if (!platformUrl || !secret) return null;
    const response = await fetch(
      `${platformUrl.replace(/\/$/, "")}/internal/oauth-tokens/introspect`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-commons-internal-secret": secret,
        },
        body: JSON.stringify({ token }),
        signal: AbortSignal.timeout(4000),
        redirect: "error",
      },
    );
    if (!response.ok) return null;
    const result = (await response.json()) as GatewayPrincipal & {
      active?: boolean;
    };
    return result.active ? result : null;
  }
}

export function signedPrincipalHeaders(
  principal: GatewayPrincipal,
  method: string,
  path: string,
  requestId: string,
) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const values = [
    timestamp,
    method.toUpperCase(),
    path,
    requestId,
    principal.actorId,
    principal.actorType,
    principal.workspaceId ?? "",
    principal.projectId ?? "",
    principal.scopes.join(" "),
  ];
  const secret = process.env.COMMONS_GATEWAY_INTERNAL_SECRET;
  if (!secret) throw new Error("COMMONS_GATEWAY_INTERNAL_SECRET is required");
  const signature = createHmac("sha256", secret)
    .update(values.join("\n"))
    .digest("base64url");
  return {
    "x-commons-actor-id": principal.actorId,
    "x-commons-actor-type": principal.actorType,
    "x-commons-workspace-id": principal.workspaceId ?? "",
    "x-commons-project-id": principal.projectId ?? "",
    "x-commons-scopes": principal.scopes.join(" "),
    "x-commons-request-id": requestId,
    "x-commons-timestamp": timestamp,
    "x-commons-signature": signature,
  };
}

export function verifyInternalSignature(
  headers: Headers,
  method: string,
  path: string,
) {
  const secret = process.env.COMMONS_GATEWAY_INTERNAL_SECRET;
  if (!secret) return false;
  const timestamp = headers.get("x-commons-timestamp") ?? "";
  if (!/^\d{10}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 60) return false;
  const values = [
    timestamp,
    method.toUpperCase(),
    path,
    headers.get("x-commons-request-id") ?? "",
    headers.get("x-commons-actor-id") ?? "",
    headers.get("x-commons-actor-type") ?? "",
    headers.get("x-commons-workspace-id") ?? "",
    headers.get("x-commons-project-id") ?? "",
    headers.get("x-commons-scopes") ?? "",
  ];
  const expected = createHmac("sha256", secret)
    .update(values.join("\n"))
    .digest("base64url");
  const supplied = headers.get("x-commons-signature") ?? "";
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}
