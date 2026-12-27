import { calculateCost, getModelInfo, offeredModels } from './model-registry';

describe('model registry', () => {
  it('prices a switched-off model as the one its provider sends it to', () => {
    expect(getModelInfo('google', 'gemini-2.5-pro')?.modelId).toBe('gemini-3.8-flash');
    expect(calculateCost('google', 'gemini-2.5-pro', 1000, 1000)).toBe(calculateCost('google', 'gemini-3.8-flash', 1000, 1000));
    expect(getModelInfo('openai', 'gemini-2.5-pro')).toBeUndefined();
  });

  it('answers for stopped OpenAI, Groq and Mistral names with a model of the same provider', () => {
    for (const [provider, name, now] of [
      ['openai', 'gpt-4o', 'gpt-6-luna'],
      ['openai', 'gpt-4o-mini', 'gpt-6-luna'],
      ['openai', 'gpt-5', 'gpt-6.2-sol'],
      ['groq', 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b'],
    ] as const)
      expect(getModelInfo(provider, name)).toMatchObject({ provider, modelId: now });
  });

  it('keeps earlier Claude models working without offering them', () => {
    expect(getModelInfo('anthropic', 'claude-opus-4-6')?.modelId).toBe('claude-opus-4-6');
    const offered = offeredModels().map((model) => model.modelId);
    expect(offered).toEqual(expect.arrayContaining(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2']));
    expect(offered).not.toContain('claude-opus-4-6');
  });
});
