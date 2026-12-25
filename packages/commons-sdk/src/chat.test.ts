import {
  CommonsClient,
  packChatPrompt,
  recoverChatTurn,
  type CheckedChat,
} from "./index";
const mock = jest.fn();
const client = new CommonsClient({
  baseUrl: "https://example.test",
  apiKey: "project",
  fetch: mock,
});
const payload = {
  content: "A set of tiny drops.",
  metadata: {
    execution: "isolated-text",
    model: { modelId: "sol" },
    traceId: "trace",
  },
  usage: { inputTokens: 5, outputTokens: 6 },
};
const args: CheckedChat = {
  agentId: "a",
  expectedModel: "sol",
  question: "What is a cloud?",
  check: () => true,
};
beforeEach(() => {
  mock.mockReset();
  mock.mockImplementation(() => Response.json(payload));
});
it("packs recent complete exchanges with no private metadata or partial truncation", () => {
  const item = { question: "q", answer: "a".repeat(2400), secret: "remove" };
  const p = packChatPrompt({
    ...args,
    context: [{ answer: "b".repeat(2300) }, item],
  });
  expect(JSON.parse(p)).toEqual({
    question: args.question,
    context: [{ question: item.question, answer: item.answer }],
  });
  expect(() => packChatPrompt({ question: "z".repeat(4096) })).toThrow();
});
it("checks both sides of one isolated turn", async () => {
  const stages: string[] = [];
  const r = await client.chat.checked({
    ...args,
    onStage: (s) => stages.push(s),
  });
  expect(stages).toEqual(["input", "agent", "output"]);
  expect(r).toEqual({
    status: "ok",
    source: "agent",
    answer: payload.content,
    usage: { ...payload.usage, traceId: "trace", model: "sol" },
  });
  expect(mock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(mock.mock.calls[0][1].body)).toEqual({
    agentId: "a",
    messages: [{ role: "user", content: packChatPrompt(args) }],
    provenance: { mode: "off" },
    computerRequest: { enabled: false },
  });
});
it("never exposes refused output or invokes a tool before approval", async () => {
  const resolve = jest.fn(() => "private");
  const r = await client.chat.checked({ ...args, resolve, check: () => false });
  expect(resolve).not.toHaveBeenCalled();
  expect(r).toEqual({ status: "blocked", stage: "input" });
  const tool = await client.chat.checked({
    ...args,
    resolve,
    check: (_, side) => side === "input",
  });
  expect(tool).toEqual({ status: "blocked", stage: "output" });
  expect(mock).not.toHaveBeenCalled();
  const denied = await client.chat.checked({
    ...args,
    check: (_, side) => side === "input",
  });
  expect(denied).not.toHaveProperty("answer");
  expect(denied).toHaveProperty("usage.inputTokens", 5);
});
it("fails closed on a wrong model, missing execution marker or missing usage, with no replay", async () => {
  await expect(
    client.chat.checked({ ...args, expectedModel: "other" }),
  ).rejects.toThrow();
  for (const key of ["metadata", "usage", "content"]) {
    mock.mockReturnValueOnce(Response.json({ ...payload, [key]: undefined }));
    await expect(client.chat.checked(args)).rejects.toThrow();
  }
  expect(mock).toHaveBeenCalledTimes(4);
});
it("cancels before generation and while waiting for a receipt", async () => {
  const ac = new AbortController();
  await expect(
    client.chat.checked({
      ...args,
      check: () => {
        ac.abort();
        return true;
      },
      signal: ac.signal,
    }),
  ).rejects.toThrow();
  expect(mock).not.toHaveBeenCalled();
  const second = new AbortController();
  const req = recoverChatTurn(
    "r",
    async () => ({ state: "pending" }),
    second.signal,
  );
  second.abort();
  await expect(req).rejects.toThrow();
});
it("recovers a pending receipt and stops on missing", async () => {
  const read = jest
    .fn()
    .mockResolvedValueOnce({ state: "pending" })
    .mockResolvedValueOnce({ state: "complete", turn: 42 })
    .mockResolvedValueOnce({ state: "missing" });
  expect(await recoverChatTurn("r", read)).toEqual({
    state: "complete",
    turn: 42,
  });
  expect(await recoverChatTurn("r", read)).toEqual({ state: "missing" });
  expect(read).toHaveBeenCalledTimes(3);
});

describe("streamed isolated chat", () => {
  const done = {
    type: "done",
    content: "Hello there.",
    usage: { inputTokens: 9, outputTokens: 3 },
    metadata: { execution: "isolated-text", complete: true, traceId: "t", model: { modelId: "m" } },
  };
  const reply = (...parts: string[]) =>
    new Response(
      new ReadableStream({
        start(c) {
          for (const part of parts) c.enqueue(new TextEncoder().encode(part));
          c.close();
        },
      }),
    );
  const client = (response: Response) => {
    const fetch = jest.fn().mockResolvedValue(response);
    return { fetch, client: new CommonsClient({ baseUrl: "http://api.test", apiKey: "k", fetch: fetch as any }) };
  };
  const all = async (stream: AsyncGenerator<unknown>) => {
    const events = [];
    for await (const event of stream) events.push(event);
    return events;
  };
  it("joins split events and returns the receipt", async () => {
    const body = `data: {"type":"delta","text":"Hello "}\n\ndata: {"type":"keepalive"}\n\ndata: ${JSON.stringify(done)}\n\n`;
    const { client: commons, fetch } = client(reply(body.slice(0, 20), body.slice(20, 90), body.slice(90)));
    expect(await all(commons.chat.stream({ agentId: "a", content: "Hi", maxOutputTokens: 200 }))).toEqual([
      { type: "delta", text: "Hello " },
      { type: "done", answer: "Hello there.", complete: true, usage: { model: "m", inputTokens: 9, outputTokens: 3, traceId: "t" } },
    ]);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ maxOutputTokens: 200, messages: [{ role: "user", content: "Hi" }] });
  });
  it("rejects failures and connections that end without a receipt", async () => {
    await expect(all(client(reply('data: {"type":"error","message":"No"}\n\n')).client.chat.stream({ agentId: "a", content: "Hi" }))).rejects.toThrow("No");
    await expect(all(client(reply('data: {"type":"delta","text":"x"}\n\n')).client.chat.stream({ agentId: "a", content: "Hi" }))).rejects.toThrow("early");
  });
});
