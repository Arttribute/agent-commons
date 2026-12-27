import { ChatOpenAIResponses } from '@langchain/openai';

type InputItem = Record<string, unknown> & { type?: string };

/**
 * OpenAI keeps a copy of every answer for 30 days unless told not to, and holds
 * a streamed answer open for about a second after its last word while it does.
 * An agent paid that second on every model call, before each tool could start.
 *
 * Conversations are saved here, so no copy is needed there. The model's
 * reasoning is returned sealed instead and travels with the conversation, which
 * lets it pick up its own thinking after a tool call.
 */
export class UnstoredResponses extends ChatOpenAIResponses {
  override invocationParams(
    options: Parameters<ChatOpenAIResponses['invocationParams']>[0],
  ): ReturnType<ChatOpenAIResponses['invocationParams']> {
    const params = super.invocationParams(options);
    return {
      ...params,
      store: false,
      include: [
        ...new Set([
          ...(params.include ?? []),
          'reasoning.encrypted_content' as const,
        ]),
      ],
    };
  }

  // The two overloads differ only in whether the reply is streamed.
  override async completionWithRetry(request: any, options?: any): Promise<any> {
    const input = selfContained(request.input);
    try {
      return await super.completionWithRetry({ ...request, input }, options);
    } catch (error) {
      // Reasoning can only be read by the OpenAI account that made it. After a
      // change of key the conversation carries on without the old reasoning.
      if ((error as { code?: string })?.code !== 'invalid_encrypted_content')
        throw error;
      return super.completionWithRetry(
        { ...request, input: withoutReasoning(input) },
        options,
      );
    }
  }
}

const isReasoning = (item: InputItem) => item?.type === 'reasoning';

/**
 * Removes what only makes sense while OpenAI holds a copy: item ids, and
 * reasoning that older conversations refer to by id alone.
 */
export function selfContained(input: unknown): unknown {
  if (!Array.isArray(input)) return input;
  return (input as InputItem[])
    .filter((item) => !isReasoning(item) || item.encrypted_content)
    .map((item) => {
      if (item?.type !== 'message' && item?.type !== 'function_call')
        return item;
      const { id: _id, ...rest } = item;
      return rest;
    });
}

function withoutReasoning(input: unknown): unknown {
  return Array.isArray(input)
    ? (input as InputItem[]).filter((item) => !isReasoning(item))
    : input;
}
