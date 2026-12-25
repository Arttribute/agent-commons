import { z } from 'zod';

// Standard processing for short text. The API includes cache hits and writes in
// input_tokens. Only the aggregate amounts are retained by the credit service.
export function decisionUsage(response: unknown) {
  const count = z.number().int().nonnegative();
  const { usage } = z
    .object({
      usage: z.object({
        input_tokens: count.positive(),
        input_tokens_details: z
          .object({
            cached_tokens: count.default(0),
            cache_write_tokens: count.default(0),
          })
          .optional(),
      }),
    })
    .parse(response);
  const inputTokens = usage.input_tokens;
  const cachedTokens = usage.input_tokens_details?.cached_tokens ?? 0;
  const cacheWriteTokens = usage.input_tokens_details?.cache_write_tokens ?? 0;
  if (cachedTokens + cacheWriteTokens > inputTokens)
    throw Error('Inconsistent decision usage');
  return { inputTokens, cachedTokens, cacheWriteTokens };
}
export function decisionCost(
  usage: ReturnType<typeof decisionUsage>,
  perMillion: number,
) {
  const { inputTokens, cachedTokens, cacheWriteTokens } = usage;
  const regular = inputTokens - cachedTokens - cacheWriteTokens;
  return (
    (perMillion * (regular + cachedTokens * 0.1 + cacheWriteTokens * 1.25)) /
    1_000_000
  );
}
