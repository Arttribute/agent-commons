type AuthToken = {
  [key: string]: unknown;
  accessToken?: string;
  refreshToken?: string;
  accessTokenExpiresAt?: number;
  accessTokenError?: string;
  refreshRetryAt?: number;
};

// A failed refresh must not be retried by every request that follows: each
// page fires several API calls, and Commons Identity rate limits its token
// endpoint. Retrying a dead grant on each of them used up that limit for
// everyone else.
export const REFRESH_RETRY_MS = 30_000;

function refreshFailure(response?: Response) {
  // invalid_grant / invalid_client: only a new sign-in restores the token.
  if (response?.status === 400 || response?.status === 401) {
    return {
      accessTokenError: "RefreshTokenRejected",
      refreshRetryAt: undefined,
    };
  }
  const retryAfter = Number(
    response?.headers.get("retry-after") ??
      response?.headers.get("x-retry-after"),
  );
  return {
    accessTokenError:
      response?.status === 429
        ? "RefreshRateLimited"
        : "RefreshAccessTokenError",
    refreshRetryAt:
      Date.now() +
      (Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : REFRESH_RETRY_MS),
  };
}

// Keep the result of a concurrent exchange briefly, keyed by its *grant*.
// Only credentials are shared. Each caller keeps its own profile and role.
type Renewal = Pick<
  AuthToken,
  | "accessToken"
  | "refreshToken"
  | "accessTokenExpiresAt"
  | "accessTokenError"
  | "refreshRetryAt"
>;
const pending = new Map<string, Promise<Renewal>>();

async function exchange(issuer: string, grant: string): Promise<Renewal> {
  try {
    const response = await fetch(`${issuer.replace(/\/$/, "")}/oauth2/token`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: grant,
        resource: "commons-platform",
        client_id: process.env.COMMONS_IDENTITY_CLIENT_ID ?? "",
        ...(process.env.COMMONS_IDENTITY_CLIENT_SECRET
          ? { client_secret: process.env.COMMONS_IDENTITY_CLIENT_SECRET }
          : {}),
      }),
    });
    if (!response.ok) return refreshFailure(response);
    const refreshed = (await response.json()) as {
      access_token: string;
      expires_in?: number;
      refresh_token?: string;
    };
    if (
      typeof refreshed.access_token !== "string" ||
      refreshed.access_token.split(".").length !== 3
    )
      return refreshFailure();
    return {
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token || grant,
      accessTokenExpiresAt: Date.now() + (refreshed.expires_in || 900) * 1000,
      accessTokenError: undefined,
      refreshRetryAt: undefined,
    };
  } catch {
    return refreshFailure();
  }
}

export async function refreshSession(
  token: AuthToken,
  canPersist: boolean,
): Promise<AuthToken> {
  const issuer = process.env.COMMONS_IDENTITY_ISSUER;
  if (
    !issuer ||
    !token.accessToken ||
    token.accessTokenError === "RefreshTokenRejected"
  )
    return token;
  if (token.refreshRetryAt && Date.now() < Number(token.refreshRetryAt))
    return token;
  // Old sessions could receive an opaque OAuth token because the exchange
  // omitted the platform resource. Replace it once with an audience-bound JWT.
  const opaque = String(token.accessToken).split(".").length !== 3;
  const remaining = Number(token.accessTokenExpiresAt ?? 0) - Date.now();
  if (!opaque && remaining > 60_000 && !token.accessTokenError) return token;
  if (!token.refreshToken || !canPersist) {
    if (!opaque && remaining > 0) return token;
    return {
      ...token,
      accessTokenError: token.refreshToken
        ? "RefreshRequired"
        : "RefreshTokenRejected",
    };
  }
  const grant = token.refreshToken;
  let renewal = pending.get(grant);
  if (!renewal) {
    renewal = exchange(issuer, grant);
    pending.set(grant, renewal);
    void renewal.finally(() =>
      setTimeout(() => pending.delete(grant), 10_000).unref(),
    );
  }
  return { ...token, ...(await renewal) };
}
