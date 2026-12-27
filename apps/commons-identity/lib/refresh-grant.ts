import { createHash, randomBytes, randomUUID } from "node:crypto";

type Database = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, any>> }>;
};

// Tokens are stored the way Better Auth stores them.
const stored = (token: string) => createHash("sha256").update(token).digest("base64url");

const refused = () =>
  Response.json(
    { error: "invalid_grant", error_description: "invalid refresh token" },
    { status: 400, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } },
  );

/**
 * Renews a sign-in without replacing its refresh token.
 *
 * Better Auth replaces the refresh token on every renewal, and when an old one
 * is used again it deletes every token the person has for that app. A website
 * renews from many places at once: two tabs, two servers, or an answer that
 * never reached the browser. Each of those signed people out everywhere.
 *
 * An app with a client secret proves who it is on every renewal, so it may keep
 * the same refresh token (RFC 9700, section 4.14.2). Each renewal gives it a
 * new full lifetime. Apps without a secret still get a new token each time.
 *
 * Better Auth does all the checks. It is handed a stand-in for the real token,
 * so parallel renewals never meet.
 */
export async function renewGrant(
  database: Database,
  request: Request,
  handler: (request: Request) => Promise<Response>,
): Promise<Response> {
  if (!(request.headers.get("content-type") ?? "").startsWith("application/x-www-form-urlencoded"))
    return handler(request);
  const text = await request.text();
  const form = new URLSearchParams(text);
  const send = (body: string) => {
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    return handler(new Request(request.url, { method: "POST", headers, body }));
  };
  const token = form.get("refresh_token");
  if (form.get("grant_type") !== "refresh_token" || !token) return send(text);

  const found = await database.query(
    `select t.id, t.revoked, t."expiresAt"
       from "oauthRefreshToken" t
       join "oauthClient" c on c."clientId" = t."clientId"
      where t.token = $1
        and c.public is not true
        and c."clientSecret" is not null
        and c."tokenEndpointAuthMethod" <> 'none'`,
    [stored(token)],
  );
  const grant = found.rows[0];
  if (!grant) return send(text);
  // Better Auth would sign the person out on their other devices as well.
  if (grant.revoked || new Date(grant.expiresAt) <= new Date()) return refused();

  const standIn = { id: randomUUID(), token: randomBytes(32).toString("base64url") };
  await database.query(
    `insert into "oauthRefreshToken"
       (id, token, "clientId", "sessionId", "userId", "referenceId", "expiresAt", "createdAt", "authTime", scopes)
     select $1, $2, "clientId", "sessionId", "userId", "referenceId", "expiresAt", "createdAt", "authTime", scopes
       from "oauthRefreshToken" where id = $3`,
    [standIn.id, stored(standIn.token), grant.id],
  );
  try {
    form.set("refresh_token", standIn.token);
    const response = await send(form.toString());
    if (!response.ok) return response;
    const body = (await response.json()) as { refresh_token?: string };
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    const answer = (refresh_token?: string) =>
      Response.json({ ...body, refresh_token }, { status: response.status, headers });
    if (!body.refresh_token) return answer(token);

    // Move the new lifetime and the new access token to the token the app has.
    const made = (await database.query(
      `select id, "expiresAt" from "oauthRefreshToken" where token = $1`,
      [stored(body.refresh_token)],
    )).rows[0];
    const kept = made && (await database.query(
      `update "oauthRefreshToken" set "expiresAt" = $2 where id = $1 and revoked is null returning id`,
      [grant.id, made.expiresAt],
    )).rows[0];
    if (made && kept)
      await database.query(`update "oauthAccessToken" set "refreshId" = $1 where "refreshId" = $2`, [grant.id, made.id]);
    if (made) await database.query(`delete from "oauthRefreshToken" where id = $1`, [made.id]);
    // Revoked while it was being renewed, for example by signing out.
    return kept ? answer(token) : refused();
  } finally {
    await database.query(`delete from "oauthRefreshToken" where id = $1`, [standIn.id])
      .catch((error) => console.error("A stand-in refresh token was not deleted", error instanceof Error ? error.message : error));
  }
}
