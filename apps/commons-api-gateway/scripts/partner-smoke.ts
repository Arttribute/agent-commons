import assert from "node:assert/strict";
import {
  authenticate,
  callerKey,
  verifyInternalSignature,
  signedPrincipalHeaders,
} from "../src/auth.js";
process.env.COMMONS_GATEWAY_NO_LISTEN = "true";
process.env.COMMONS_IDENTITY_PLATFORM_URL = "https://identity.invalid";
process.env.COMMONS_GATEWAY_INTERNAL_SECRET = "test-only";
process.env.AGENT_COMMONS_INTERNAL_URL = "https://runtime.invalid";
const { createGatewayApp, measured, partnerScope, requiredScope } = await import("../src/index.js");
const { describeError } = await import("../src/usage.js");
const app = createGatewayApp();
const object = "/v1/storage/objects/2123ab45-1212-4abc-b444-000000000000";
assert.equal(partnerScope("GET", "/v1/storage/objects"), "storage:read");
assert.equal(partnerScope("POST", "/v1/runtime/media"), "runtime:media");
assert.equal(partnerScope("GET", object.replace("storage/objects", "runtime/media")), "runtime:media");
assert.equal(partnerScope("GET", "/v1/runtime/media/bad"), undefined);
assert.equal(partnerScope("DELETE", object.replace("storage/objects", "runtime/media")), undefined);
const call = object.replace("storage/objects", "realtime/calls");
assert.equal(requiredScope("POST", "/v1/realtime/calls", true), "agents:run");
assert.equal(requiredScope("DELETE", call, true), "agents:run");
assert.equal(requiredScope("GET", call, true), "runtime:realtime");
assert.equal(requiredScope("POST", call + "/messages", true), "runtime:realtime");
assert.equal(requiredScope("POST", call + "/speech", true), "agents:run");
assert.equal(requiredScope("POST", call + "/speech"), "runtime:speech");
assert.equal(partnerScope("POST", call + "/speech"), "runtime:speech");
assert.equal(partnerScope("GET", call + "/speech"), undefined);
assert.equal(partnerScope("GET", "/v1/agents/tts/voices"), "agents:read");
assert.equal(partnerScope("POST", "/v1/agents/tts/voices"), undefined);
assert.equal(requiredScope("POST", "/v1/realtime/calls"), "runtime:realtime");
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
// A runtime key may also look after agents, from a closed list.
assert.equal(partnerScope("POST", "/v1/chat/completions"), "runtime:chat");
assert.equal(partnerScope("GET", "/v1/chat/completions"), undefined);
assert.equal(partnerScope("GET", "/v1/agents"), "agents:read");
assert.equal(partnerScope("POST", "/v1/agents"), "agents:create");
assert.equal(partnerScope("PUT", "/v1/agents/agt_1"), "agents:write");
assert.equal(partnerScope("DELETE", "/v1/agents/agt_1"), undefined);
assert.equal(partnerScope("POST", "/v1/agents/agt_1/trigger"), undefined);
assert.equal(partnerScope("GET", "/v1/agents/runs"), undefined);
assert.equal(partnerScope("GET", "/v1/agents/runs/active"), undefined);
assert.equal(partnerScope("GET", "/v1/agents/sessions/abc/chat"), undefined);
assert.equal(partnerScope("GET", "/v1/agents/agt_1/computer"), "compute:read");
assert.equal(partnerScope("POST", "/v1/agents/agt_1/computer/wake"), "compute:write");
assert.equal(partnerScope("POST", "/v1/agents/agt_1/computer/exec"), "compute:write");
assert.equal(partnerScope("POST", "/v1/agents/agt_1/computer/destroy"), undefined);
assert.equal(partnerScope("GET", "/v1/agents/agt_1/computer/wake"), undefined);

// Errors are described from our own response, in any of its shapes.
assert.deepEqual(describeError('{"error":{"type":"a","code":"b","message":"c"}}'), { errorType: "b", errorMessage: "c" });
assert.deepEqual(describeError('{"statusCode":400,"message":["x","y"],"error":"Bad Request"}'), { errorType: "Bad Request", errorMessage: "x" });
assert.deepEqual(describeError("<html>"), {});

const principal = {
  actorId: "usr_test",
  actorType: "user",
  projectId: "prj_demo",
  keyId: "key_demo",
  workspaceId: "wsp_test",
  scopes: ["runtime:transcribe", "agents:run"],
  credentialType: "project_api_key",
} as const;
let active = true;
let calls = 0;
let seen = 0;
const posts: { projectId: string; path: string; [field: string]: unknown }[][] = [];
let answer = () => Response.json({ ok: true });
let slow: Promise<void> | undefined;
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (String(input).endsWith("/introspect")) {
    calls++;
    if (JSON.parse(String(init?.body)).key.startsWith("csk_junk")) {
      await slow;
      return Response.json({ active: false });
    }
    await new Promise((resolve) => setTimeout(resolve, 8));
    return Response.json({ ...principal, active });
  }
  if (String(input).endsWith("/internal/usage")) {
    posts.push(JSON.parse(String(init?.body)).events);
    return Response.json({});
  }
  if (String(input).includes("/v1/models")) {
    assert(!new Headers(init?.headers).has("authorization"));
    return Response.json({ object: "list", data: [] });
  }
  const headers = new Headers(init?.headers);
  assert(!headers.has("x-initiator"));
  assert(!headers.has("cookie"));
  assert(!headers.has("x-commons-extra"));
  assert.equal(headers.get("x-commons-project-id"), "prj_demo");
  seen++;
  return answer();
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

  // A flood of made-up keys gets a small queue of its own.
  let finish = () => {};
  slow = new Promise((resolve) => (finish = resolve));
  const junk = Array.from({ length: 400 }, (_, i) =>
    authenticate("Bearer csk_junk_" + i).catch((error) => error.message),
  );
  assert.equal(
    (await authenticate("Bearer csk_test_local"))?.projectId,
    "prj_demo",
  );
  finish();
  const answers = await Promise.all(junk);
  assert.equal(answers.filter((answer) => answer === null).length, 128);
  assert.equal(await authenticate("Bearer csk_bad key"), null);

  // An app has a high ceiling, and its telemetry travels together.
  process.env.RATE_LIMIT_PER_MINUTE = "5";
  posts.length = 0;
  const { flushUsage } = await import("../src/usage.js");
  await flushUsage();
  // Refused requests are in the owner's logs too, with the reason and the key.
  const refusals = posts.flat().filter((event) => event.statusCode === 403);
  assert.equal(refusals.length, 6);
  assert.equal(refusals[0]!.keyId, "key_demo");
  assert.equal(refusals[0]!.errorType, "permission_error");
  posts.length = 0;

  // The reason for a failure is kept, and the caller still receives it all.
  answer = () => Response.json({ code: "insufficient_balance", message: "Add money" }, { status: 402 });
  const unpaid = await request("/v1/audio/transcriptions");
  assert.equal(unpaid.status, 402);
  assert.equal((await unpaid.json() as any).message, "Add money");
  // A stream is recorded when it ends, with its whole length and size.
  answer = () => new Response(new ReadableStream({
    async start(controller) {
      controller.enqueue(new TextEncoder().encode("one "));
      await new Promise((resolve) => setTimeout(resolve, 60));
      controller.enqueue(new TextEncoder().encode("two"));
      controller.close();
    },
  }), { headers: { "content-type": "text/event-stream" } });
  const streamed = await request("/v1/audio/transcriptions");
  assert.equal(await streamed.text(), "one two");
  answer = () => Response.json({ ok: true });
  await flushUsage();
  const [failed, stream] = posts.flat();
  assert.deepEqual([failed!.errorType, failed!.errorMessage], ["insufficient_balance", "Add money"]);
  assert.equal(stream!.responseBytes, 7);
  assert(Number(stream!.durationMs) >= 55 && Number(stream!.firstByteMs) < Number(stream!.durationMs));
  // Hanging up part way still counts, once, and stops the source.
  let stopped = 0;
  const counts: number[] = [];
  const partial = measured(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(4)); },
    cancel() { stopped++; },
  }), (bytes) => counts.push(bytes)).getReader();
  await partial.read();
  await partial.cancel();
  assert.equal(stopped, 1);
  assert.equal(counts.length, 1);
  assert(counts[0]! >= 4);
  posts.length = 0;

  // Prices and models are public. A missing key says where to get one.
  assert.equal((await app.request("/v1/models")).status, 200);
  assert.equal((await app.request("/v1/models/openai/gpt-5.5")).status, 200);
  const unknown = await app.request("/v1/agents");
  assert.equal(unknown.status, 401);
  assert.match(unknown.headers.get("www-authenticate") ?? "", /oauth-protected-resource/);
  const resource = await (await app.request("/.well-known/oauth-protected-resource")).json() as any;
  assert(resource.scopes_supported.includes("runtime:chat"));

  const many = await Promise.all(
    Array.from({ length: 300 }, () => request("/v1/audio/transcriptions")),
  );
  assert(many.every((response) => response.status === 200));
  await Promise.all(many.map((response) => response.text()));
  await flushUsage();
  assert.equal(posts.flat().length, 300);
  assert(posts.length <= 2);
  assert.equal(posts[0]![0]!.path, "/v1/audio/transcriptions");
  process.env.APP_RATE_LIMIT_PER_MINUTE = "5";
  const refused = await request("/v1/audio/transcriptions");
  assert.equal(refused.status, 429);
  assert(Number(refused.headers.get("retry-after")) > 0);
  delete process.env.APP_RATE_LIMIT_PER_MINUTE;
  assert.equal(partnerScope("GET", "/v1/project-usage"), "billing:read");
  assert.equal(partnerScope("POST", "/v1/project-usage"), undefined);
  for (const [method, path] of [["GET", ""], ["GET", "/zoe_1"], ["DELETE", "/zoe_1"], ["POST", "/zoe_1/credits"]] as const)
    assert.equal(partnerScope(method, "/v1/project-people" + path), "people:credits");
  for (const [method, path] of [["POST", ""], ["DELETE", ""], ["PUT", "/zoe_1"], ["GET", "/zoe_1/credits"], ["POST", "/a/b/credits"], ["GET", "/a%2Fb"]] as const)
    assert.equal(partnerScope(method, "/v1/project-people" + path), undefined);

  // Two people with older keys do not share one allowance.
  assert.notEqual(
    callerKey((await authenticate("Bearer sk-ac-one"))!),
    callerKey((await authenticate("Bearer sk-ac-two"))!),
  );

  console.log(
    "32 simultaneous lookups shared 1 request. Revocation, independent keys and path checks passed.",
  );
} finally {
  globalThis.fetch = real;
}
