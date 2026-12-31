import test from "node:test";
import assert from "node:assert/strict";
import { validHandoff, providerProfiles, signInProvider } from "./provider-sign-in.ts";

const site = "https://staging.agentcommons.io";
test("sign-in requires the right issuer, audience, permission and PKCE", () => {
  for (const [key, profile] of Object.entries(providerProfiles)) {
    const url = new URL(profile.authorize);
    const base = site + "/api/connections/" + key;
    url.search = new URLSearchParams({
      client_id: (key === "otter" || key === "tldv") ? "test-client" : base + "/client",
      redirect_uri: base + "/callback", scope: profile.scope, response_type: "code",
      state: "s".repeat(43), code_challenge: "c".repeat(43), code_challenge_method: "S256",
    }).toString();
    assert.equal(validHandoff(key, site, url.href), true, key);
    assert.equal(validHandoff(key, site, url.href + "&scope=write"), false);
    assert.equal(validHandoff(key, site, url.href + "#extra"), false);
    assert.equal(validHandoff(key, site, url.href.replace(url.host, "other.test")), false);
    assert.equal(validHandoff(key, site.replace("staging", "www"), url.href), false);
    for (const field of ["scope", "redirect_uri", "response_type", "state", "code_challenge_method", "code_challenge"]) {
      const invalid = new URL(url);
      invalid.searchParams.set(field, "unexpected");
      assert.equal(validHandoff(key, site, invalid.href), false, field);
    }
  }
});

test("keeps unrelated manual providers and the Recall flow separate", () => {
  assert.equal(signInProvider({ connectionType: "meeting-api", meetingProvider: "recall" }), undefined);
  assert.equal(signInProvider({ credential: "linear", url: "https://other.test" }), undefined);
  assert.equal(signInProvider({ credential: "linear", url: "https://mcp.linear.app/mcp" }), "linear");
});
