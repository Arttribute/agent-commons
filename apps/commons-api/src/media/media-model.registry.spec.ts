import {
  actualMediaCostFromUsage,
  DEFAULT_OPENAI_IMAGE_MODEL,
  estimateMediaCost,
  getMediaModel,
  isMediaModelPriceConfigured,
  MEDIA_MODEL_REGISTRY,
  mediaUnitPrice,
} from './media-model.registry';
import { seedanceReferenceRoles } from './seedance';

describe('media model registry', () => {
  const originalKlingOverride = process.env.KLING_MEDIA_PRICE_USD_JSON;
  const originalBytePlusOverride = process.env.BYTEPLUS_MEDIA_PRICE_USD_JSON;

  afterEach(() => {
    if (originalKlingOverride === undefined) {
      delete process.env.KLING_MEDIA_PRICE_USD_JSON;
    } else {
      process.env.KLING_MEDIA_PRICE_USD_JSON = originalKlingOverride;
    }
    if (originalBytePlusOverride === undefined) {
      delete process.env.BYTEPLUS_MEDIA_PRICE_USD_JSON;
    } else {
      process.env.BYTEPLUS_MEDIA_PRICE_USD_JSON = originalBytePlusOverride;
    }
  });

  it('uses stable model keys when an upstream model id spans media kinds', () => {
    const image = getMediaModel('kling', 'kling:image:kling-v3-omni');
    const video = getMediaModel('kling', 'kling:video:kling-v3-omni');

    expect(image.kind).toBe('image');
    expect(video.kind).toBe('video');
    expect(image.modelId).toBe(video.modelId);
    expect(() => getMediaModel('kling', 'kling-v3-omni')).toThrow(
      'Unsupported or ambiguous',
    );
  });

  it('contains only unique Commons model keys', () => {
    const keys = MEDIA_MODEL_REGISTRY.map((model) => model.modelKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('does not offer the retired Seedance 1.5 Pro model', () => {
    const modelId = 'seedance-1-5-pro-251215';
    const modelKey = `byteplus:video:${modelId}`;
    expect(MEDIA_MODEL_REGISTRY.some((model) => model.modelId === modelId)).toBe(false);
    expect(() => getMediaModel('byteplus', modelKey, 'video')).toThrow(
      'Unsupported or ambiguous',
    );
    expect(() => getMediaModel('byteplus', modelId, 'video')).toThrow(
      'Unsupported or ambiguous',
    );
  });

  it('quotes GPT Image 2 from the selected quality and aspect ratio', () => {
    const model = getMediaModel('openai', 'openai:image:gpt-image-2');

    expect(
      estimateMediaCost(
        model,
        'create a product image',
        { quality: 'high', aspectRatio: '3:2' },
        [],
      ),
    ).toBe(0.33);
    expect(model.pricing.settlement).toBe('provider_usage');
  });

  it('offers both current Image 2.5 models without changing saved Image 2 keys', () => {
    expect(DEFAULT_OPENAI_IMAGE_MODEL).toBe('gpt-image-2.5-flare');
    for (const id of ['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst']) {
      const model = getMediaModel('openai', `openai:image:${id}`);
      expect(model.operations).toEqual(['generate', 'transform']);
      expect(model.pricing.settlement).toBe('provider_usage');
      expect(isMediaModelPriceConfigured(model)).toBe(true);
      expect(estimateMediaCost(model, 'Campaign background', { quality: 'high', aspectRatio: '3:2' })).toBe(0.33);
      expect(estimateMediaCost(model, 'Campaign background', { quality: 'high', aspectRatio: 'auto' })).toBe(0.33);
    }
    expect(getMediaModel('openai', 'openai:image:gpt-image-2').modelId).toBe('gpt-image-2');
  });

  it('offers Image 2.6 generation and reference edits without raising the platform default', () => {
    expect(DEFAULT_OPENAI_IMAGE_MODEL).toBe('gpt-image-2.5-flare');
    for (const id of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']) {
      const model = getMediaModel('openai', `openai:image:${id}`);
      expect(model.operations).toEqual(['generate', 'transform']);
      expect(model.maxInputs).toBe(16);
      expect(isMediaModelPriceConfigured(model)).toBe(true);
      expect(estimateMediaCost(model, 'Game character', { quality: 'medium', aspectRatio: '1:1' })).toBe(0.06);
      expect(model.pricing.settlement).toBe('provider_usage');
    }
  });

  it('keeps legacy Sora models visibly time-bounded and priced per second', () => {
    const model = getMediaModel('openai', 'openai:video:sora-2-pro');

    expect(model.badges).toContain('retires 24 Sep 2026');
    expect(
      estimateMediaCost(model, 'create a video', { durationSeconds: 8 }, []),
    ).toBeCloseTo(2.4);
  });

  it('includes OpenAI text and output-audio token costs in TTS quotes', () => {
    const model = getMediaModel(
      'openai',
      'openai:audio:gpt-4o-mini-tts',
    );
    const prompt = 'A'.repeat(60);

    expect(estimateMediaCost(model, prompt, {}, [])).toBeCloseTo(
      4 * 25 * 0.000012 + (15 * 0.6) / 1_000_000,
    );
  });

  it('prices Kling video by duration, resolution, audio, and video input', () => {
    const model = getMediaModel('kling', 'kling:video:kling-v3-omni');

    expect(
      mediaUnitPrice(
        model,
        { resolution: '1080p', nativeAudio: false },
        ['video'],
      ),
    ).toBe(0.168);
    expect(
      estimateMediaCost(
        model,
        'continue this shot',
        { resolution: '1080p', nativeAudio: false, durationSeconds: 10 },
        ['video'],
      ),
    ).toBeCloseTo(1.68);
  });

  it('reconciles Seedance estimates against provider completion tokens', () => {
    const model = getMediaModel(
      'byteplus',
      'byteplus:video:dreamina-seedance-2-0-260128',
    );

    expect(
      actualMediaCostFromUsage(
        model,
        { completionTokens: 250_000, unitPriceUsd: 7 },
        99,
      ),
    ).toBe(1.75);
  });

  it('quotes Seedance 2.5 and Flash from their published ModelArk rates', () => {
    delete process.env.BYTEPLUS_MEDIA_PRICE_USD_JSON;
    const full = getMediaModel('byteplus', 'dreamina-seedance-2-5-260628');
    const flash = getMediaModel('byteplus', 'dreamina-seedance-2-5-flash-261115');

    expect(isMediaModelPriceConfigured(full)).toBe(true);
    expect(isMediaModelPriceConfigured(flash)).toBe(true);
    expect(estimateMediaCost(full, 'Make a clip', {})).toBeCloseTo(1.1556);
    expect(estimateMediaCost(flash, 'Make a clip', {})).toBeCloseTo(0.756);
    expect(estimateMediaCost(full, 'Make a clip', { resolution: '1080p' })).toBeCloseTo(2.8431);
    expect(estimateMediaCost(full, 'Use this clip', { resolution: '1080p' }, ['video'])).toBeCloseTo(11.907);
    expect(flash.settings.find((field) => field.key === 'resolution')?.options?.map((option) => option.value)).toEqual(['480p', '720p']);
  });

  it('validates Seedance reference modes and model-specific input limits', () => {
    const flash = getMediaModel('byteplus', 'dreamina-seedance-2-5-flash-261115');
    const old = getMediaModel('byteplus', 'dreamina-seedance-2-0-260128');
    expect(seedanceReferenceRoles(flash, {}, ['image'])).toEqual(['first_frame']);
    expect(seedanceReferenceRoles(flash, { referenceMode: 'reference' }, ['image'])).toEqual(['reference_image']);
    expect(seedanceReferenceRoles(flash, {}, ['audio'])).toEqual(['reference_audio']);
    expect(() => seedanceReferenceRoles(old, {}, ['audio'])).toThrow('requires an image or video');
    expect(() => seedanceReferenceRoles(flash, { referenceMode: 'first_last' }, ['image', 'video'])).toThrow('exactly two images');
    expect(() => seedanceReferenceRoles(flash, {}, Array(6).fill('video'))).toThrow('at most 5 video');
  });

  it('quotes Seedream 5.5 image tiers and reference charges', () => {
    delete process.env.BYTEPLUS_MEDIA_PRICE_USD_JSON;
    const model = getMediaModel('byteplus', 'dola-seedream-5-5-261028');
    expect(model.maxInputs).toBe(10);
    expect(estimateMediaCost(model, 'Make a graphic', { imageSize: '1.5K' })).toBeCloseTo(0.02);
    expect(estimateMediaCost(model, 'Edit these images', { imageSize: '2K' }, ['image', 'image'])).toBeCloseTo(0.051);
    expect(estimateMediaCost(model, 'Make a graphic', { imageSize: '4K' })).toBeCloseTo(0.079);
  });

  it('quotes Flash at a flat output rate and bills Pro references after the first at every resolution', () => {
    delete process.env.BYTEPLUS_MEDIA_PRICE_USD_JSON;
    const flash = getMediaModel('byteplus', 'dola-seedream-5-0-flash-260915');
    const pro = getMediaModel('byteplus', 'dola-seedream-5-0-pro-260628');
    expect(flash.maxInputs).toBe(10);
    expect(estimateMediaCost(flash, 'Blend these images', { imageSize: '2K' }, ['image', 'image'])).toBeCloseTo(0.018);
    expect(estimateMediaCost(pro, 'Blend these images', { imageSize: '1K' }, ['image', 'image'])).toBeCloseTo(0.048);
  });

  it('keeps price-gated models unavailable until an explicit override exists', () => {
    const model = getMediaModel('kling', 'kling:image:kling-image-o1');
    delete process.env.KLING_MEDIA_PRICE_USD_JSON;
    expect(isMediaModelPriceConfigured(model)).toBe(false);

    process.env.KLING_MEDIA_PRICE_USD_JSON = JSON.stringify({
      [model.modelKey]: 0.08,
    });
    expect(isMediaModelPriceConfigured(model)).toBe(true);
    expect(estimateMediaCost(model, 'create an image', {}, [])).toBe(0.08);
  });
});
