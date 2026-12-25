import assert from "node:assert/strict";
import {
  authenticate,
  verifyInternalSignature,
  signedPrincipalHeaders,
} from "../src/auth.js";
process.env.COMMONS_GATEWAY_NO_LISTEN = "true";
process.env.COMMONS_IDENTITY_PLATFORM_URL = "https://identity.invalid";
process.env.COMMONS_GATEWAY_INTERNAL_SECRET = "test-only";
process.env.AGENT_COMMONS_INTERNAL_URL = "https://runtime.invalid";
const { createGatewayApp, partnerScope } = await import("../src/index.js");
const app = createGatewayApp();
const object = "/v1/storage/objects/2123ab45-1212-4abc-b444-000000000000";
assert.equal(partnerScope("GET", "/v1/storage/objects"), "storage:read");
assert.equal(partnerScope("POST", "/v1/runtime/media"), "runtime:media");
assert.equal(partnerScope("GET", object.replace("storage/objects", "runtime/media")), "runtime:media");
assert.equal(partnerScope("GET", "/v1/runtime/media/bad"), undefined);
assert.equal(partnerScope("DELETE", object.replace("storage/objects", "runtime/media")), undefined);
const call = object.replace("storage/objects", "realtime/calls");
assert.equal(partnerScope("POST", "/v1/realtime/calls"), "runtime:realtime");
assert.equal(partnerScope("GET", "/v1/realtime/calls"), undefined);
assert.equal(partnerScope("GET", call), "runtime:realtime");
assert.equal(partnerScope("DELETE", call), "runtime:realtime");
assert.equal(partnerScope("POST", call), undefined);
assert.equal(partnerScope("POST", call + "/messages"), "runtime:realtime");
assert.equal(partnerScope("DELETE", call + "/messages"), undefined);
assert.equal(partnerScope("GET", object), "storage:read");
assert.equal(partnerScope("POST", object), "storage:write");
assert.equal(partnerScope("DELETE", object), "storage:delete");
assert.equal(partnerScope("DELETE", "/v1/storage/objects"), undefined);
assert.equal(partnerScope("PUT", object), undefined);
assert.equal(partnerScope("GET", object + "/files"), undefined);
const principal = {
  actorId: "usr_test",
  actorType: "user",
  projectId: "prj_demo",
  workspaceId: "wsp_test",
  scopes: ["runtime:transcribe", "agents:run"],
  credentialType: "project_api_key",
} as const;
let active = true;
let calls = 0;
let seen = 0;
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (String(input).endsWith("/introspect")) {
    calls++;
    await new Promise((resolve) => setTimeout(resolve, 8));
    return Response.json({ ...principal, active });
  }
  if (String(input).endsWith("/internal/usage")) return Response.json({});
  const headers = new Headers(init?.headers);
  assert(!headers.has("x-initiator"));
  assert(!headers.has("cookie"));
  assert(!headers.has("x-commons-extra"));
  assert.equal(headers.get("x-commons-project-id"), "prj_demo");
  seen++;
  return Response.json({ ok: true });
};
try {
  await Promise.all(
    Array.from({ length: 32 }, () => authenticate("Bearer csk_test_local")),
  );
  assert.equal(calls, 1);
  active = false;
  assert.equal(await authenticate("Bearer csk_test_local"), null);
  assert.equal(calls, 2);
  active = true;
  await Promise.all(
    ["a", "b"].map((k) => authenticate("Bearer csk_test_" + k)),
  );
  assert.equal(calls, 4);
  const request = (path: string) =>
    app.request(path, {
      method: "POST",
      headers: {
        authorization: "Bearer csk_test_local",
        cookie: "no",
        "x-initiator": "no",
        "x-commons-extra": "no",
      },
    });
  for (const path of [
    object,
    "/v1/runtime/speech",
    "/v1/compute/run",
    "/v1/distribution/offers",
    "/v1/tools",
    "/v1/agents/run/other",
  ]) {
    assert.equal((await request(path)).status, 403);
  }
  assert.equal(seen, 0);
  assert.equal((await request("/v1/audio/transcriptions")).status, 200);
  assert.equal(seen, 1);
  const headers = new Headers(
    signedPrincipalHeaders(
      { ...principal, scopes: [...principal.scopes] },
      "POST",
      "/v1/agents/run",
      "demo",
    ),
  );
  assert(verifyInternalSignature(headers, "POST", "/v1/agents/run"));
  headers.set("x-commons-timestamp", "invalid");
  assert(!verifyInternalSignature(headers, "POST", "/v1/agents/run"));
  console.log(
    "32 simultaneous lookups shared 1 request. Revocation, independent keys and path checks passed.",
  );
} finally {
  globalThis.fetch = real;
}
