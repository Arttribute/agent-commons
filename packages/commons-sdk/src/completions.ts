/** Direct calls to a language model, in the shape of the OpenAI chat API. */
export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } };
export type ChatToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type CompletionMessage =
  | { role: "system" | "developer"; content: string }
  | { role: "user"; content: string | ChatContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type ChatFunction = {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown>; strict?: boolean };
};
export type ChatRequest = {
  /** Any language model from `client.models.catalog()`, such as `gpt-5.4-mini`. */
  model: string;
  messages: CompletionMessage[];
  max_completion_tokens?: number;
  temperature?: number;
  top_p?: number;
  stop?: string | string[];
  reasoning_effort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  tools?: ChatFunction[];
  tool_choice?: "auto" | "none" | "required" | { type: "function"; function: { name: string } };
  response_format?:
    | { type: "text" }
    | { type: "json_object" }
    | { type: "json_schema"; json_schema: { name: string; schema: Record<string, unknown>; strict?: boolean } };
};
export type ChatTokens = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  prompt_tokens_details?: { cached_tokens?: number };
};
export type ChatFinish = "stop" | "length" | "tool_calls" | "content_filter";
export type ChatCompletion = {
  id: string;
  object: "chat.completion";
  created: number;
  model: string;
  choices: { index: number; message: { role: "assistant"; content: string | null; tool_calls?: ChatToolCall[] }; finish_reason: ChatFinish }[];
  usage?: ChatTokens;
};
export type ChatCompletionChunk = {
  id: string;
  object: "chat.completion.chunk";
  created: number;
  model: string;
  choices: {
    index: number;
    delta: { role?: "assistant"; content?: string | null; tool_calls?: { index: number; id?: string; type?: "function"; function?: { name?: string; arguments?: string } }[] };
    finish_reason: ChatFinish | null;
  }[];
  usage?: ChatTokens | null;
};

/** Each chunk as the model writes it. Leaving the loop stops the model. */
export async function* chatChunks(response: Response): AsyncGenerator<ChatCompletionChunk> {
  if (!response.body) throw new Error("No response body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let held = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      held += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = held.split(/\r?\n/);
      held = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        const chunk = JSON.parse(data);
        if (chunk.error) throw Object.assign(new Error(chunk.error.message ?? "The answer stopped early."), { code: chunk.error.code ?? undefined });
        yield chunk;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
