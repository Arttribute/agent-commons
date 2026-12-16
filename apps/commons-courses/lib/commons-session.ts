import type { Session } from "next-auth";

// The agent uses a server credential delegated to an authenticated owner.
// Files, media and Arcade always require that owner's own current grant.
export function connectionIssue(session: Session | null, needsToken: boolean) {
  if (!session?.user.id || !session.user.identityUserId)
    return reconnect(
      session?.user.id
        ? "Link your Commons account to continue."
        : "Sign in to Commons to continue.",
    );
  if (!needsToken) return;
  if (
    session.accessTokenError &&
    session.accessTokenError !== "RefreshTokenRejected"
  )
    return Response.json(
      {
        error:
          session.accessTokenError === "RefreshRateLimited"
            ? "Commons is busy. Wait a moment before trying again."
            : "Commons couldn’t renew your session yet. Please try again shortly.",
      },
      { status: 503 },
    );
  if (!session.accessToken || session.accessTokenError) return reconnect();
}
export function reconnect(
  error = "Reconnect your Commons account to continue.",
) {
  return Response.json(
    { error, code: "commons_reconnect" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
