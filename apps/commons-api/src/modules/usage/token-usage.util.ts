export interface NormalizedTokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  /** Part of inputTokens written to the prompt cache, when reported. */
  cacheWriteTokens?: number;
  totalTokens: number;
  source: string;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : 0;
}

function firstNumber(...values: unknown[]): number {
  for (const value of values) {
    const parsed = asNumber(value);
    if (parsed > 0) return parsed;
  }
  return 0;
}

function fromUsageObject(usage: any, source: string): NormalizedTokenUsage | null {
  if (!usage || typeof usage !== 'object') return null;

  const inputTokenDetails = usage.input_token_details ?? usage.inputTokenDetails ?? {};
  const promptTokenDetails = usage.prompt_tokens_details ?? usage.promptTokenDetails ?? {};
  const outputTokenDetails = usage.output_token_details ?? usage.outputTokenDetails ?? {};

  const inputTokens = firstNumber(
    usage.input_tokens,
    usage.inputTokens,
    usage.prompt_tokens,
    usage.promptTokens,
  );
  const outputTokens = firstNumber(
    usage.output_tokens,
    usage.outputTokens,
    usage.completion_tokens,
    usage.completionTokens,
  );
  const cachedTokens = firstNumber(
    usage.cached_tokens,
    usage.cachedTokens,
    usage.cache_read_input_tokens,
    usage.cacheReadInputTokens,
    inputTokenDetails.cache_read,
    inputTokenDetails.cacheRead,
    inputTokenDetails.cache_read_input_tokens,
    inputTokenDetails.cacheReadInputTokens,
    promptTokenDetails.cached_tokens,
    promptTokenDetails.cachedTokens,
  );
  const inputDetails = usage.input_tokens_details ?? {};
  const cacheWriteTokens = Math.min(
    inputTokens,
    firstNumber(
      usage.cache_creation_input_tokens,
      inputTokenDetails.cache_creation,
      inputTokenDetails.cache_write_tokens,
      inputDetails.cache_write_tokens,
      promptTokenDetails.cache_write_tokens,
    ),
  );
  const totalTokens = firstNumber(
    usage.total_tokens,
    usage.totalTokens,
    inputTokens + outputTokens,
    outputTokenDetails.total_tokens,
  );

  if (inputTokens + outputTokens + totalTokens === 0) return null;

  return {
    inputTokens,
    outputTokens,
    cachedTokens: Math.min(cachedTokens, inputTokens),
    ...(cacheWriteTokens ? { cacheWriteTokens } : {}),
    totalTokens: totalTokens || inputTokens + outputTokens,
    source,
  };
}

export function extractTokenUsageFromLLMResult(result: any): NormalizedTokenUsage | null {
  const directCandidates: Array<[any, string]> = [
    [result?.llmOutput?.tokenUsage, 'llmOutput.tokenUsage'],
    [result?.llmOutput?.usage, 'llmOutput.usage'],
  ];
  for (const [candidate, source] of directCandidates) {
    const usage = fromUsageObject(candidate, source);
    if (usage) return usage;
  }

  const estimated = fromUsageObject(
    result?.llmOutput?.estimatedTokenUsage,
    'llmOutput.estimatedTokenUsage',
  );
  const messageCandidates: Array<[any, string]> = [
    [result?.generations?.[0]?.[0]?.message?.usage_metadata, 'generations.message.usage_metadata'],
    [result?.generations?.[0]?.[0]?.message?.response_metadata?.usage, 'generations.message.response_metadata.usage'],
    [result?.generations?.[0]?.[0]?.message?.response_metadata?.token_usage, 'generations.message.response_metadata.token_usage'],
    [result?.generations?.[0]?.[0]?.generationInfo?.usage, 'generations.generationInfo.usage'],
    [result?.generations?.[0]?.[0]?.generationInfo?.token_usage, 'generations.generationInfo.token_usage'],
  ];
  for (const [candidate, source] of messageCandidates) {
    const reported = fromUsageObject(candidate, source);
    if (!reported) continue;
    if (!estimated) return reported;
    // Some streaming adapters sum the input token count on every chunk while
    // retaining the real output count on the final chunk. Keep the per-call
    // prompt estimate in that case; never discard its reported output tokens.
    if (reported.inputTokens > 0 &&
      reported.inputTokens <= Math.max(estimated.inputTokens * 2, estimated.inputTokens + 1_024)) {
      return reported;
    }
    const inputTokens = estimated.inputTokens || reported.inputTokens;
    const outputTokens = reported.outputTokens || estimated.outputTokens;
    const cachedTokens = reported.cachedTokens <= inputTokens
      ? reported.cachedTokens
      : Math.min(estimated.cachedTokens, inputTokens);
    return {
      inputTokens,
      outputTokens,
      cachedTokens,
      totalTokens: inputTokens + outputTokens,
      source: `${estimated.source}+${reported.source}`,
    };
  }
  return estimated;
}
