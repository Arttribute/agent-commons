import { MEDIA_MODEL_REGISTRY } from '~/media/media-model.registry';
import { MODEL_REGISTRY, offeredModels } from '~/modules/model-provider/model-registry';
import { mediaPlan } from '~/partner/media-plan';
import { catalog, makers, modelList } from './catalog';
import { findMedia, mediaId } from './access';

const keys = ['OPENAI_API_KEY', 'GOOGLE_API_KEY', 'KLING_ACCESS_KEY', 'KLING_SECRET_KEY', 'BYTEPLUS_ARK_API_KEY', 'ANTHROPIC_API_KEY'];
const before = { ...process.env };
const configure = (names: string[]) => {
  for (const name of keys) delete process.env[name];
  for (const name of names) process.env[name] = 'test';
};
afterAll(() => {
  process.env = before;
});

describe('model catalog', () => {
  it('prices the same page summary with the Studio meter independently of API prices', async () => {
    configure(['OPENAI_API_KEY']);
    const env = process.env;
    try {
      process.env = { ...env, CREDIT_UNITS_PER_USD: '1000', MODEL_COST_MARKUP: '2' };
      const list = await modelList();
      const sol = list.find((model) => model.id === 'gpt-6.2-sol')!;
      expect(sol.studioCredits).toEqual({
        inputTokens: 750, outputTokens: 250, inputPerMillion: 4000, outputPerMillion: 20000, credits: 8,
      });
      expect((await catalog()).models.find((model) => model.id === sol.id)?.studioCredits).toEqual(sol.studioCredits);
      expect(list.find((model) => model.id === 'gpt-6.2-astra')?.studioCredits?.credits).toBe(32);
      expect(list.filter((model) => model.access !== 'ready' || model.tier === 'free')
        .every((model) => model.studioCredits === undefined)).toBe(true);
      process.env.MODEL_COST_MARKUP = '1.1';
      const changed = (await modelList()).find((model) => model.id === sol.id)!;
      expect(changed.studioCredits?.credits).toBe(5);
      expect(changed.inputPricePer1kTokens).toBe(sol.inputPricePer1kTokens);
    } finally {
      process.env = env;
    }
  });

  it('names the default model and the stopped models each one answers for', async () => {
    configure(keys);
    const list = await modelList();
    expect(list.filter((model) => model.default).map((model) => model.modelId)).toEqual(['gpt-6.2-sol']);
    expect((await catalog()).defaultModel).toBe('gpt-6.2-sol');
    expect(list.find((model) => model.modelId === 'gpt-6-luna')?.replaces).toContain('gpt-4o');
    // A stopped name moves to one model of the same provider, and is not offered itself.
    const names = list.flatMap((model) => model.replaces.map((name) => `${model.provider}/${name}`));
    expect(new Set(names).size).toBe(names.length);
    expect(list.filter((model) => names.includes(`${model.provider}/${model.modelId}`))).toEqual([]);
  });

  it('has every model from every provider, described and priced', async () => {
    configure(keys);
    const { models, makers: listed } = await catalog();
    const ids = models.map((model) => model.id);
    expect(new Set(ids).size).toBe(ids.length);
    const missing = [
      ...offeredModels().filter((model) => model.provider !== 'hosted-free').map((model) => model.modelId),
      ...MEDIA_MODEL_REGISTRY.filter((model) => !model.pricing.requiresOverride).map(mediaId),
    ].filter((id) => !ids.includes(id));
    expect(missing).toEqual([]);
    for (const model of models) {
      expect([model.id, model.description.length > 15]).toEqual([model.id, true]);
      if (model.access === 'ready') expect([model.id, model.prices.length > 0]).toEqual([model.id, true]);
      for (const price of model.prices) expect([model.id, price.usd > 0]).toEqual([model.id, true]);
      expect(model.makerName).toBe(makers[model.maker]);
    }
    expect(listed.map((maker) => maker.id)).toEqual(expect.arrayContaining(['openai', 'anthropic', 'google', 'deepseek', 'bytedance', 'meta', 'mistral', 'qwen', 'kling']));
  });

  it('says what runs now and what needs your own key', async () => {
    configure(['OPENAI_API_KEY']);
    const { models } = await catalog();
    const of = (id: string) => models.find((model) => model.id === id);
    expect(of('gpt-6.2-sol')).toMatchObject({ access: 'ready', endpoint: { path: '/v1/chat/completions' } });
    expect(of('gpt-5.5')).toMatchObject({ access: 'ready', endpoint: { path: '/v1/chat/completions' } });
    expect(of('claude-opus-5-6')).toMatchObject({ access: 'own_key' });
    expect(of('kling-v3')).toBeUndefined();
    expect(of('gpt-image-2.6-flare')).toMatchObject({ kind: 'image', access: 'ready' });
  });

  it('does not offer a stopped or earlier model, and still finds it by name', async () => {
    configure(keys);
    const ids = [...(await catalog()).models, ...(await modelList())].map((model) => model.id);
    for (const id of ['gpt-4o', 'gpt-4o-mini', 'claude-sonnet-4-6', 'llama-3.3-70b-versatile', 'gpt-image-2', 'gpt-4o-mini-tts', 'sora-2', 'whisper-1', 'gpt-4o-mini-transcribe'])
      expect(ids).not.toContain(id);
    expect(findMedia('gpt-image-2')?.modelId).toBe('gpt-image-2.6-flare');
    expect(findMedia('openai:audio:gpt-4o-mini-tts')?.modelId).toBe('gpt-realtime-2.1-mini');
  });

  it('publishes only customer prices', async () => {
    configure(keys);
    const text = JSON.stringify([await catalog(), await modelList()]);
    expect(text).not.toMatch(/margin|markup|providerCost|sourceUrl|multiplier/i);
    for (const model of await modelList()) {
      const own = MODEL_REGISTRY.find((entry) => entry.modelId === model.id && entry.provider === model.provider)!;
      if (own.outputPricePer1kTokens) expect(model.outputPricePer1kTokens).not.toBe(own.outputPricePer1kTokens);
      expect(model).toMatchObject({ object: 'model', id: own.modelId, owned_by: expect.any(String) });
    }
  });

  it('can plan a job for every media model it lists, with its default settings', async () => {
    configure(keys);
    const { models } = await catalog();
    const list = models.filter((model) => model.endpoint.path === '/v1/runtime/media');
    expect(list.length).toBeGreaterThan(25);
    for (const model of list) {
      const plan = mediaPlan({ id: 'abc12345-a0aa-4222-8bcc-000000000001', model: model.id, prompt: 'A small ship at sea', maxCostUsd: 20 });
      expect(plan.model).toBe(findMedia(model.id));
      expect([model.id, plan.ceiling > 0]).toEqual([model.id, true]);
    }
  });
});
