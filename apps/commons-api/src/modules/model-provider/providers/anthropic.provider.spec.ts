import { ChatAnthropic } from '@langchain/anthropic';
import { buildAnthropicModel } from './anthropic.provider';

jest.mock('@langchain/anthropic', () => ({ ChatAnthropic: jest.fn() }));

const request = (modelId: string, reasoningEffort?: 'low' | 'medium' | 'high') => {
  buildAnthropicModel({ provider: 'anthropic', modelId, apiKey: 'test', temperature: 0.7, topP: 1, reasoningEffort });
  return jest.mocked(ChatAnthropic).mock.lastCall![0] as Record<string, any>;
};

describe('Claude requests', () => {
  // Agents save a temperature and top P by default, and thinking refuses both.
  it.each(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-sonnet-4-6'])('%s thinks without sampling settings', (modelId) => {
    const body = request(modelId, 'medium');
    expect(body.thinking.type).toBe('adaptive');
    expect(body.outputConfig).toEqual({ effort: 'medium' });
    expect([body.temperature, body.topP]).toEqual([undefined, undefined]);
  });

  it('always asks the 5 family for adaptive thinking', () => {
    expect(request('claude-opus-5-6').thinking).toMatchObject({ type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
  });

  it('keeps sampling settings on a model that is not thinking', () => {
    expect(request('claude-sonnet-4-6', 'low')).toMatchObject({ temperature: 0.7, topP: 1 });
  });
});
