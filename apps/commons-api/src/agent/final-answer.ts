/** What callers can use from a provider's answer. The rest repeats the request. */
const kept = ['model_provider', 'model_name', 'finish_reason', 'status', 'incomplete_details', 'estimatedTokenUsage'];

/**
 * The last message of a run, as it is sent to the caller. Providers attach
 * their whole raw response, which lists every tool definition again and can be
 * a hundred times longer than the answer.
 */
export function answerMessage<T extends object | undefined>(message: T): T {
  const data = (message as { data?: Record<string, unknown> } | undefined)?.data;
  const raw = data?.response_metadata;
  if (!raw || typeof raw !== 'object') return message;
  const response_metadata = Object.fromEntries(
    Object.entries(raw).filter(([name, value]) => kept.includes(name) && value !== null),
  );
  return { ...message, data: { ...data, response_metadata } } as T;
}

/**
 * OpenAI's raw reply also repeats the request. The tool list alone can be a
 * hundred times longer than the answer, and a run's state, which is saved after
 * every step, held one copy for each model call so far.
 */
export function dropRequestCopy(message: { response_metadata?: unknown }) {
  const raw = message.response_metadata as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== 'object') return;
  delete raw.tools;
  delete raw.instructions;
}
