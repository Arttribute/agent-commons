import { createHash, randomBytes, randomUUID } from "crypto";

type Database = {
  query: (
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: Array<Record<string, any>> }>;
};

export type OAuthClientRecordInput = {
  clientId?: string;
  clientSecret?: string;
  name: string;
  redirectUris: string[];
  postLogoutRedirectUris?: string[];
  clientUri?: string;
  grantTypes: Array<"authorization_code" | "refresh_token" | "client_credentials">;
  scopes?: string[];
  requirePkce?: boolean;
  skipConsent?: boolean;
  metadata?: Record<string, unknown>;
};

function hashSecret(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

export async function ensureOAuthClient(
  database: Database,
  input: OAuthClientRecordInput,
) {
  const existing = await database.query(
    `select "clientId", name from "oauthClient" where name = $1 limit 1`,
    [input.name],
  );
  if (existing.rows[0]) {
    await database.query(
      `update "oauthClient"
          set uri = $2,
              "redirectUris" = $3::jsonb,
              "postLogoutRedirectUris" = $4::jsonb,
              "grantTypes" = $5::jsonb,
              "requirePKCE" = $6,
              "skipConsent" = $7,
              scopes = $8::jsonb,
              metadata = $9::jsonb,
              "updatedAt" = $10
        where "clientId" = $1`,
      [
        existing.rows[0].clientId,
        input.clientUri ?? null,
        JSON.stringify(input.redirectUris),
        JSON.stringify(input.postLogoutRedirectUris ?? []),
        JSON.stringify(input.grantTypes),
        input.requirePkce ?? input.grantTypes.includes("authorization_code"),
        input.skipConsent ?? true,
        JSON.stringify(
          input.scopes ?? [
            "openid",
            "profile",
            "email",
            "offline_access",
            "activity:read",
            "agents:create",
            "agents:read",
            "agents:write",
            "agents:run",
            "compute:read",
            "compute:write",
            "usage:read",
          ],
        ),
        JSON.stringify(input.metadata ?? {}),
        new Date(),
      ],
    );
    return {
      client_id: existing.rows[0].clientId as string,
      existing: true as const,
    };
  }

  const clientId =
    input.clientId ?? `cc_${randomBytes(24).toString("base64url")}`;
  const clientSecret =
    input.clientSecret ?? `ccs_${randomBytes(32).toString("base64url")}`;
  const now = new Date();
  await database.query(
    `insert into "oauthClient"
      (id, "clientId", "clientSecret", disabled, "skipConsent",
       "enableEndSession", "subjectType", scopes, "createdAt", "updatedAt",
       name, uri, "redirectUris", "postLogoutRedirectUris",
       "tokenEndpointAuthMethod", "grantTypes", "responseTypes",
       public, type, "requirePKCE", metadata)
     values
      ($1, $2, $3, false, $4, true, 'public', $5::jsonb, $6, $6,
       $7, $8, $9::jsonb, $10::jsonb, 'client_secret_basic',
       $11::jsonb, '["code"]'::jsonb, false, 'web', $12, $13::jsonb)`,
    [
      randomUUID(),
      clientId,
      hashSecret(clientSecret),
      input.skipConsent ?? true,
      JSON.stringify(
        input.scopes ?? [
          "openid",
          "profile",
          "email",
          "offline_access",
          "activity:read",
          "agents:create",
          "agents:read",
          "agents:write",
          "agents:run",
          "compute:read",
          "compute:write",
          "usage:read",
        ],
      ),
      now,
      input.name,
      input.clientUri ?? null,
      JSON.stringify(input.redirectUris),
      JSON.stringify(input.postLogoutRedirectUris ?? []),
      JSON.stringify(input.grantTypes),
      input.requirePkce ?? input.grantTypes.includes("authorization_code"),
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return {
    client_id: clientId,
    client_secret: clientSecret,
    existing: false as const,
  };
}

/**
 * Operator-only, create-only registration for linking an adult account. No
 * general API, profile, offline or service scope. Operators verify domain
 * control first. The partner generates a secret locally and only provides
 * the verifier used by Identity, keeping the secret out of task definitions.
 */
export async function registerLinkClient(
  database: Database,
  input: { origin: string; clientId: string; secretHash: string; name: string },
) {
  const origin = new URL(input.origin);
  if (
    origin.origin !== input.origin ||
    origin.protocol !== "https:" ||
    !origin.hostname.includes(".") ||
    !/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{1,59}$/.test(input.name) ||
    !/^cc_[A-Za-z0-9_-]{32}$/.test(input.clientId) ||
    !/^[A-Za-z0-9_-]{43}$/.test(input.secretHash)
  ) throw new Error("Invalid link client metadata");

  const { rows } = await database.query(
    'select "clientId" from "oauthClient" where name = $1 or "clientId" = $2 limit 1',
    [input.name, input.clientId],
  );
  if (rows.length) throw new Error("Link client already exists");
  const callback = new URL("/api/common-id/callback", origin).href;
  await database.query(
    `insert into "oauthClient"
      (id, "clientId", "clientSecret", disabled, "skipConsent", "enableEndSession",
       "subjectType", scopes, "createdAt", "updatedAt", name, uri, "redirectUris",
       "postLogoutRedirectUris", "tokenEndpointAuthMethod", "grantTypes",
       "responseTypes", public, type, "requirePKCE", metadata)
     values ($1, $2, $3, false, false, false, 'public', '["openid"]'::jsonb,
       $4, $4, $5, $6, $7::jsonb, '[]'::jsonb, 'client_secret_basic',
       '["authorization_code"]'::jsonb, '["code"]'::jsonb, false, 'web', true,
       '{"purpose":"account_link"}'::jsonb)`,
    [randomUUID(), input.clientId, input.secretHash, new Date(), input.name,
      origin.origin, JSON.stringify([callback])],
  );
  return { clientId: input.clientId, callback };
}
