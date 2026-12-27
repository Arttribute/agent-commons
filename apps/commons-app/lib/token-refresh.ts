// A failed refresh must not be retried by every request that follows: a studio
// view fires a dozen API calls, middleware and the route both run the jwt
// callback, and Commons Identity rate limits its token endpoint. Retrying a
// dead grant on each of them used up that limit for everyone else.
export const REFRESH_RETRY_MS = 30_000;
/** Renew this long before the access token ends, so a slow or failed try goes unnoticed. */
export const REFRESH_AHEAD_MS = 2 * 60_000;
/** Requests that left with the old cookie still find the new access token here. */
export const SHARE_MS = 10_000;

type RefreshState = {
  accessTokenError?: string;
  refreshRetryAt?: number;
  accessTokenExpiresAt?: number;
};

export function refreshDue(token: RefreshState, now = Date.now()) {
  return Boolean(token.accessTokenExpiresAt && now >= Number(token.accessTokenExpiresAt) - REFRESH_AHEAD_MS);
}

/** Whether this token must not attempt a refresh right now. */
export function refreshBlocked(token: RefreshState, now = Date.now()) {
  if (token.accessTokenError === "RefreshTokenRejected") return true;
  return Boolean(token.refreshRetryAt && now < Number(token.refreshRetryAt));
}

/** Only a new sign-in helps. Any other error is worth another try in a moment. */
export const signedOut = (session?: { accessToken?: string; accessTokenError?: string } | null) =>
  !session?.accessToken || session.accessTokenError === "RefreshTokenRejected";

/** What a refresh changes on the token after it fails. */
export function refreshFailure(
  token: RefreshState,
  response?: Response | null,
  now = Date.now(),
): RefreshState {
  // invalid_grant / invalid_client: the grant is gone, and only a new sign-in
  // restores the user token. Signed-in requests keep working on the app's
  // service credential meanwhile.
  if (response?.status === 400 || response?.status === 401) {
    return { accessTokenError: "RefreshTokenRejected", refreshRetryAt: undefined };
  }
  const retryAfter = Number(
    response?.headers.get("retry-after") ?? response?.headers.get("x-retry-after"),
  );
  const works = Number(token.accessTokenExpiresAt ?? 0) > now;
  return {
    accessTokenError: works
      ? undefined
      : response?.status === 429 ? "RefreshRateLimited" : "RefreshAccessTokenError",
    refreshRetryAt:
      now +
      (Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : REFRESH_RETRY_MS),
  };
}

/** Lets requests that need the same renewal at about the same time share one. */
export function shareRenewals<T>(now = Date.now) {
  const recent = new Map<string, { until: number; result: Promise<T> }>();
  return (key: string, ask: () => Promise<T>) => {
    for (const [old, { until }] of recent) if (until <= now()) recent.delete(old);
    const known = recent.get(key);
    if (known) return known.result;
    const result = ask();
    const entry = { until: Infinity, result };
    recent.set(key, entry);
    void result.finally(() => { entry.until = now() + SHARE_MS; }).catch(() => undefined);
    return result;
  };
}
