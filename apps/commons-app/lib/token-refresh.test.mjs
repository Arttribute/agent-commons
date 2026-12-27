import assert from "node:assert/strict";
import test from "node:test";
import {
  REFRESH_AHEAD_MS, REFRESH_RETRY_MS, SHARE_MS,
  refreshBlocked, refreshDue, refreshFailure, shareRenewals, signedOut,
} from "./token-refresh.ts";

const now = 1_000_000;

test("a rejected grant is never retried, so a dead session stops calling identity", () => {
  const token = refreshFailure({ accessTokenExpiresAt: now + 60_000 }, new Response("", { status: 400 }), now);
  assert.equal(token.accessTokenError, "RefreshTokenRejected");
  assert.equal(refreshBlocked(token, now + 24 * 60 * 60 * 1000), true);
  assert.equal(signedOut({ accessToken: "a", ...token }), true);
});

test("a rate-limited refresh waits for identity's retry hint", () => {
  const response = new Response("", { status: 429, headers: { "x-retry-after": "42" } });
  const token = refreshFailure({}, response, now);
  assert.equal(token.accessTokenError, "RefreshRateLimited");
  assert.equal(refreshBlocked(token, now + 41_000), true);
  assert.equal(refreshBlocked(token, now + 42_001), false);
});

test("network and server failures back off before the next attempt", () => {
  const token = refreshFailure({}, undefined, now);
  assert.equal(token.accessTokenError, "RefreshAccessTokenError");
  assert.equal(refreshBlocked(token, now + REFRESH_RETRY_MS - 1), true);
  assert.equal(refreshBlocked(token, now + REFRESH_RETRY_MS + 1), false);
  assert.equal(signedOut({ accessToken: "a", ...token }), false);
});

test("a failed try goes unnoticed while the access token still works", () => {
  const token = { accessTokenExpiresAt: now + REFRESH_AHEAD_MS };
  assert.equal(refreshDue(token, now - 1), false);
  assert.equal(refreshDue(token, now), true);
  const failed = refreshFailure(token, new Response("", { status: 503 }), now);
  assert.equal(failed.accessTokenError, undefined);
  assert.equal(failed.refreshRetryAt, now + REFRESH_RETRY_MS);
});

test("a healthy token is free to refresh", () => {
  assert.equal(refreshBlocked({}, now), false);
  assert.equal(signedOut({ accessToken: "a" }), false);
  assert.equal(signedOut(null), true);
});

test("requests that need the same renewal share it, and a later one asks again", async () => {
  let time = now, asked = 0;
  const share = shareRenewals(() => time);
  const ask = async () => ++asked;
  assert.deepEqual(await Promise.all([share("a", ask), share("a", ask), share("b", ask)]), [1, 1, 2]);
  time += SHARE_MS - 1;
  assert.equal(await share("a", ask), 1);
  time += 1;
  assert.equal(await share("a", ask), 3);
});
