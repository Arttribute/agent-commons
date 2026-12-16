import assert from "node:assert/strict";
import test from "node:test";
import { refreshSession } from "./auth-renewal.ts";
import { connectionIssue } from "./commons-session.ts";

const expired = {
  id: "local-user",
  role: "learner",
  accessToken: "old.access.token",
  refreshToken: "one-use",
  accessTokenExpiresAt: 1,
};
const identity = { id: "local", identityUserId: "usr_local" };
const session = { user: identity, expires: "2099-01-01" };

test("read-only requests do not consume rotating grants, overlapping browser sessions share only the exchange", async (t) => {
  const issuer = process.env.COMMONS_IDENTITY_ISSUER;
  process.env.COMMONS_IDENTITY_ISSUER = "https://identity.example.test/";
  t.after(() => {
    if (issuer) process.env.COMMONS_IDENTITY_ISSUER = issuer;
    else delete process.env.COMMONS_IDENTITY_ISSUER;
  });
  const exchange = t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      assert.equal(url, "https://identity.example.test/oauth2/token");
      const form = options.body as URLSearchParams;
      assert.equal(form.get("resource"), "commons-platform");
      const grant = form.get("refresh_token");
      if (grant === "retry")
        return new Response(null, {
          status: 429,
          headers: { "retry-after": "40" },
        });
      if (grant === "dead") return new Response(null, { status: 400 });
      return Response.json({
        access_token: "new.access.token",
        refresh_token: "next",
        expires_in: 900,
      });
    },
  );
  const fromServer = await refreshSession(expired, false);
  assert.equal(fromServer.accessTokenError, "RefreshRequired");
  assert.equal(exchange.mock.calls.length, 0);
  const [a, b] = await Promise.all([
    refreshSession(expired, true),
    refreshSession({ ...expired, role: "educator" }, true),
  ]);
  assert.equal(exchange.mock.calls.length, 1);
  assert.equal(a.role, "learner");
  assert.equal(b.role, "educator");
  assert.equal(a.refreshToken, "next");
  assert.equal(a.accessToken, "new.access.token");
  assert.equal((await refreshSession(a, true)).accessToken, b.accessToken);
  assert.equal(exchange.mock.calls.length, 1);
  const legacy = await refreshSession(
    {
      ...expired,
      refreshToken: "legacy",
      accessToken: "opaque",
      accessTokenExpiresAt: Date.now() + 900000,
    },
    true,
  );
  assert.equal(legacy.accessToken, "new.access.token");
  const busy = await refreshSession(
    { ...expired, refreshToken: "retry" },
    true,
  );
  assert.ok(busy.refreshRetryAt! > Date.now() + 30000);
  assert.equal(
    (await refreshSession(busy, true)).accessTokenError,
    "RefreshRateLimited",
  );
  const rejected = await refreshSession(
    { ...expired, refreshToken: "dead" },
    true,
  );
  assert.equal(
    (await refreshSession(rejected, true)).accessTokenError,
    "RefreshTokenRejected",
  );
  assert.equal(exchange.mock.calls.length, 4);
});
test("only a linked owner can delegate Copilot, transfers additionally require a healthy owner token", async () => {
  assert.equal(connectionIssue(null, false)?.status, 401);
  assert.equal(
    connectionIssue({ ...session, user: { id: "local" } }, false)?.status,
    401,
  );
  assert.equal(connectionIssue(session, false), undefined);
  assert.equal(connectionIssue(session, true)?.status, 401);
  assert.equal(
    connectionIssue({ ...session, accessToken: "valid" }, true),
    undefined,
  );
  assert.equal(
    connectionIssue(
      { ...session, accessTokenError: "RefreshRateLimited" },
      true,
    )?.status,
    503,
  );
  const reconnect = connectionIssue(
    { ...session, accessTokenError: "RefreshTokenRejected" },
    true,
  );
  assert.equal((await reconnect!.json()).code, "commons_reconnect");
});
