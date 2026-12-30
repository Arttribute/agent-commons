import { ModelProviderFactory } from './model-provider.factory';
import { MODEL_REGISTRY } from './model-registry';
describe('per-turn platform model selection', () => {
  const factory = new ModelProviderFactory();
  it('uses Sol when neither the agent nor the session selects a model', () => {
    const sol = { provider: 'openai', modelId: 'gpt-6.2-sol' };
    expect(factory.resolveSessionModel(undefined)).toMatchObject(sol);
    expect(factory.resolveSessionModel({ source: 'agent', modelId: 'gpt-5.5' })).toMatchObject(sol);
    const previous = { provider: 'openai' as const, modelId: 'gpt-5.5' };
    expect(factory.resolveSessionModel(undefined, previous)).toMatchObject(previous);
    expect(factory.resolveSessionModel({ source: 'session', ...previous })).toMatchObject(previous);
  });
  it('agent-inherited sessions follow the current agent model while explicit overrides stay fixed', () => {
    const agent = { provider: 'anthropic' as const, modelId: 'claude-sonnet-4-6', apiKey: 'agent-key' };
    expect(factory.resolveSessionModel({ source: 'agent', provider: 'openai', modelId: 'old-default' }, agent)).toMatchObject(agent);
    expect(factory.resolveSessionModel({ source: 'session', provider: 'openai', modelId: 'gpt-5.4-mini' }, agent)).toMatchObject({ provider: 'openai', modelId: 'gpt-5.4-mini', apiKey: undefined, baseUrl: undefined });
  });
  it('resolves a catalog model without copying supplied credentials or an arbitrary endpoint', () => {
    const model = MODEL_REGISTRY.find((m) => m.tier !== 'local')!;
    const selected = factory.resolveRunModel({
      provider: model.provider,
      modelId: model.modelId,
      apiKey: 'must-not-cross-provider',
      baseUrl: 'https://untrusted.invalid',
    });
    expect(selected).toEqual({
      provider: model.provider,
      modelId: model.modelId,
    });
  });
  it('rejects malformed or unavailable selections', () => {
    expect(() =>
      factory.resolveRunModel({ provider: 'custom', modelId: 'unknown' }),
    ).toThrow();
    expect(() => factory.resolveRunModel(null)).toThrow();
  });
  it('requires configured ModelArk chat and resolves it as a platform-billed model', () => {
    const originalEnv = process.env;
    const model = { provider: 'byteplus' as const, modelId: 'deepseek-v4-1-flash-261017' };
    const agent = { ...model, apiKey: 'agent-key', baseUrl: 'https://agent.invalid', temperature: 0.5 };
    try {
      process.env = { ...originalEnv, BYTEPLUS_ARK_API_KEY: '', ARK_API_KEY: '' };
      expect(() => factory.resolveRunModel(model)).toThrow('ModelArk is not configured');
      expect(() => factory.resolveSessionModel(undefined, agent)).toThrow('ModelArk is not configured');
      process.env.BYTEPLUS_ARK_API_KEY = 'fixture-key';
      expect(factory.resolveRunModel(agent)).toEqual(model);
      expect(factory.resolveSessionModel(undefined, agent)).toMatchObject({
        ...model, temperature: 0.5, apiKey: undefined, baseUrl: undefined,
      });
      expect(factory.resolveSessionModel({ name: model.modelId, apiKey: 'session-key' }, agent)).toMatchObject({
        ...model, apiKey: undefined, baseUrl: undefined,
      });
    } finally {
      process.env = originalEnv;
    }
  });
  it('keeps the hosted free endpoint private and caps its output', () => {
    const previousUrl = process.env.HOSTED_FREE_MODEL_BASE_URL;
    const previousKey = process.env.HOSTED_FREE_MODEL_API_KEY;
    try {
      delete process.env.HOSTED_FREE_MODEL_BASE_URL;
      delete process.env.HOSTED_FREE_MODEL_API_KEY;
      expect(() => factory.resolveRunModel({ provider: 'hosted-free', modelId: 'Qwen/Qwen3-1.7B-FP8' })).toThrow();
      process.env.HOSTED_FREE_MODEL_BASE_URL = 'http://free-model.internal/v1';
      process.env.HOSTED_FREE_MODEL_API_KEY = 'private-test-key';
      expect(factory.resolveRunModel({
        provider: 'hosted-free', modelId: 'Qwen/Qwen3-1.7B-FP8',
        apiKey: 'attacker-key', baseUrl: 'https://attacker.invalid', maxTokens: 99999,
      })).toEqual({ provider: 'hosted-free', modelId: 'Qwen/Qwen3-1.7B-FP8', maxTokens: 2048 });
    } finally {
      if (previousUrl === undefined) delete process.env.HOSTED_FREE_MODEL_BASE_URL;
      else process.env.HOSTED_FREE_MODEL_BASE_URL = previousUrl;
      if (previousKey === undefined) delete process.env.HOSTED_FREE_MODEL_API_KEY;
      else process.env.HOSTED_FREE_MODEL_API_KEY = previousKey;
    }
  });
});
