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
