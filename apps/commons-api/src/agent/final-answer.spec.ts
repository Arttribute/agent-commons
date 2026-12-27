import { answerMessage, dropRequestCopy } from './final-answer';

describe('answerMessage', () => {
  it('keeps the answer and drops the provider payload', () => {
    const message = {
      type: 'ai',
      data: {
        content: 'Hello',
        tool_calls: [],
        usage_metadata: { input_tokens: 3 },
        response_metadata: { model_name: 'gpt-5.4-mini', status: 'completed', incomplete_details: null, tools: [{ name: 'webSearch' }], instructions: 'secret' },
      },
    };
    const answer = answerMessage(message);
    expect(answer.data).toEqual({
      content: 'Hello',
      tool_calls: [],
      usage_metadata: { input_tokens: 3 },
      response_metadata: { model_name: 'gpt-5.4-mini', status: 'completed' },
    });
    expect(message.data.response_metadata.tools).toHaveLength(1);
  });

  it('leaves anything else alone', () => {
    expect(answerMessage(undefined)).toBeUndefined();
    const plain = { type: 'ai', data: { content: 'Hi' } };
    expect(answerMessage(plain)).toBe(plain);
  });
});

describe('dropRequestCopy', () => {
  it('keeps the answer and leaves out the repeated request', () => {
    const message = {
      response_metadata: {
        output: [{ type: 'message' }],
        usage: { input_tokens: 3 },
        tools: [{ name: 'weather' }],
        instructions: 'Be kind.',
      },
    };
    dropRequestCopy(message);
    expect(message.response_metadata).toEqual({
      output: [{ type: 'message' }],
      usage: { input_tokens: 3 },
    });
    expect(() => dropRequestCopy({})).not.toThrow();
  });
});
