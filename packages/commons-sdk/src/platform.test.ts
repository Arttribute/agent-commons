import { CommonsClient, CommonsError } from "./client";

const answer = (body: unknown, status = 200) =>
  jest.fn(async (..._: any[]) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const client = (fetch: any) =>
  new CommonsClient({ apiKey: "csk_test", identityToken: "session", identityUrl: "https://id.test", baseUrl: "https://api.test", fetch });
const called = (fetch: jest.Mock) => {
  const [url, init] = fetch.mock.calls[fetch.mock.calls.length - 1];
  return { url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers.Authorization };
};

describe("workspaces, logs and statistics", () => {
  it("signs these calls as the person, never with the project key", async () => {
    const fetch = answer({ data: [] });
    await client(fetch).developer.listWorkspaces();
    expect(called(fetch)).toEqual({ url: "https://id.test/api/platform/workspaces", method: "GET", body: undefined, auth: "Bearer session" });
  });
  it.each([
    ["invite", (c: CommonsClient) => c.developer.invite("wsp_1", { email: "a@b.co", role: "viewer" }), "POST", "/api/platform/workspaces/wsp_1/invites", { email: "a@b.co", role: "viewer" }],
    ["setRole", (c: CommonsClient) => c.developer.setRole("wsp_1", "usr_2", "admin"), "PATCH", "/api/platform/workspaces/wsp_1/members/usr_2", { role: "admin" }],
    ["archive", (c: CommonsClient) => c.developer.updateProject("prj_1", { status: "archived" }), "PATCH", "/api/platform/projects/prj_1", { status: "archived" }],
    ["rotate", (c: CommonsClient) => c.developer.rotateApiKey("key_1", 0), "POST", "/api/platform/api-keys/key_1/rotate", { graceHours: 0 }],
    ["accept", (c: CommonsClient) => c.developer.acceptInvite({ token: "inv_x" }), "POST", "/api/platform/invites/accept", { token: "inv_x" }],
    ["stats", (c: CommonsClient) => c.developer.stats("prj_1", "7d"), "GET", "/api/platform/projects/prj_1/stats?range=7d", undefined],
    ["log", (c: CommonsClient) => c.developer.log("prj_1", "req_a/b"), "GET", "/api/platform/projects/prj_1/logs/req_a%2Fb", undefined],
  ])("%s", async (_, run, method, path, body) => {
    const fetch = answer({ data: {} });
    await run(client(fetch));
    expect(called(fetch)).toMatchObject({ url: "https://id.test" + path, method, body });
  });
  it("leaves empty filters out of the address", async () => {
    const fetch = answer({ data: { requests: [], next: null } });
    await client(fetch).developer.logs("prj_1", { status: "error", q: "", limit: 5 });
    expect(called(fetch).url).toBe("https://id.test/api/platform/projects/prj_1/logs?status=error&limit=5");
  });
  it("keeps a person's keys only when asked", async () => {
    const fetch = answer(null, 204);
    await client(fetch).developer.removeMember("wsp_1", "usr_2");
    expect(called(fetch).url).toBe("https://id.test/api/platform/workspaces/wsp_1/members/usr_2");
    await client(fetch).developer.removeMember("wsp_1", "usr_2", { keepKeys: true });
    expect(called(fetch).url).toMatch(/\?keepKeys=true$/);
  });
  it("carries the reason for a refusal", async () => {
    const refused = client(answer({ error: "You do not have permission to do this.", code: "forbidden" }, 403)).developer.closeWorkspace("wsp_1");
    await expect(refused).rejects.toBeInstanceOf(CommonsError);
    await expect(refused).rejects.toMatchObject({ status: 403, message: "You do not have permission to do this." });
  });
});

describe("direct model calls", () => {
  const stream = (...parts: string[]) => jest.fn(async (..._: any[]) => new Response(new ReadableStream({
    start(controller) { for (const part of parts) controller.enqueue(new TextEncoder().encode(part)); controller.close(); },
  })));
  const request = { model: "gpt-5.4-mini", messages: [{ role: "user" as const, content: "Hi" }] };

  it("sends the request with the project key", async () => {
    const fetch = answer({ choices: [] });
    await client(fetch).chat.complete(request);
    expect(called(fetch)).toEqual({ url: "https://api.test/v1/chat/completions", method: "POST", body: request, auth: "Bearer csk_test" });
  });
  it("reads chunks however the network splits them", async () => {
    const fetch = stream('data: {"choices":[{"delta":{"content":"He', 'llo"}}]}\n', '\ndata: {"choices":[],"usage":{"total_tokens":3}}\n\ndata: [DONE]\n\n', "data: {}\n\n");
    const seen = [];
    for await (const chunk of client(fetch).chat.completeStream(request)) seen.push(chunk);
    expect(seen).toEqual([{ choices: [{ delta: { content: "Hello" } }] }, { choices: [], usage: { total_tokens: 3 } }]);
    expect(called(fetch).body).toMatchObject({ stream: true, stream_options: { include_usage: true } });
  });
  it("throws when the answer fails part way", async () => {
    const fetch = stream('data: {"choices":[]}\n\n', 'data: {"error":{"message":"The model stopped.","code":"provider_error"}}\n\n');
    const read = async () => { for await (const _ of client(fetch).chat.completeStream(request)); };
    await expect(read()).rejects.toMatchObject({ message: "The model stopped.", code: "provider_error" });
  });
  it("reads the public catalogue", async () => {
    const fetch = answer({ data: { models: [] } });
    await client(fetch).models.catalog();
    expect(called(fetch).url).toBe("https://api.test/v1/catalog");
  });
});
