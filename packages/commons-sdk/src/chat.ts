import type { CommonsClient } from "./client";

/** An expression your character can show, with a hint on when it fits. */
export type ExpressionChoice = string | { name: string; when?: string };
/** `at` is the position in the answer where it starts. */
export type AnswerExpression = { name: string; at: number };
export type ChatExchange = { question?: string; answer?: string };
export type ChatPrompt = {
  question: string;
  /** Previously approved context from this one conversation, oldest first. */
  context?: readonly ChatExchange[];
  /** App guidance, sent as user content. Put durable policy on the agent. */
  task?: string;
};
export type ChatStage = "input" | "tool" | "agent" | "output";
export type ChatUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  traceId?: string;
};
export type CheckedChat = ChatPrompt & {
  agentId: string;
  expectedModel?: string;
  /** Only the literal value true releases a message. Throw on infrastructure errors. */
  check: (
    text: string,
    direction: "input" | "output",
    signal?: AbortSignal,
  ) => boolean | Promise<boolean>;
  /** Server-owned, read-only shortcut. Return undefined to continue to the model. */
  resolve?: (
    question: string,
    signal?: AbortSignal,
  ) => Promise<string | undefined> | string | undefined;
  onStage?: (stage: ChatStage) => void;
  /** Two to sixteen. The model picks and places them. The answer stays plain text. */
  expressions?: readonly ExpressionChoice[];
  signal?: AbortSignal;
};
export type ChatResult =
  | { status: "blocked"; stage: "input" | "output"; usage?: ChatUsage }
  | { status: "ok"; source: "agent"; answer: string; expressions?: AnswerExpression[]; usage: ChatUsage }
  | { status: "ok"; source: "tool"; answer: string };
function validText(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 4096;
}
/** Keep only well-formed marks inside the answer. A character can do without. */
function placed(value: unknown, answer: string): AnswerExpression[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (m): m is AnswerExpression =>
        typeof m?.name === "string" && Number.isInteger(m.at) && m.at >= 0 && m.at <= answer.length,
    )
    .slice(0, 16)
    .map(({ name, at }) => ({ name, at }));
}
// Build a new object, never serialize arbitrary caller-owned history fields.
export function packChatPrompt({ question, task, context = [] }: ChatPrompt) {
  if (!validText(question) || (task !== undefined && !validText(task)))
    throw new TypeError("Expected a short chat question and optional task");
  const kept: ChatExchange[] = [];
  const pack = () => JSON.stringify({ task, context: kept, question });
  if (pack().length > 4096)
    throw new RangeError(
      "Chat question and task exceed the 4096 character limit",
    );
  for (let i = context.length - 1; i >= Math.max(0, context.length - 16); i--) {
    const item = context[i];
    if (
      !item ||
      (!item.answer && !item.question) ||
      (item.answer !== undefined && !validText(item.answer)) ||
      (item.question !== undefined && !validText(item.question))
    )
      break;
    kept.unshift({ question: item.question, answer: item.answer });
    if (pack().length > 4096) {
      kept.shift();
      break;
    }
  }
  return pack();
}
/** Single isolated turn. No persistent memory, model-bound tools, partial text or automatic POST retries. */
export async function checkedChat(
  client: CommonsClient,
  params: CheckedChat,
): Promise<ChatResult> {
  const { agentId, check, resolve, onStage, signal, question, expectedModel, expressions } =
    params;
  const content = packChatPrompt(params);
  if (
    !validText(agentId) ||
    agentId.length > 128 ||
    typeof check !== "function"
  )
    throw new TypeError("An agent and a chat check are required");
  const stage = (name: ChatStage) => {
    signal?.throwIfAborted();
    onStage?.(name);
    signal?.throwIfAborted();
  };
  stage("input");
  if ((await check(question, "input", signal)) !== true)
    return { status: "blocked", stage: "input" };
  let answer: string | undefined, usage: ChatUsage | undefined, marks: AnswerExpression[] | undefined;
  if (resolve) {
    stage("tool");
    answer = await resolve(question, signal);
  }
  if (answer === undefined) {
    stage("agent");
    const result = await client.request<{
      content: string;
      expressions?: unknown;
      metadata: {
        execution: string;
        model: { modelId: string };
        traceId?: string;
      };
      usage: { inputTokens: number; outputTokens: number };
    }>(
      "POST",
      "/v1/agents/run",
      {
        agentId,
        provenance: { mode: "off" },
        computerRequest: { enabled: false },
        messages: [{ role: "user", content }],
        ...(expressions?.length ? { expressions } : {}),
      },
      { signal },
    );
    const model = result?.metadata?.model?.modelId;
    const counts = result?.usage;
    if (
      result?.metadata?.execution !== "isolated-text" ||
      !validText(model) ||
      (expectedModel !== undefined && model !== expectedModel) ||
      !Number.isSafeInteger(counts?.inputTokens) ||
      counts.inputTokens < 1 ||
      !Number.isSafeInteger(counts?.outputTokens) ||
      counts.outputTokens < 0
    )
      throw new Error("Invalid isolated chat receipt");
    answer = result.content;
    if (expressions?.length) marks = placed(result.expressions, answer);
    usage = {
      model,
      inputTokens: counts.inputTokens,
      outputTokens: counts.outputTokens,
    };
    if (typeof result.metadata.traceId === "string")
      usage.traceId = result.metadata.traceId;
  }
  if (!validText(answer)) throw new Error("Invalid chat response");
  const value = answer.trim(),
    lead = answer.length - answer.trimStart().length;
  if (lead) marks = marks?.map((m) => ({ ...m, at: Math.max(0, m.at - lead) }));
  stage("output");
  const ok = await check(value, "output", signal);
  signal?.throwIfAborted();
  if (ok !== true) return { status: "blocked", stage: "output", usage };
  return usage
    ? { status: "ok", source: "agent", answer: value, ...(marks ? { expressions: marks } : {}), usage }
    : { status: "ok", source: "tool", answer: value };
}

export type ChatReceipt<T> =
  | { state: "pending" }
  | { state: "missing" }
  | { state: "complete"; turn: T };
function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal?.addEventListener("abort", cancel, { once: true });
  });
}
/**
 * Restore a single turn from an application's authenticated GET endpoint.
 * Pass a signal with a deadline to bound the transport as well as polling.
 * A missing receipt never triggers a second generation.
 */
export async function recoverChatTurn<T>(
  requestId: string,
  read: (requestId: string, signal?: AbortSignal) => Promise<ChatReceipt<T>>,
  signal?: AbortSignal,
): Promise<ChatReceipt<T>> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const receipt = await read(requestId, signal);
    signal?.throwIfAborted();
    if (receipt?.state === "complete" || receipt?.state === "missing")
      return receipt;
    if (receipt?.state !== "pending") throw new Error("Invalid chat receipt");
    if (attempt >= 13) return receipt;
    await delay(Math.min(250 * 2 ** attempt, 2000), signal);
  }
}

export type StreamedChat = {
  agentId: string;
  /** One complete prompt, up to 120,000 characters. */
  content: string;
  /** Up to four PNG, JPEG or WebP data URLs for a model that reads images. */
  images?: string[];
  maxOutputTokens?: number;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  /** Two to sixteen. Each one arrives just before the words it belongs to. */
  expressions?: readonly ExpressionChoice[];
  signal?: AbortSignal;
};
export type StreamedChatEvent =
  | { type: "delta"; text: string }
  | { type: "expression"; name: string; at: number }
  | { type: "done"; answer: string; expressions?: AnswerExpression[]; complete: boolean; usage: ChatUsage };
/**
 * One isolated turn as it is written. Nothing here has been checked, so hold
 * each part until your output policy accepts it. Never retry automatically.
 */
export async function* streamedChat(
  open: (body: unknown, signal?: AbortSignal) => Promise<Response>,
  { agentId, content, images, maxOutputTokens, reasoningEffort, expressions, signal }: StreamedChat,
): AsyncGenerator<StreamedChatEvent> {
  if (!agentId || agentId.length > 128 || !content?.trim())
    throw new TypeError("An agent and a prompt are required");
  const response = await open(
    {
      agentId,
      provenance: { mode: "off" },
      computerRequest: { enabled: false },
      messages: [{ role: "user", content }],
      ...(images?.length ? { images } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(expressions?.length ? { expressions } : {}),
    },
    signal,
  );
  if (!response.body) throw new Error("Chat stream unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const event = JSON.parse(line.slice(5));
        if (event.type === "delta") yield { type: "delta", text: event.text };
        if (event.type === "expression") yield { type: "expression", name: event.name, at: event.at };
        if (event.type === "error")
          throw new Error(event.message || "Chat stream failed");
        if (event.type === "done") {
          const model = event.metadata?.model?.modelId;
          if (event.metadata?.execution !== "isolated-text" || !validText(model))
            throw new Error("Invalid isolated chat receipt");
          yield {
            type: "done",
            answer: event.content,
            ...(expressions?.length ? { expressions: placed(event.expressions, event.content) } : {}),
            complete: event.metadata.complete === true,
            usage: {
              model,
              inputTokens: event.usage.inputTokens,
              outputTokens: event.usage.outputTokens,
              traceId: event.metadata.traceId,
            },
          };
          return;
        }
      }
      if (done) throw new Error("Chat stream ended early");
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
