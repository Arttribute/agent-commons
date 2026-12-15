import { BadRequestException } from '@nestjs/common';
import type { MediaModelDescriptor, MediaSettingField } from './media.types';
import { estimateSeedanceTokens, SEEDANCE_MODELS } from './seedance';

const GOOGLE_PRICING = 'https://ai.google.dev/gemini-api/docs/pricing';
const KLING_PRICING = 'https://kling.ai/document-api/productBilling/billingMethod';
const BYTEPLUS_PRICING = 'https://docs.byteplus.com/en/docs/modelark/model-pricing';
export const DEFAULT_OPENAI_IMAGE_MODEL = 'gpt-image-2.5-flare';
export const SEEDREAM_55_MODEL_ID = 'dola-seedream-5-5-261028';
const SEEDREAM_50_PRO_MODEL_ID = 'dola-seedream-5-0-pro-260628';
const SEEDREAM_50_FLASH_MODEL_ID = 'dola-seedream-5-0-flash-260915';

const OPENAI_PRICING = 'https://developers.openai.com/api/docs/pricing';
const OPENAI_SORA_DOCS = 'https://developers.openai.com/api/reference/typescript/resources/videos/methods/create';

const options = (values: string[]) => values.map((value) => ({ label: value, value }));
const ASPECT_RATIOS = options(['auto', '1:1', '3:2', '2:3', '4:3', '3:4', '4:5', '5:4', '16:9', '9:16', '21:9']);
const aspect = (allowed = ASPECT_RATIOS): MediaSettingField => ({ key: 'aspectRatio', label: 'Aspect ratio', type: 'select', default: allowed[0]?.value ?? '1:1', options: allowed });
const resolution = (values: string[], initial = values[0]): MediaSettingField => ({ key: 'resolution', label: 'Resolution', type: 'select', default: initial, options: options(values) });
const duration = (values: number[], initial = values[0]): MediaSettingField => ({ key: 'durationSeconds', label: 'Duration', type: 'select', default: String(initial), options: values.map((value) => ({ label: `${value} seconds`, value: String(value) })) });
const nativeAudio: MediaSettingField = { key: 'nativeAudio', label: 'Native audio', type: 'boolean', default: true, help: 'Generate synchronized audio with the video.' };

const GOOGLE_IMAGE_SETTINGS: MediaSettingField[] = [
  aspect(ASPECT_RATIOS.filter((value) => value.value !== 'auto')),
  { key: 'imageSize', label: 'Resolution', type: 'select', default: '1K', options: options(['0.5K', '1K', '2K', '4K']) },
];
const GOOGLE_VIDEO_SETTINGS: MediaSettingField[] = [aspect(options(['16:9', '9:16'])), duration([4, 6, 8], 8), resolution(['720p', '1080p', '4k'], '720p')];
const KLING_VIDEO_SETTINGS: MediaSettingField[] = [aspect(options(['16:9', '9:16', '1:1'])), duration([5, 10, 15], 5), resolution(['720p', '1080p', '4k'], '1080p'), nativeAudio];
const fixedPrice = (unit: MediaModelDescriptor['pricing']['unit'], usd: number, note: string, sourceUrl: string, extra: Partial<MediaModelDescriptor['pricing']> = {}): MediaModelDescriptor['pricing'] => ({ unit, usd, note, sourceUrl, settlement: 'catalog', ...extra });
const usagePrice = (unit: MediaModelDescriptor['pricing']['unit'], usd: number, note: string, sourceUrl: string, extra: Partial<MediaModelDescriptor['pricing']> = {}): MediaModelDescriptor['pricing'] => ({ unit, usd, note, sourceUrl, settlement: 'provider_usage', ...extra });

const openaiModels: MediaModelDescriptor[] = [
  ...[
    ['gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst', 'Detailed image generation and precise reference-based editing.', ['OpenAI', 'current', 'precise edits', 'transparent PNG']],
    ['gpt-image-2.6-flare', 'GPT Image 2.6 Flare', 'Fast image generation and editing.', ['OpenAI', 'current', 'edits', 'transparent PNG']],
    ['gpt-image-2.5-flare', 'GPT Image 2.5 Flare', 'Fast, high-quality everyday image generation and editing.', ['OpenAI', 'current', 'default', 'edits', 'transparent PNG']],
    ['gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst', 'Precise image editing and high-quality generation.', ['OpenAI', 'current', 'precise edits', 'transparent PNG']],
    ['gpt-image-2', 'GPT Image 2', 'Previous-generation OpenAI image generation and reference-based editing.', ['OpenAI', 'edits', 'transparent PNG']],
  ].map(([modelId, displayName, description, badges]) => ({
    modelKey: `openai:image:${modelId}`, provider: 'openai', modelId: String(modelId), displayName: String(displayName),
    description: String(description), kind: 'image' as const, operations: ['generate', 'transform'] as MediaModelDescriptor['operations'], inputKinds: ['image'] as MediaModelDescriptor['inputKinds'], maxInputs: 16, tier: 'frontier' as const, async: false,
    settings: [
      aspect(options(['1:1', '3:2', '2:3', 'auto'])),
      { key: 'quality', label: 'Quality', type: 'select' as const, default: 'medium', options: options(['low', 'medium', 'high']) },
      { key: 'background', label: 'Background', type: 'select' as const, default: 'auto', options: options(['auto', 'opaque', 'transparent']) },
    ],
    pricing: usagePrice('request', 0.06, 'authorization estimate; final charge reconciles text/image input and image output tokens', OPENAI_PRICING, {
      variants: {
        'low:1024x1024': 0.02, 'low:1536x1024': 0.03, 'low:1024x1536': 0.03,
        'medium:1024x1024': 0.06, 'medium:1536x1024': 0.09, 'medium:1024x1536': 0.09,
        'high:1024x1024': 0.22, 'high:1536x1024': 0.33, 'high:1024x1536': 0.33,
      },
    }),
    badges: badges as string[],
  })),
  {
    modelKey: 'openai:audio:gpt-4o-mini-tts', provider: 'openai', modelId: 'gpt-4o-mini-tts', displayName: 'GPT-4o mini TTS',
    description: 'Natural, instruction-guided text-to-speech.', kind: 'audio', operations: ['generate'], inputKinds: [], maxInputs: 0, tier: 'fast', async: false,
    settings: [
      { key: 'voice', label: 'Voice', type: 'select', default: 'coral', options: options(['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse', 'marin', 'cedar']) },
      { key: 'instructions', label: 'Delivery', type: 'text', default: 'Speak clearly and naturally.' },
      { key: 'format', label: 'Format', type: 'select', default: 'mp3', options: options(['mp3', 'wav', 'aac', 'opus']) },
    ],
    pricing: fixedPrice('audio_token', 0.000012, '$12 per 1M output audio tokens plus $0.60 per 1M input text tokens', OPENAI_PRICING),
    badges: ['OpenAI', 'instruction guided'],
  },
  ...[
    ['sora-2', 'Sora 2', 'Legacy video generation with synchronized audio.', 'standard', 0.1],
    ['sora-2-pro', 'Sora 2 Pro', 'Legacy higher-fidelity video generation with synchronized audio.', 'frontier', 0.3],
  ].map(([modelId, displayName, description, tier, usd]) => ({
    modelKey: `openai:video:${modelId}`, provider: 'openai', modelId: String(modelId), displayName: String(displayName), description: String(description), kind: 'video' as const,
    operations: ['generate'] as ('generate')[], inputKinds: [] as MediaModelDescriptor['inputKinds'], maxInputs: 0, tier: tier as MediaModelDescriptor['tier'], async: true,
    settings: [aspect(options(['16:9', '9:16'])), duration([4, 8, 12], 8), resolution(['720p'], '720p')],
    pricing: fixedPrice('second', Number(usd), 'per generated second at 720p; API retires September 24, 2026', OPENAI_SORA_DOCS),
    badges: ['OpenAI', 'native audio', 'retires 24 Sep 2026'],
  })),
];

const googleModels: MediaModelDescriptor[] = [
  {
    modelKey: 'google:image:gemini-3.1-flash-lite-image', provider: 'google', modelId: 'gemini-3.1-flash-lite-image', displayName: 'Nano Banana 2 Lite',
    description: 'Fast, cost-efficient image generation and editing.', kind: 'image', operations: ['generate', 'transform'], inputKinds: ['image'], maxInputs: 14, tier: 'fast', async: false,
    settings: GOOGLE_IMAGE_SETTINGS.filter((field) => field.key !== 'imageSize'), pricing: fixedPrice('image', 0.0336, '1K image, standard tier', GOOGLE_PRICING), badges: ['SynthID', '1K'],
  },
  {
    modelKey: 'google:image:gemini-3.1-flash-image', provider: 'google', modelId: 'gemini-3.1-flash-image', displayName: 'Nano Banana 2',
    description: 'High-quality image creation, references, and edits.', kind: 'image', operations: ['generate', 'transform'], inputKinds: ['image'], maxInputs: 14, tier: 'standard', async: false,
    settings: GOOGLE_IMAGE_SETTINGS, pricing: fixedPrice('image', 0.067, '1K image, standard tier', GOOGLE_PRICING), badges: ['SynthID', 'up to 4K'],
  },
  {
    modelKey: 'google:image:gemini-3-pro-image', provider: 'google', modelId: 'gemini-3-pro-image', displayName: 'Nano Banana Pro',
    description: 'Precision control, text rendering, and brand consistency.', kind: 'image', operations: ['generate', 'transform'], inputKinds: ['image'], maxInputs: 14, tier: 'frontier', async: false,
    settings: GOOGLE_IMAGE_SETTINGS, pricing: fixedPrice('image', 0.134, '1K/2K image, standard tier', GOOGLE_PRICING), badges: ['SynthID', 'up to 4K'],
  },
  ...[
    ['veo-3.1-lite-generate-preview', 'Veo 3.1 Lite', 'Fast generation and image-to-video with native audio.', 'fast', 0.05],
    ['veo-3.1-fast-generate-preview', 'Veo 3.1 Fast', 'High-speed cinematic generation with native audio.', 'standard', 0.1],
    ['veo-3.1-generate-preview', 'Veo 3.1', 'Premium cinematic generation with advanced controls.', 'frontier', 0.4],
  ].map(([modelId, displayName, description, tier, usd]) => ({
    modelKey: `google:video:${modelId}`, provider: 'google', modelId: String(modelId), displayName: String(displayName), description: String(description), kind: 'video' as const,
    operations: ['generate', 'transform'] as ('generate' | 'transform')[], inputKinds: ['image'] as ('image')[], maxInputs: 2, tier: tier as MediaModelDescriptor['tier'], async: true,
    settings: String(modelId).includes('lite') ? GOOGLE_VIDEO_SETTINGS.map((field) => field.key === 'resolution' ? resolution(['720p', '1080p'], '720p') : field) : GOOGLE_VIDEO_SETTINGS,
    pricing: fixedPrice('second', Number(usd), 'per generated second with audio', GOOGLE_PRICING), badges: ['native audio', ...(String(modelId).includes('lite') ? [] : ['up to 4K'])],
  })),
  {
    modelKey: 'google:audio:gemini-3.1-flash-tts-preview', provider: 'google', modelId: 'gemini-3.1-flash-tts-preview', displayName: 'Gemini 3.1 Speech',
    description: 'Controllable speech with voice, style, pacing, and tone.', kind: 'audio', operations: ['generate'], inputKinds: [], maxInputs: 0, tier: 'standard', async: false,
    settings: [{ key: 'voice', label: 'Voice', type: 'select', default: 'Kore', options: options(['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Leda', 'Orus', 'Zephyr']) }],
    pricing: fixedPrice('audio_token', 0.00002, '$20 per 1M output audio tokens; about 25 tokens/second', GOOGLE_PRICING),
  },
  ...[
    ['lyria-3-clip-preview', 'Lyria 3 Clip', 'Thirty-second musical clips, loops, and previews.', 'fast', 0.04],
    ['lyria-3-pro-preview', 'Lyria 3 Pro', 'Full-length music with coherent structure and image guidance.', 'frontier', 0.08],
  ].map(([modelId, displayName, description, tier, usd]) => ({
    modelKey: `google:music:${modelId}`, provider: 'google', modelId: String(modelId), displayName: String(displayName), description: String(description), kind: 'music' as const,
    operations: ['generate'] as ('generate')[], inputKinds: ['image'] as ('image')[], maxInputs: 1, tier: tier as MediaModelDescriptor['tier'], async: false, settings: [],
    pricing: fixedPrice('request', Number(usd), 'per generation request', GOOGLE_PRICING), badges: ['48 kHz stereo'],
  })),
];

const klingVideoModels: MediaModelDescriptor[] = [
  ['kling-v3-turbo', 'Kling 3.0 Turbo', 'Fast native-audio video generation.', 'fast', { '720p:audio': 0.112, '1080p:audio': 0.14 }],
  ['kling-v3', 'Kling 3.0', 'Cinematic video, multi-shot narratives, and native audio.', 'frontier', { '720p:silent': 0.084, '1080p:silent': 0.112, '4k:silent': 0.42, '720p:audio': 0.126, '1080p:audio': 0.168, '4k:audio': 0.42 }],
  ['kling-v3-omni', 'Kling 3.0 Omni', 'Multimodal image/video references, elements, storyboards, and audio.', 'frontier', { '720p:silent': 0.084, '1080p:silent': 0.112, '4k:silent': 0.42, '720p:audio': 0.112, '1080p:audio': 0.14, '4k:audio': 0.42, '720p:video:silent': 0.126, '1080p:video:silent': 0.168, '4k:video:silent': 0.42 }],
  ['kling-video-o1', 'Kling Video O1', 'Unified instruction-based generation and video transformation.', 'frontier', { '720p:silent': 0.084, '1080p:silent': 0.112, '720p:video:silent': 0.126, '1080p:video:silent': 0.168 }],
  ['kling-v2-6', 'Kling 2.6', 'Production video generation with optional native audio.', 'standard', { '720p:silent': 0.042, '1080p:silent': 0.07, '1080p:audio': 0.14 }],
  ['kling-v2-5-turbo', 'Kling 2.5 Turbo', 'Efficient silent video generation.', 'fast', { '720p:silent': 0.042, '1080p:silent': 0.07 }],
].map(([modelId, displayName, description, tier, variants]) => ({
  modelKey: `kling:video:${modelId}`, provider: 'kling', modelId: String(modelId), displayName: String(displayName), description: String(description), kind: 'video' as const,
  operations: ['generate', 'transform'] as ('generate' | 'transform')[], inputKinds: ['image', 'video'] as ('image' | 'video')[], maxInputs: String(modelId).includes('omni') ? 10 : 2,
  tier: tier as MediaModelDescriptor['tier'], async: true,
  settings: String(modelId) === 'kling-v2-5-turbo' ? KLING_VIDEO_SETTINGS.filter((field) => field.key !== 'nativeAudio' && field.key !== 'resolution').concat(resolution(['720p', '1080p'], '1080p')) : KLING_VIDEO_SETTINGS,
  pricing: fixedPrice('second', Math.max(...Object.values(variants as Record<string, number>)), 'per generated second; rate varies by resolution, input, and audio', KLING_PRICING, { variants: variants as Record<string, number> }),
  badges: String(modelId).includes('v3') || String(modelId).includes('2-6') ? ['native audio'] : [],
}));

const klingImageModels: MediaModelDescriptor[] = [
  ['kling-image-o1', 'Kling Image O1', 'Instruction-led image creation and precise multi-reference edits.', 'standard'],
  ['kling-v3-omni', 'Kling Image 3.0 Omni', 'Native 4K image generation, consistent subjects, and series.', 'frontier'],
].map(([modelId, displayName, description, tier]) => ({
  modelKey: `kling:image:${modelId}`, provider: 'kling', modelId: String(modelId), displayName: String(displayName), description: String(description), kind: 'image' as const,
  operations: ['generate', 'transform'] as ('generate' | 'transform')[], inputKinds: ['image'] as ('image')[], maxInputs: 10, tier: tier as MediaModelDescriptor['tier'], async: true,
  settings: [aspect(ASPECT_RATIOS), { key: 'imageSize', label: 'Resolution', type: 'select' as const, default: '2k', options: options(['1k', '2k', '4k']) }],
  pricing: fixedPrice('image', 0, 'Provider tariff must be configured before use', KLING_PRICING, { requiresOverride: true }), badges: ['up to 4K'],
}));

const seedreamModels: MediaModelDescriptor[] = ([
  [SEEDREAM_55_MODEL_ID, 'Seedream 5.5', 'Image generation and reference-based editing with native transparency and up to 4K output.', 'frontier', 0.02, ['1K', '1.5K', '2K', '4K'], 10],
  [SEEDREAM_50_FLASH_MODEL_ID, 'Seedream 5.0 Flash', 'Fast, economical image generation and reference-based editing.', 'fast', 0.018, ['1K', '1.5K', '2K'], 10],
  [SEEDREAM_50_PRO_MODEL_ID, 'Seedream 5.0 Pro', 'High-precision editing with spatial marks and coordinates.', 'frontier', 0.045, ['1K', '1.5K', '2K'], 10],
  ['seedream-5-0-lite-260128', 'Seedream 5.0 Lite', 'Fast generation and multi-reference fusion.', 'fast', 0.035, ['2K', '3K', '4K'], 14],
  ['seedream-4-5-251128', 'Seedream 4.5', 'High-quality text-to-image and multi-image reference generation.', 'standard', 0.04, ['2K', '4K'], 14],
  ['seedream-4-0-250828', 'Seedream 4.0', 'Flexible image creation and editing up to 4K.', 'standard', 0.03, ['1K', '2K', '4K'], 14],
] as const).map(([modelId, displayName, description, tier, usd, sizes, maxInputs]) => {
  const seedream55 = modelId === SEEDREAM_55_MODEL_ID;
  const aspectOptions = seedream55 || modelId === SEEDREAM_50_FLASH_MODEL_ID
    ? ASPECT_RATIOS
    : ASPECT_RATIOS.filter((value) => value.value !== 'auto');
  const settings: MediaSettingField[] = [
    aspect(aspectOptions),
    {
      key: 'imageSize', label: 'Resolution', type: 'select', default: sizes[0],
      options: sizes.map((value) => ({ value, label: seedream55 && value === '4K' ? '4K UHD (16:9)' : value })),
    },
  ];
  if (seedream55 || modelId === SEEDREAM_50_PRO_MODEL_ID || modelId === SEEDREAM_50_FLASH_MODEL_ID) {
    settings.push({
      key: 'background', label: 'Background', type: 'select', default: seedream55 ? 'auto' : 'opaque',
      options: options(seedream55 ? ['auto', 'opaque', 'transparent'] : ['opaque', 'transparent']),
    });
  }
  const pricing = seedream55
    ? usagePrice('image', usd, 'Output image price varies by pixel count. Each reference image costs $0.008.', BYTEPLUS_PRICING, {
        variants: { '2k': 0.035, '4k': 0.079, input_image: 0.008 },
      })
    : modelId === SEEDREAM_50_PRO_MODEL_ID
      ? usagePrice('image', usd, 'Output image price varies by pixel count. References after the first cost $0.003 each.', BYTEPLUS_PRICING, {
          variants: { '2k': 0.09, input_image: 0.003 },
        })
      : fixedPrice('image', usd, 'per successfully generated image', BYTEPLUS_PRICING);
  return {
    modelKey: `byteplus:image:${modelId}`, provider: 'byteplus', modelId, displayName, description, kind: 'image',
    operations: ['generate', 'transform'], inputKinds: ['image'], maxInputs, tier, async: false, settings, pricing,
    badges: [`up to ${sizes.at(-1)}`, ...(seedream55 ? ['transparent PNG'] : [])],
  };
});

/** A provider-neutral catalog drives Canvas, agent tools, workflows, pricing, and provenance. */
export const MEDIA_MODEL_REGISTRY: MediaModelDescriptor[] = [...openaiModels, ...googleModels, ...klingVideoModels, ...klingImageModels, ...seedreamModels, ...SEEDANCE_MODELS];

export function getMediaModel(provider: string, selector: string, kind?: string) {
  const byKey = MEDIA_MODEL_REGISTRY.find((entry) => entry.provider === provider && entry.modelKey === selector);
  const matches = MEDIA_MODEL_REGISTRY.filter((entry) => entry.provider === provider && entry.modelId === selector && (!kind || entry.kind === kind));
  const model = byKey ?? (matches.length === 1 ? matches[0] : undefined);
  if (!model) throw new BadRequestException(`Unsupported or ambiguous media model "${selector}"`);
  return model;
}

export function mediaPriceOverride(model: MediaModelDescriptor) {
  const envName = `${model.provider.toUpperCase()}_MEDIA_PRICE_USD_JSON`;
  const value = safePriceOverride(process.env[envName], model.modelKey, model.modelId);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function isMediaModelPriceConfigured(model: MediaModelDescriptor) {
  return !model.pricing.requiresOverride || Boolean(mediaPriceOverride(model));
}

export function estimateMediaCost(model: MediaModelDescriptor, prompt: string, settings: Record<string, unknown>, inputKinds: string[] = []) {
  const override = mediaPriceOverride(model);
  const unitPrice = override ?? selectUnitPrice(model, settings, inputKinds);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) return NaN;
  if (model.pricing.unit === 'second') return unitPrice * clampNumber(settings.durationSeconds, 1, 30, 5);
  if (model.pricing.unit === 'million_video_tokens') {
    return (estimateSeedanceTokens(model, settings, inputKinds) * unitPrice) / 1_000_000;
  }
  if (model.pricing.unit === 'audio_token') {
    const seconds = Math.max(1, prompt.length / 15);
    const estimatedInputTokens = Math.ceil(prompt.length / 4);
    return seconds * 25 * unitPrice + (estimatedInputTokens * 0.6) / 1_000_000;
  }
  if (model.kind === 'image') {
    if (model.provider === 'openai') {
      const ratio = String(settings.aspectRatio ?? '1:1');
      const size = ratio === '3:2' ? '1536x1024' : ratio === '2:3' ? '1024x1536' : '1024x1024';
      const quality = String(settings.quality ?? 'medium');
      if (ratio === 'auto' && !override) {
        const estimates = Object.entries(model.pricing.variants ?? {}).filter(([key]) => key.startsWith(`${quality}:`)).map(([, price]) => price);
        return estimates.length ? Math.max(...estimates) : unitPrice;
      }
      return override ?? model.pricing.variants?.[`${quality}:${size}`] ?? unitPrice;
    }
    const size = String(settings.imageSize ?? settings.resolution ?? '1K').toLowerCase();
    if (model.provider === 'byteplus') return seedreamImagePrice(model, settings, inputKinds.length).totalUsd;
    const multiplier = model.provider === 'google' ? size === '0.5k' ? 0.67 : size === '2k' ? 1.5 : size === '4k' ? 2.25 : 1 : 1;
    return unitPrice * multiplier;
  }
  return unitPrice;
}

export function seedreamImagePrice(
  model: MediaModelDescriptor,
  settings: Record<string, unknown>,
  inputCount: number,
  outputSize?: string,
) {
  const variants = model.pricing.variants;
  const resolution = String(settings.imageSize ?? model.settings.find((field) => field.key === 'imageSize')?.default ?? '2K').toLowerCase();
  const dimensions = /^(\d+)x(\d+)$/.exec(outputSize ?? '');
  const pixels = dimensions ? Number(dimensions[1]) * Number(dimensions[2]) : 0;
  const usesSize = Boolean(pixels && variants?.['2k']);
  // ModelArk prices these tiers by actual output pixels, including a 5% side-length tolerance.
  let tier = resolution;
  if (usesSize) {
    const lowerTierMax = model.modelId === SEEDREAM_50_PRO_MODEL_ID ? 2_610_000 : (1536 * 1.05) ** 2;
    tier = pixels > lowerTierMax ? '2k' : '1.5k';
    if (variants?.['4k'] && pixels > (2048 * 1.05) ** 2) tier = '4k';
  }
  const outputUsd = mediaPriceOverride(model) ?? variants?.[tier] ?? model.pricing.usd;
  const paidReferences = model.modelId === SEEDREAM_50_PRO_MODEL_ID ? Math.max(0, inputCount - 1) : inputCount;
  const inputUsd = paidReferences * (variants?.input_image ?? 0);
  return { outputUsd, inputUsd, totalUsd: outputUsd + inputUsd, usesSize };
}

export function actualMediaCostFromUsage(model: MediaModelDescriptor, providerUsage: Record<string, unknown> | undefined, fallback: number) {
  const completionTokens = Number(providerUsage?.completionTokens);
  const unitPrice = Number(providerUsage?.unitPriceUsd ?? model.pricing.usd);
  if (model.pricing.unit === 'million_video_tokens' && Number.isFinite(completionTokens) && completionTokens > 0 && Number.isFinite(unitPrice) && unitPrice > 0) return (completionTokens * unitPrice) / 1_000_000;
  return fallback;
}

export function mediaUnitPrice(model: MediaModelDescriptor, settings: Record<string, unknown>, inputKinds: string[] = []) {
  return mediaPriceOverride(model) ?? selectUnitPrice(model, settings, inputKinds);
}

function selectUnitPrice(model: MediaModelDescriptor, settings: Record<string, unknown>, inputKinds: string[]) {
  const variants = model.pricing.variants;
  if (!variants) return model.pricing.usd;
  if (model.pricing.unit === 'million_video_tokens') {
    const resolution = String(settings.resolution ?? '720p').toLowerCase();
    return inputKinds.includes('video')
      ? variants[`${resolution}:video_input`] ?? variants.video_input ?? model.pricing.usd
      : variants[resolution] ?? model.pricing.usd;
  }
  if (model.pricing.unit === 'second') {
    const resolution = String(settings.resolution ?? '1080p').toLowerCase();
    const audio = Boolean(settings.nativeAudio ?? false) ? 'audio' : 'silent';
    const video = inputKinds.includes('video') ? ':video' : '';
    return variants[`${resolution}${video}:${audio}`] ?? variants[`${resolution}:${audio}`] ?? model.pricing.usd;
  }
  return model.pricing.usd;
}

function safePriceOverride(json: string | undefined, ...keys: string[]) {
  if (!json) return NaN;
  try {
    const values = JSON.parse(json) as Record<string, unknown>;
    for (const key of keys) {
      const value = Number(values[key]);
      if (Number.isFinite(value) && value > 0) return value;
    }
  } catch { /* invalid policy is treated as unavailable */ }
  return NaN;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
