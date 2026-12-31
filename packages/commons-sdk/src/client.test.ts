import { CommonsClient, CommonsError } from "./client";

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeFetch(body: unknown, status = 200) {
  return jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: { get: jest.fn().mockReturnValue("application/json") },
    json: jest.fn().mockResolvedValue(body),
    text: jest.fn().mockResolvedValue(typeof body === "string" ? body : ""),
    body: null,
  });
}

function makeClient(fetch: jest.Mock) {
  return new CommonsClient({
    baseUrl: "http://api.test",
    apiKey: "test-key",
    fetch: fetch as any,
  });
}

// ── CommonsClient construction ─────────────────────────────────────────────────

describe("CommonsClient", () => {
  it("creates an image from a description without a source object", async () => {
    const id = "2123ab45-1212-4abc-b444-000000000000";
    const fetch = makeFetch({ data: { id, status: "working" } });
    const body = { id, prompt: "A golden lion", model: "seedream-flash", maxCostUsd: 0.10 } as const;
    await makeClient(fetch).runtime.createMedia(body);
    expect(fetch.mock.calls[0][0]).toEqual("http://api.test/v1/runtime/media");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(body);
  });
  it("uses scoped object paths and preserves binary media", async () => {
    const id = "2123ab45-1212-4abc-b444-000000000000";
    const fetch = makeFetch({ data: { id } });
    const client = makeClient(fetch);
    const file = new Blob([new Uint8Array([0, 255, 8])], { type: "image/png" });
    await client.storage.upload(id, file);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/storage/objects/" + id);
    expect(options.headers["Content-Type"]).toBeUndefined();
    expect(options.headers.Authorization).toBe("Bearer test-key");
    expect(options.body.get("file").type).toBe(file.type);
    fetch.mockResolvedValueOnce(new Response(file));
    expect(await (await client.storage.download(id)).arrayBuffer()).toEqual(await file.arrayBuffer());
    expect(() => client.storage.remove("../other")).toThrow();
    await client.storage.remove(id);
    expect(fetch.mock.calls[2][1].method).toEqual("DELETE");
    await client.storage.list();
    expect(fetch.mock.calls[3][0]).toBe("http://api.test/v1/storage/objects");
  });
  describe("when Agent Commons is busy", () => {
    const busy = (code: string, retryAfter = 0.01, status = 429) =>
      Response.json({ code, message: "Busy", retryAfter }, { status });
    const answer = () =>
      new Response(
        'data: {"type":"done","content":"Hi","usage":{"inputTokens":1,"outputTokens":1},"metadata":{"execution":"isolated-text","complete":true,"model":{"modelId":"m"}}}\n\n',
      );
    const read = async (client: CommonsClient, signal?: AbortSignal) => {
      const events = [];
      for await (const event of client.chat.stream({ agentId: "a", content: "Hi", signal })) events.push(event);
      return events;
    };
    it("waits as asked and sends the same call again", async () => {
      const fetch = jest.fn()
        .mockResolvedValueOnce(busy("app_busy"))
        .mockResolvedValueOnce(busy("overloaded", 0.01, 503))
        .mockResolvedValueOnce(answer());
      expect(await read(makeClient(fetch))).toHaveLength(1);
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(fetch.mock.calls[2][1].body).toBe(fetch.mock.calls[0][1].body);
    });
    it("reports the reason once waiting would take too long", async () => {
      const fetch = jest.fn().mockImplementation(async () => busy("app_rate_limit", 40));
      await expect(read(makeClient(fetch))).rejects.toMatchObject({
        status: 429, code: "app_rate_limit", retryAfter: 40, busy: true, message: "Busy",
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    it("never repeats a call that may have started, or one that needs money", async () => {
      for (const response of [
        () => busy("insufficient_balance", 0.01, 402),
        () => Response.json({ message: "Partner model unavailable" }, { status: 503 }),
        () => Response.json({ message: "Too many" }, { status: 429 }),
      ]) {
        const fetch = jest.fn().mockImplementation(async () => response());
        await expect(read(makeClient(fetch))).rejects.toMatchObject({ busy: false });
        expect(fetch).toHaveBeenCalledTimes(1);
      }
    });
    it("reads the gateway's errors and its Retry-After header", async () => {
      const fetch = jest.fn().mockImplementation(async () =>
        Response.json({ error: { code: "gateway_rate_limit", message: "Slow down" } }, { status: 429, headers: { "retry-after": "30" } }));
      await expect(makeClient(fetch).runtime.speech({} as never)).rejects.toMatchObject({
        code: "gateway_rate_limit", retryAfter: 30, message: "Slow down",
      });
    });
    it("stops waiting when the caller gives up", async () => {
      const fetch = jest.fn().mockImplementation(async () => busy("user_busy", 5));
      const stop = new AbortController();
      const reading = read(makeClient(fetch), stop.signal);
      setTimeout(() => stop.abort(new Error("left")), 20);
      await expect(reading).rejects.toThrow("left");
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });
  it("tells people apart without letting a name through", async () => {
    const fetch = makeFetch({ data: {} });
    const client = makeClient(fetch);
    await client.forUser("c_81f2").billing.usage({ from: "2026-12-01T00:00:00Z" });
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/project-usage?from=2026-12-01T00%3A00%3A00Z");
    expect(fetch.mock.calls[0][1].headers["commons-end-user"]).toBe("c_81f2");
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer test-key");
    await client.billing.usage();
    expect(fetch.mock.calls[1][1].headers["commons-end-user"]).toBeUndefined();
    expect(() => client.forUser("zoe@example.com")).toThrow("endUser");
  });
  it.each(["gpt-transcribe", "gpt-4o-transcribe"] as const)("passes %s in the multipart body", async (model) => {
    const fetch = makeFetch({ data: { text: "example" } });
    const client = makeClient(fetch);
    await client.audio.transcribe(
      { name: "speech.webm", data: new Blob(["sample"]) },
      { model, durationMs: 1000 },
    );
    expect(fetch.mock.calls[0][1].body.get("model")).toEqual(model);
  });
  it("strips trailing slash from baseUrl", async () => {
    const fetch = makeFetch({ data: [] });
    const client = new CommonsClient({
      baseUrl: "http://api.test/",
      apiKey: "k",
      fetch: fetch as any,
    });
    await client.agents.list();
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/agents");
  });

  it("sends Authorization and Content-Type headers", async () => {
    const fetch = makeFetch({ data: [] });
    const client = makeClient(fetch);
    await client.agents.list();
    const headers = fetch.mock.calls[0][1].headers;
    expect(headers["Authorization"]).toBe("Bearer test-key");
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("sends x-initiator header when configured", async () => {
    const fetch = makeFetch({ data: [] });
    const client = new CommonsClient({
      baseUrl: "http://api.test",
      initiator: "user-1",
      fetch: fetch as any,
    });
    await client.agents.list();
    expect(fetch.mock.calls[0][1].headers["x-initiator"]).toBe("user-1");
  });

  it("throws CommonsError on non-ok response", async () => {
    const fetch = makeFetch({ message: "Not found" }, 404);
    const client = makeClient(fetch);
    await expect(client.agents.get("missing")).rejects.toBeInstanceOf(
      CommonsError,
    );
    await expect(client.agents.get("missing")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("accepts successful 204 responses without parsing JSON", async () => {
    const fetch = makeFetch(undefined, 204);
    await expect(
      makeClient(fetch).request("DELETE", "/v1/example"),
    ).resolves.toBeUndefined();
  });
});

// ── agents ────────────────────────────────────────────────────────────────────

describe("client.agents", () => {
  const agent = {
    agentId: "a1",
    name: "Test Agent",
    modelProvider: "openai",
    modelId: "gpt-4o",
    createdAt: "",
  };

  it("list — GET /v1/agents", async () => {
    const fetch = makeFetch({ data: [agent] });
    const { data } = await makeClient(fetch).agents.list();
    expect(fetch).toHaveBeenCalledWith(
      "http://api.test/v1/agents",
      expect.objectContaining({ method: "GET" }),
    );
    expect(data).toHaveLength(1);
    expect(data[0].agentId).toBe("a1");
  });

  it("list with owner — GET /v1/agents?owner=…", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).agents.list("user-1");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents?owner=user-1",
    );
  });

  it("get — GET /v1/agents/:id", async () => {
    const fetch = makeFetch({ data: agent });
    const { data } = await makeClient(fetch).agents.get("a1");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/agents/a1");
    expect(data.agentId).toBe("a1");
  });

  it("create — POST /v1/agents with body", async () => {
    const fetch = makeFetch({ data: agent });
    await makeClient(fetch).agents.create({ name: "New Agent" });
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/agents");
    expect(opts.method).toBe("POST");
    expect(JSON.parse(opts.body)).toMatchObject({ name: "New Agent" });
  });

  it("update — PUT /v1/agents/:id", async () => {
    const fetch = makeFetch({ data: agent });
    await makeClient(fetch).agents.update("a1", { name: "Renamed" });
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/agents/a1");
    expect(opts.method).toBe("PUT");
  });

  it("generateImage — POSTs a deterministic image request to the owned agent asset endpoint", async () => {
    const fetch = makeFetch({
      data: [
        {
          fileId: "file-1",
          name: "world.png",
          prompt: "A world",
          model: "gpt-image-2.6-flare",
        },
      ],
    });
    const { data } = await makeClient(fetch).agents.generateImage("agent/a", {
      prompt: "A world",
      n: 1,
      size: "1536x1024",
      quality: "high",
      operationId: "experience-1-world",
    });
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/agents/agent%2Fa/assets/images");
    expect(opts.method).toBe("POST");
    expect(JSON.parse(opts.body)).toEqual({
      prompt: "A world",
      n: 1,
      size: "1536x1024",
      quality: "high",
      operationId: "experience-1-world",
    });
    expect(data[0].fileId).toBe("file-1");
  });

  it("submitCliToolResult — POSTs the result with client authorization", async () => {
    const fetch = makeFetch({ data: { accepted: true } });
    await makeClient(fetch).agents.submitCliToolResult(
      "request-1",
      '{"ok":true}',
    );
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/agents/cli-tool-result");
    expect(opts.method).toBe("POST");
    expect(opts.headers.Authorization).toBe("Bearer test-key");
    expect(JSON.parse(opts.body)).toEqual({
      requestId: "request-1",
      result: '{"ok":true}',
    });
  });
});

// ── persistent computer ──────────────────────────────────────────────────────

describe("client.agents persistent computer", () => {
  const computer = {
    computerId: "c1",
    agentId: "a1",
    enabled: true,
    persistence: "persistent",
    desiredState: "running",
    status: "running",
    resourceProfile: "standard",
    resourceMode: "elastic",
    resources: { vcpu: 2, memoryGiB: 4, storageGiB: 20 },
    createdAt: "",
    updatedAt: "",
  };

  it("computer config — GET and PUT /v1/agents/:id/computer/config", async () => {
    const getFetch = makeFetch({ data: { agentId: "a1", enabled: false } });
    await makeClient(getFetch).agents.getComputerConfig("a1");
    expect(getFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer/config",
    );
    expect(getFetch.mock.calls[0][1].method).toBe("GET");

    const putFetch = makeFetch({ data: { agentId: "a1", enabled: true } });
    await makeClient(putFetch).agents.updateComputerConfig("a1", {
      enabled: true,
      resourceProfile: "standard",
    });
    expect(putFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer/config",
    );
    expect(putFetch.mock.calls[0][1].method).toBe("PUT");
    expect(JSON.parse(putFetch.mock.calls[0][1].body)).toEqual({
      enabled: true,
      resourceProfile: "standard",
    });
  });

  it("getComputer — GET /v1/agents/:id/computer", async () => {
    const fetch = makeFetch({ data: computer });
    await makeClient(fetch).agents.getComputer("a1");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer",
    );
    expect(fetch.mock.calls[0][1].method).toBe("GET");
  });

  it.each([
    ["wakeComputer", "wake"],
    ["sleepComputer", "sleep"],
    ["restartComputer", "restart"],
  ] as const)(
    "%s — POST /v1/agents/:id/computer/%s",
    async (method, action) => {
      const fetch = makeFetch({ data: computer });
      await makeClient(fetch).agents[method]("a1", { reason: "test" });
      const [url, opts] = fetch.mock.calls[0];
      expect(url).toBe(`http://api.test/v1/agents/a1/computer/${action}`);
      expect(opts.method).toBe("POST");
      expect(JSON.parse(opts.body)).toEqual({ reason: "test" });
    },
  );

  it("resizeComputer — POST /v1/agents/:id/computer/resize", async () => {
    const fetch = makeFetch({ data: computer });
    await makeClient(fetch).agents.resizeComputer("a1", {
      resourceProfile: "performance",
    });
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/agents/a1/computer/resize");
    expect(opts.method).toBe("POST");
    expect(JSON.parse(opts.body)).toEqual({ resourceProfile: "performance" });
  });

  it("execComputer — POST /v1/agents/:id/computer/exec", async () => {
    const fetch = makeFetch({ data: { stdout: "ok" } });
    await makeClient(fetch).agents.execComputer("a1", {
      command: "pwd",
      cwd: "/workspace",
    });
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/agents/a1/computer/exec");
    expect(opts.method).toBe("POST");
    expect(JSON.parse(opts.body)).toEqual({
      command: "pwd",
      cwd: "/workspace",
    });
  });

  it("readComputerFile — GET singular encoded file path", async () => {
    const fetch = makeFetch({ data: { path: "/a b", content: "x" } });
    await makeClient(fetch).agents.readComputerFile("a1", "/a b");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer/files/read?path=%2Fa%20b",
    );
  });

  it("openComputerBrowser — POST singular browser path", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).agents.openComputerBrowser("a1", {
      url: "https://example.com",
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer/browser/open",
    );
  });

  it("listComputerEvents — GET singular events path with limit", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).agents.listComputerEvents("a1", 25);
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer/events?limit=25",
    );
  });

  it("deprecated plural helpers resolve through the singleton endpoints", async () => {
    const listFetch = makeFetch({ data: computer });
    const listed = await makeClient(listFetch).agents.listComputers("a1", {
      sessionId: "ignored",
    });
    expect(listFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer",
    );
    expect(listed.data).toHaveLength(1);

    const startFetch = makeFetch({ data: computer });
    await makeClient(startFetch).agents.startComputer("a1", {
      lifecycle: "ephemeral",
      reason: "compatibility",
    });
    expect(startFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer/wake",
    );
    expect(JSON.parse(startFetch.mock.calls[0][1].body)).toEqual({
      reason: "compatibility",
    });

    const stopFetch = makeFetch({ data: computer });
    await makeClient(stopFetch).agents.stopComputer("a1", "legacy-id");
    expect(stopFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/a1/computer/sleep",
    );
  });
});

// ── sessions ──────────────────────────────────────────────────────────────────

describe("client.sessions", () => {
  const session = {
    sessionId: "s1",
    agentId: "a1",
    initiator: "user-1",
    model: {} as any,
    createdAt: "",
  };

  it("list — GET /v1/sessions/list/:agentId/:initiatorId", async () => {
    const fetch = makeFetch({ data: [session] });
    await makeClient(fetch).sessions.list("a1", "user-1");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/sessions/list/a1/user-1",
    );
  });

  it("create — POST /v1/sessions", async () => {
    const fetch = makeFetch({ data: session });
    await makeClient(fetch).sessions.create({
      agentId: "a1",
      initiator: "user-1",
    });
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/sessions");
    expect(opts.method).toBe("POST");
  });

  it("getFull — GET /v1/sessions/:id/full", async () => {
    const fetch = makeFetch({ data: session });
    await makeClient(fetch).sessions.getFull("s1");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/sessions/s1/full");
  });
});

// ── tasks ─────────────────────────────────────────────────────────────────────

describe("client.tasks", () => {
  const task = {
    taskId: "t1",
    agentId: "a1",
    sessionId: "s1",
    title: "T",
    status: "pending" as const,
    executionMode: "single" as const,
    createdBy: "user-1",
    createdByType: "user" as const,
    createdAt: "",
  };

  it("list — GET /v1/tasks with filter params", async () => {
    const fetch = makeFetch({ data: [task] });
    await makeClient(fetch).tasks.list({ agentId: "a1", sessionId: "s1" });
    const url: string = fetch.mock.calls[0][0];
    expect(url).toContain("/v1/tasks");
    expect(url).toContain("agentId=a1");
    expect(url).toContain("sessionId=s1");
  });

  it("execute — POST /v1/tasks/:id/execute", async () => {
    const fetch = makeFetch({ success: true, data: {} });
    await makeClient(fetch).tasks.execute("t1");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/tasks/t1/execute");
    expect(fetch.mock.calls[0][1].method).toBe("POST");
  });

  it("cancel — POST /v1/tasks/:id/cancel", async () => {
    const fetch = makeFetch({ success: true });
    await makeClient(fetch).tasks.cancel("t1");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/tasks/t1/cancel");
  });

  it("delete — DELETE /v1/tasks/:id", async () => {
    const fetch = makeFetch({ success: true });
    await makeClient(fetch).tasks.delete("t1");
    expect(fetch.mock.calls[0][1].method).toBe("DELETE");
  });
});

// ── workflows ─────────────────────────────────────────────────────────────────

describe("client.workflows", () => {
  const wf = {
    workflowId: "wf1",
    name: "WF",
    definition: { nodes: [], edges: [] },
    ownerId: "user-1",
    ownerType: "user" as const,
    createdAt: "",
  };

  it("create — POST /v1/workflows", async () => {
    const fetch = makeFetch(wf);
    await makeClient(fetch).workflows.create({
      name: "WF",
      definition: { nodes: [], edges: [] },
      ownerId: "user-1",
      ownerType: "user",
    });
    expect(fetch.mock.calls[0][1].method).toBe("POST");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/workflows");
  });

  it("execute — POST /v1/workflows/:id/execute", async () => {
    const fetch = makeFetch({
      executionId: "ex1",
      workflowId: "wf1",
      status: "running",
      startedAt: "",
    });
    await makeClient(fetch).workflows.execute("wf1", { agentId: "a1" });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/workflows/wf1/execute",
    );
    expect(fetch.mock.calls[0][1].method).toBe("POST");
  });

  it("approveExecution — POST /v1/workflows/:id/executions/:eid/approve", async () => {
    const fetch = makeFetch({
      success: true,
      executionId: "ex1",
      action: "approved",
    });
    await makeClient(fetch).workflows.approveExecution("wf1", "ex1", {
      approvalToken: "tok",
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/workflows/wf1/executions/ex1/approve",
    );
  });

  it("rejectExecution — POST /v1/workflows/:id/executions/:eid/reject", async () => {
    const fetch = makeFetch({
      success: true,
      executionId: "ex1",
      action: "rejected",
    });
    await makeClient(fetch).workflows.rejectExecution("wf1", "ex1", {
      approvalToken: "tok",
      reason: "No",
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/workflows/wf1/executions/ex1/reject",
    );
  });
});

// ── tools ─────────────────────────────────────────────────────────────────────

describe("client.tools", () => {
  it("list — GET /v1/tools with optional filter", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).tools.list({ agentId: "a1" });
    expect(fetch.mock.calls[0][0]).toContain("/v1/tools");
    expect(fetch.mock.calls[0][0]).toContain("agentId=a1");
  });

  it("listStatic — GET /v1/tools/static", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).tools.listStatic();
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/tools/static");
  });

  it("delete — DELETE /v1/tools/:id", async () => {
    const fetch = makeFetch({ success: true });
    await makeClient(fetch).tools.delete("tool-1");
    expect(fetch.mock.calls[0][1].method).toBe("DELETE");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/tools/tool-1");
  });
});

// ── skills ────────────────────────────────────────────────────────────────────

describe("client.skills", () => {
  it("list — GET /v1/skills", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).skills.list();
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/skills");
  });

  it("list with isPublic filter", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).skills.list({ isPublic: true });
    expect(fetch.mock.calls[0][0]).toContain("isPublic=true");
  });

  it("get — GET /v1/skills/:slug", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).skills.get("web-research");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/skills/web-research",
    );
  });

  it("lists the skill catalog and assignment state for an agent", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).skills.listForAgent("agent/one");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/skills/agents/agent%2Fone",
    );
  });

  it("updates whether an agent can invoke a skill", async () => {
    const fetch = makeFetch({ data: { isEnabled: false } });
    await makeClient(fetch).skills.setAgentAvailability(
      "research skill",
      "agent/one",
      false,
    );
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/skills/research%20skill/agents/agent%2Fone",
    );
    expect(fetch.mock.calls[0][1].method).toBe("PUT");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      isEnabled: false,
    });
  });

  it("create — POST /v1/skills", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).skills.create({
      slug: "my-skill",
      name: "My Skill",
      description: "d",
      instructions: "i",
    });
    expect(fetch.mock.calls[0][1].method).toBe("POST");
  });

  it("delete — DELETE /v1/skills/:slug", async () => {
    const fetch = makeFetch({ deleted: true });
    await makeClient(fetch).skills.delete("my-skill");
    expect(fetch.mock.calls[0][1].method).toBe("DELETE");
  });
});

describe("client modular providers and UI plugins", () => {
  it("configures a BYOK capability provider", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).providers.configure("web_search", {
      provider: "tavily",
      credentials: { apiKey: "secret" },
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/providers/web_search",
    );
    expect(fetch.mock.calls[0][1].method).toBe("PUT");
  });

  it("activates a sandboxed UI plugin", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).uiPlugins.setStatus("plugin/one", "active");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/ui-plugins/plugin%2Fone/status",
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      status: "active",
    });
  });

  it("returns Library answers under data, however the API sends them", async () => {
    const item = { itemId: "item-1", name: "a.png", sizeBytes: 2048 };
    const library = (body: unknown) => makeClient(makeFetch(body)).library;
    const want = { ...item, fileId: "item-1", size: 2048 };
    expect((await library([item]).list()).data).toEqual([want]);
    expect((await library({ data: [item] }).list()).data).toEqual([want]);
    expect((await library(item).get("item-1")).data).toEqual(want);
    expect((await library(item).update("item-1", {})).data).toEqual(want);
    expect(
      (await library({ url: "https://app.test/s/1" }).createShareLink("item-1"))
        .data.url,
    ).toBe("https://app.test/s/1");
    const shared = await library({ item, download: null }).resolveShare("one");
    expect(shared).toEqual({ data: want, download: null });
  });

  it("filters Library items by agent", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).library.list({ agentId: "agent/one" });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/library?agentId=agent%2Fone",
    );
  });
});

describe("client.provenance", () => {
  it("loads a session trajectory with an encoded ID", async () => {
    const fetch = makeFetch({ data: { runs: [], events: [], summary: {} } });
    await makeClient(fetch).provenance.session("session/one");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/provenance/sessions/session%2Fone",
    );
  });

  it("loads workflow and other generalized execution scopes", async () => {
    const fetch = makeFetch({ data: { runs: [], events: [], summary: {} } });
    await makeClient(fetch).provenance.scope("workflow", "execution/one");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/provenance/scopes/workflow/execution%2Fone",
    );
  });

  it("requests an explicit on-chain anchor without changing capture defaults", async () => {
    const fetch = makeFetch({
      data: { traceId: "trace-1", status: "pending" },
    });
    await makeClient(fetch).provenance.anchor("trace-1");
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: "POST" });
  });
});

describe("client.knowledge", () => {
  it("searches selected spaces with encoded hybrid retrieval parameters", async () => {
    const fetch = makeFetch({
      data: { query: "launch plan", algorithm: "hybrid_graph", results: [] },
    });
    await makeClient(fetch).knowledge.search({
      query: "launch plan",
      spaceIds: ["space/one", "space two"],
      limit: 6,
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/knowledge/search?query=launch+plan&spaceIds=space%2Fone%2Cspace+two&limit=6",
    );
  });

  it("writes a revision-safe Markdown document", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).knowledge.updateDocument("space/one", "note/one", {
      path: "Projects/Launch.md",
      content: "# Launch",
      expectedRevision: 3,
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/knowledge/space%2Fone/documents/note%2Fone",
    );
    expect(fetch.mock.calls[0][1].method).toBe("PATCH");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      path: "Projects/Launch.md",
      expectedRevision: 3,
    });
  });

  it("imports portable Markdown notes", async () => {
    const fetch = makeFetch({
      data: { created: 1, updated: 0, unchanged: 0, failed: [] },
    });
    await makeClient(fetch).knowledge.importMarkdown(
      "space-1",
      [{ path: "Decisions/Choice.md", content: "# Choice" }],
      ["Projects/Empty project"],
    );
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/knowledge/space-1/import",
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      documents: [{ path: "Decisions/Choice.md", content: "# Choice" }],
      folders: ["Projects/Empty project"],
    });
  });

  it("creates and moves durable folders using only knowledge routes", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).knowledge.createFolder(
      "space/one",
      "Projects/Launch",
    );
    await makeClient(fetch).knowledge.moveFolder(
      "space/one",
      "folder/one",
      "Archive/Launch",
    );
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/knowledge/space%2Fone/folders",
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      path: "Projects/Launch",
    });
    expect(fetch.mock.calls[1][0]).toBe(
      "http://api.test/v1/knowledge/space%2Fone/folders/folder%2Fone",
    );
    expect(fetch.mock.calls[1][1].method).toBe("PATCH");
  });
});

// ── memory ────────────────────────────────────────────────────────────────────

describe("client.memory", () => {
  it("list — GET /v1/memory/agents/:agentId", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).memory.list("a1");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/memory/agents/a1");
  });

  it("list with type filter", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).memory.list("a1", { type: "episodic", limit: 10 });
    const url: string = fetch.mock.calls[0][0];
    expect(url).toContain("type=episodic");
    expect(url).toContain("limit=10");
  });

  it("stats — GET /v1/memory/agents/:agentId/stats", async () => {
    const fetch = makeFetch({
      data: {
        total: 0,
        episodic: 0,
        semantic: 0,
        procedural: 0,
        avgImportance: 0,
      },
    });
    await makeClient(fetch).memory.stats("a1");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/memory/agents/a1/stats",
    );
  });

  it("create — POST /v1/memory", async () => {
    const fetch = makeFetch({ data: {} });
    await makeClient(fetch).memory.create({
      agentId: "a1",
      content: "c",
      summary: "s",
    });
    expect(fetch.mock.calls[0][1].method).toBe("POST");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/memory");
  });

  it("delete — DELETE /v1/memory/:id", async () => {
    const fetch = makeFetch(undefined);
    await makeClient(fetch).memory.delete("mem-1");
    expect(fetch.mock.calls[0][1].method).toBe("DELETE");
  });
});

// ── usage ─────────────────────────────────────────────────────────────────────

describe("client.usage", () => {
  const agg = {
    totalInputTokens: 100,
    totalOutputTokens: 50,
    totalTokens: 150,
    totalCostUsd: 0.001,
    callCount: 2,
    events: [],
  };

  it("getAgentUsage — GET /v1/usage/agents/:agentId", async () => {
    const fetch = makeFetch({ data: agg });
    const { data } = await makeClient(fetch).usage.getAgentUsage("a1");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/usage/agents/a1");
    expect(data.callCount).toBe(2);
  });

  it("getAgentUsage with date range", async () => {
    const fetch = makeFetch({ data: agg });
    await makeClient(fetch).usage.getAgentUsage("a1", {
      from: "2026-01-01",
      to: "2026-03-01",
    });
    const url: string = fetch.mock.calls[0][0];
    expect(url).toContain("from=2026-01-01");
    expect(url).toContain("to=2026-03-01");
  });

  it("getSessionUsage — GET /v1/usage/sessions/:sessionId", async () => {
    const fetch = makeFetch({ data: agg });
    await makeClient(fetch).usage.getSessionUsage("s1");
    expect(fetch.mock.calls[0][0]).toBe("http://api.test/v1/usage/sessions/s1");
  });
});

// ── recently added platform parity surfaces ──────────────────────────────────

describe("platform parity surfaces", () => {
  it("uses the actual tool-permission routes", async () => {
    const listFetch = makeFetch({ success: true, data: [] });
    await makeClient(listFetch).toolPermissions.listForTool("tool/1");
    expect(listFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/tool-permissions/tool/tool%2F1",
    );

    const revokeFetch = makeFetch({ success: true });
    await makeClient(revokeFetch).toolPermissions.revoke("permission-1");
    expect(revokeFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/tool-permissions/permission-1",
    );
  });

  it("reads and updates owner choices without changing a provider grant", async () => {
    const fetch = makeFetch({});
    const oauth = makeClient(fetch).oauth;
    const scope = "https://www.googleapis.com/auth/gmail.send";
    await oauth.workspacePermissions();
    await oauth.setWorkspacePermission(scope, false);
    expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ["http://api.test/v1/oauth/workspace-permissions", "GET"],
      ["http://api.test/v1/oauth/workspace-permissions", "PUT"],
    ]);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ scope, enabled: false });
  });

  it("supports OAuth connection get and update", async () => {
    const getFetch = makeFetch({ connection: { connectionId: "conn-1" } });
    await makeClient(getFetch).oauth.getConnection("conn-1");
    expect(getFetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/oauth/connections/conn-1",
    );

    const updateFetch = makeFetch({ success: true, connection: {} });
    await makeClient(updateFetch).oauth.updateConnection("conn-1", {
      displayName: "Work",
    });
    expect(updateFetch.mock.calls[0][1].method).toBe("PUT");
    expect(JSON.parse(updateFetch.mock.calls[0][1].body)).toEqual({
      displayName: "Work",
    });
  });

  it("exposes logs through a typed public namespace", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).logs.list("agent-1", {
      sessionId: "session-1",
      limit: 25,
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/logs/agents/agent-1?sessionId=session-1&limit=25",
    );
  });

  it("uploads files as multipart data without forcing a JSON content type", async () => {
    const fetch = makeFetch({ data: [] });
    await makeClient(fetch).files.upload(
      [{ data: new Blob(["hello"]), name: "hello.txt" }],
      { agentId: "agent-1" },
    );
    const options = fetch.mock.calls[0][1];
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.headers["Content-Type"]).toBeUndefined();
    expect(options.headers.Authorization).toBe("Bearer test-key");
  });

  it("reads structured file image URLs and compatibility aliases", async () => {
    const fetch = makeFetch({
      data: {
        fileId: "file-1",
        download: { url: "https://files.example/original.png" },
        downloadUrl: "https://files.example/original.png",
        artifacts: [
          { kind: "image", url: "https://files.example/artifact.png" },
        ],
        imageUrls: ["https://files.example/artifact.png"],
      },
    });
    const { data } = await makeClient(fetch).files.content("file-1", {
      agentId: "agent-1",
      sessionId: "session-1",
      includeDownloadUrl: true,
      includeImageUrls: true,
    });

    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/files/file-1/content?agentId=agent-1&sessionId=session-1&includeImageUrls=true&includeDownloadUrl=true",
    );
    expect(data.download?.url).toBe("https://files.example/original.png");
    expect(data.artifacts?.[0]?.url).toBe("https://files.example/artifact.png");
    expect(data.downloadUrl).toBe(data.download?.url);
    expect(data.imageUrls).toEqual(["https://files.example/artifact.png"]);
  });

  it("sends required creator headers when creating a space", async () => {
    const fetch = makeFetch({ data: { spaceId: "space-1" } });
    await makeClient(fetch).spaces.create(
      { name: "Builders" },
      { id: "user-1", type: "human" },
    );
    expect(fetch.mock.calls[0][1].headers).toMatchObject({
      "x-creator-id": "user-1",
      "x-creator-type": "human",
    });
  });
});

describe("developer projects and API keys", () => {
  function identityClient(fetch: jest.Mock) {
    return new CommonsClient({
      baseUrl: "http://api.test",
      identityUrl: "http://identity.test/api/auth",
      identityToken: "account-session",
      fetch: fetch as any,
    });
  }

  it("lists developer projects through Commons Identity", async () => {
    const fetch = makeFetch({ data: [] });
    await identityClient(fetch).developer.listProjects();
    expect(fetch.mock.calls[0][0]).toBe(
      "http://identity.test/api/platform/projects",
    );
    expect(fetch.mock.calls[0][1]).toMatchObject({
      method: "GET",
      credentials: "include",
      headers: { Authorization: "Bearer account-session" },
    });
  });

  it("creates scoped project API keys", async () => {
    const fetch = makeFetch({ data: { key: "csk_test_secret" } });
    await identityClient(fetch).developer.createApiKey("project/1", {
      name: "CI",
      scopes: ["agents:read", "agents:run"],
    });
    expect(fetch.mock.calls[0][0]).toBe(
      "http://identity.test/api/platform/projects/project%2F1/api-keys",
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      name: "CI",
      scopes: ["agents:read", "agents:run"],
    });
  });

  it("revokes project API keys and accepts an empty response", async () => {
    const fetch = makeFetch(undefined, 204);
    await expect(
      identityClient(fetch).developer.revokeApiKey("key-1"),
    ).resolves.toBeUndefined();
  });
});

// ── a2a ───────────────────────────────────────────────────────────────────────

describe("client.a2a", () => {
  const message = {
    role: "user" as const,
    parts: [{ type: "text" as const, text: "hi" }],
  };

  it("sendTask — POST /v1/a2a/:agentId with JSON-RPC envelope", async () => {
    const fetch = makeFetch({
      result: { id: "task-1", status: { state: "completed" } },
    });
    await makeClient(fetch).a2a.sendTask("a1", { message });
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe("http://api.test/v1/a2a/a1");
    expect(opts.method).toBe("POST");
    const body = JSON.parse(opts.body);
    expect(body.jsonrpc).toBe("2.0");
    expect(body.method).toBe("tasks/send");
  });

  it("cancelTask — POST /v1/a2a/:agentId with tasks/cancel method", async () => {
    const fetch = makeFetch({
      result: { id: "task-1", status: { state: "canceled" } },
    });
    await makeClient(fetch).a2a.cancelTask("a1", "task-1");
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.method).toBe("tasks/cancel");
  });
});

// ── CommonsError ──────────────────────────────────────────────────────────────

describe("CommonsError", () => {
  it("has correct name, status, and message", () => {
    const err = new CommonsError("Not found", 404, { code: "NOT_FOUND" });
    expect(err.name).toBe("CommonsError");
    expect(err.message).toBe("Not found");
    expect(err.status).toBe(404);
    expect(err.data).toEqual({ code: "NOT_FOUND" });
  });

  it("is instanceof Error", () => {
    expect(new CommonsError("x", 500)).toBeInstanceOf(Error);
  });
});

describe("arcade", () => {
  it("addresses Arcade projects through the owning agent", async () => {
    const fetch = makeFetch({ data: [] });
    const client = makeClient(fetch);
    await client.arcade.list("agent 1");
    expect(fetch.mock.calls[0][0]).toBe(
      "http://api.test/v1/agents/agent%201/arcade/projects",
    );

    await client.arcade.write("agent 1", "prj_1", {
      files: [{ path: "index.html", content: "<html></html>" }],
      runtime: { entryFile: "rules.js" },
    });
    expect(fetch.mock.calls[1][0]).toBe(
      "http://api.test/v1/agents/agent%201/arcade/projects/prj_1/game",
    );
    expect(fetch.mock.calls[1][1].method).toBe("PUT");
    expect(JSON.parse(fetch.mock.calls[1][1].body).runtime).toEqual({
      entryFile: "rules.js",
    });

    await client.arcade.publish("agent 1", "prj_1");
    expect(fetch.mock.calls[2][0]).toBe(
      "http://api.test/v1/agents/agent%201/arcade/projects/prj_1/publish",
    );
    expect(fetch.mock.calls[2][1].method).toBe("POST");
  });
});

describe("Connector permissions and social accounts", () => {
  it("separates account consent, requests and explicit review decisions", async () => {
    const fetch = makeFetch({ connectorReviewId: "review" });
    const client = makeClient(fetch);
    await client.socials.list("a");
    await client.socials.connect("a", "x");
    await client.socials.setApproval("a", "x", { approvalMode: "request", labeled: true });
    const pending = await client.socials.proposePost("a", "x", { text: "Draft" });
    expect(fetch).toHaveBeenCalledTimes(4);
    await client.reviews.preview(pending.connectorReviewId);
    await client.reviews.decide(pending.connectorReviewId, "reject");
    await client.socials.disconnect("a", "x");
    expect(fetch.mock.calls.map(([url, init]) => [init.method, new URL(url).pathname, init.body && JSON.parse(init.body)])).toEqual([
      ["GET", "/v1/socials/a", undefined],
      ["POST", "/v1/socials/a/x/connect", undefined],
      ["PATCH", "/v1/socials/a/x", { approvalMode: "request", labeled: true }],
      ["POST", "/v1/socials/a/x/posts", { text: "Draft" }],
      ["GET", "/v1/connected-apps/reviews/review", undefined],
      ["POST", "/v1/connected-apps/reviews/review", { action: "reject" }],
      ["DELETE", "/v1/socials/a/x", undefined],
    ]);
  });

  it("separates private Higgsfield input, pricing and payment approval", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    await client.higgsfield.add("agent", { keyId: "demo-key", keySecret: "example-secret" });
    await client.higgsfield.prepare("agent", "image", { prompt: "Example prompt", aspectRatio: "1:1" });
    await client.higgsfield.estimate("review");
    await client.higgsfield.generate("review", "0.03");
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(fetch.mock.calls.every(([url]) => !url.includes("secret") && !url.includes("Example"))).toBe(true);
    expect(bodies[0]).toMatchObject({ connectionType: "higgsfield-api", isPublic: false });
    expect(bodies[1]).toEqual({ agentId: "agent", actionId: "image", args: { prompt: "Example prompt", aspectRatio: "1:1" } });
    expect(fetch.mock.calls[2][0]).toContain("/reviews/review/estimate");
    expect(bodies[2]).toEqual({});
    expect(bodies[3]).toEqual({ action: "approve", approvedUsd: "0.03" });
  });

  it("separates individual asset permissions from the live invitation", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    const allow = { agentId: "my agent", label: "Forecast", duration: "day", firstPage: 2, lastPage: 6 } as const;
    await client.meetings.assetPermissions("my item");
    await client.meetings.allowAsset("my item", allow);
    await client.meetings.library("my agent");
    await client.meetings.revokeAsset("my item", "grant");
    const meeting = { url: "https://meet.google.com/abc-defg-hij", mode: "listen", consent: true,
      botName: "AI transcription - Olive", presentation: { library: true, control: "host", shareConsent: true } } as const;
    await client.meetings.approveInvite("review", meeting);
    expect(fetch.mock.calls[0][0]).toContain("/meeting-assets/my%20item");
    expect(fetch.mock.calls[2][0]).toContain("/meeting-library/my%20agent");
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ ...allow, action: "allow" });
    expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({ action: "revoke", grantId: "grant" });
    expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual({ action: "approve", meeting });
  });

  it("scopes preferences to the owner’s agent and sends future times only at approval", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    const prefs = { mode: "listen", voice: "cedar", role: "recap", background: "#1b1a19", inviteOnCreate: true, showAvatar: false } as const;
    await client.meetings.getPreferences("my agent");
    await client.meetings.savePreferences("my agent", prefs);
    await client.meetings.resetPreferences("my agent");
    const meeting = { url: "https://meet.google.com/abc-defg-hij", consent: true, mode: "listen",
      botName: "AI transcription - Demo", joinAt: new Date(Date.now() + 3600000).toISOString() } as const;
    await client.meetings.approveInvite("review", meeting);
    await client.meetings.approveEventWithInvite("event", { ...meeting, actionId: "join" });
    expect(fetch.mock.calls[0][0]).toContain("/meeting-preferences/my%20agent");
    expect(fetch.mock.calls.slice(1).map(([, init]) => JSON.parse(init.body))).toEqual([
      prefs, { reset: true }, { action: "approve", meeting }, { action: "approve", meeting: { ...meeting, actionId: "join" } },
    ]);
  });

  it("links to the selected agent and keeps private action inputs out of URLs", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    expect(client.connectedApps.setupUrl("agent/a", "linear")).toBe(
      "https://www.agentcommons.io/studio/agents/agent%2Fa?section=tools&app=mcp%3Alinear");
    expect(client.connectedApps.setupUrl("a", "otter", "staging")).toBe(
      "https://staging.agentcommons.io/studio/agents/a?section=tools&app=meeting%3Aotter");
    expect(client.connectedApps.setupUrl("a", "higgsfield")).toContain("app=media%3Ahiggsfield");
    await client.connectedApps.prepareRead("agent", "read", { query: "private" });
    expect(fetch.mock.calls[0][0]).toMatch(/\/v1\/connected-apps\/account-reviews$/);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ agentId: "agent", actionId: "read", args: { query: "private" } });
  });

  it("supports selecting an eligible call without retaining a provider ID", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    await client.meetings.prepare("agent", "present");
    await client.meetings.approvePresentation("review", { choice: "room", jpeg: "image", shareConsent: true });
    await client.meetings.approveChoice("other-review", "other-room");
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
      { agentId: "agent", actionId: "present", args: {} },
      { action: "approve", meeting: { choice: "room", jpeg: "image", shareConsent: true } },
      { action: "approve", meeting: { choice: "other-room" } },
    ]);
  });

  it("never includes presentation pixels in the proposal", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    await client.meetings.prepare("agent", "present", { meetingId: "bot" });
    await client.meetings.approvePresentation("review", { jpeg: "/9j/synthetic", shareConsent: true });
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies[0]).toEqual({ agentId: "agent", actionId: "present", args: { meetingId: "bot" } });
    expect(bodies[1]).toEqual({ action: "approve", meeting: { jpeg: "/9j/synthetic", shareConsent: true } });
  });

  it("sends direct meeting identifiers and join links only in owner request bodies", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    const owner = { connectionId: "selected", confirmed: true } as const;
    const zoom = { ...owner, action: "transcript", meetingId: "1122334455" } as const;
    const teams = { ...owner, action: "details", joinUrl: "https://teams.microsoft.com/meet/1122334455?p=private" } as const;
    await client.meetings.zoom(zoom);
    await client.meetings.teams(teams);
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname.split("/").pop())).toEqual(["zoom", "teams"]);
    expect(fetch.mock.calls.every(([url, init]) => init.method === "POST" && !/112233|private|selected/.test(url))).toBe(true);
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([zoom, teams]);
  });

  it("prepares invitations and scopes Google controls to explicit private requests", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    const connection = { provider: "recall", sourceServerId: "source" } as const;
    await client.meetings.add("agent", connection);
    await client.meetings.prepareInvite("agent");
    const request = { action: "update", meeting: "abc-defg-hij", transcription: true, consent: true,
      connectionId: "my-connection", confirmed: true } as const;
    await client.meetings.google(request);
    await client.meetings.google({ action: "entries", transcript: "conferenceRecords/one/transcripts/t",
      connectionId: "my-connection", confirmed: true });
    expect(fetch.mock.calls[1][0]).toContain("/connected-apps/meeting-invitations");
    expect(fetch.mock.calls[2][0]).toContain("/connected-apps/google-meet");
    expect(fetch.mock.calls.every(([url]) => !/abc-defg|conferenceRecords|source|my-connection/.test(url))).toBe(true);
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies[0]).toMatchObject({ connectionType: "meeting-api", isPublic: false, connectionConfig: connection });
    expect(bodies[1]).toEqual({ agentId: "agent" });
    expect(bodies[2]).toEqual(request);
  });

  it("keeps meeting links out of proposals and credentials out of URLs", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    await client.meetings.add("agent", { provider: "recall", region: "us-east-1", apiKey: "example-secret" });
    await client.meetings.prepare("agent", "join-id");
    await client.meetings.approveInvite("review", { url: "https://meet.google.com/abc-defg-hij", consent: true });
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(fetch.mock.calls.every(([url]) => !url.includes("secret") && !url.includes("meet.google"))).toBe(true);
    expect(bodies[0]).toMatchObject({ connectionType: "meeting-api", isPublic: false,
      connectionConfig: { provider: "recall", apiKey: "example-secret", region: "us-east-1" } });
    expect(bodies[1]).toEqual({ agentId: "agent", actionId: "join-id", args: {} });
    expect(bodies[2]).toEqual({ action: "approve", meeting: { url: "https://meet.google.com/abc-defg-hij", consent: true } });
  });

  it("keeps presentation frames and the signing secret in the one-use decision body", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    const presentation = { frames: ["/9j/synthetic"], control: "host" as const, verificationSecret: "whsec_synthetic", shareConsent: true as const };
    const meeting = { url: "https://meet.google.com/abc-defg-hij", consent: true, mode: "listen", botName: "AI transcription - Demo", presentation } as const;
    await client.meetings.prepare("agent", "join");
    await client.meetings.approveInvite("review", meeting);
    expect(JSON.stringify(fetch.mock.calls[0])).not.toContain("whsec_");
    expect(fetch.mock.calls[1][0]).not.toContain("whsec_");
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ action: "approve", meeting });
  });

  it("sends live voice settings only on an invitation decision and chat only as a proposal", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    const meeting = { url: "https://meet.google.com/abc-defg-hij", consent: true, botName: "AI transcription - Demo",
      avatar: "/agent-face/sweet.png", motion: true, background: "#141414", accent: "#ed5125", mode: "voice", voice: "marin", role: "questions", liveConsent: true } as const;
    await client.meetings.approveInvite("review", meeting);
    await client.meetings.prepare("agent", "chat", { meetingId: "b", text: "Next steps?" });
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies[0]).toEqual({ action: "approve", meeting });
    expect(bodies[1]).toEqual({ agentId: "agent", actionId: "chat", args: { meetingId: "b", text: "Next steps?" } });
  });

  it("keeps private channel and preset credentials out of paths and scopes updates to one action", async () => {
    const fetch = makeFetch({});
    const client = makeClient(fetch);
    await client.mcp.addChannel("a&b", { channelLabel: "updates", url: "secret" });
    await client.mcp.addPreset("a", { id: "linear", apiKey: "secret" });
    await client.mcp.addPreset("a", { id: "hubspot-mcp", connectionId: "grant" });
    await client.mcp.setApproval("action/1", "request");
    await client.agents.updateTool("assignment", { enabled: false, approvalMode: "never" });
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(fetch.mock.calls[0][0]).toMatch(/ownerId=a%26b&ownerType=agent$/);
    expect(fetch.mock.calls.every(([url]) => !url.includes("secret"))).toBe(true);
    expect(bodies[0]).toMatchObject({ connectionType: "channel-webhook", isPublic: false });
    expect(bodies[1].connectionConfig).toEqual({ url: "https://mcp.linear.app/mcp", apiKey: "secret" });
    expect(bodies[2].connectionConfig).toEqual({ connectionId: "grant" });
    expect(fetch.mock.calls[3][0]).toMatch(/tools\/action%2F1$/);
    expect(bodies.slice(3)).toEqual([{ approvalMode: "request" }, { isEnabled: false, approvalMode: "never" }]);
  });
});
