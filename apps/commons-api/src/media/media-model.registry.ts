import { studioCredits } from '~/credit/studio-pricing';
import { normalizeSettings } from './media-settings';
import { BadRequestException } from '@nestjs/common';
import type { MediaModelDescriptor, MediaSettingField } from './media.types';
import { speechCost, speechModel, speechVoice, speechVoices } from '~/audio/speech';
import { estimateSeedanceTokens, SEEDANCE_MODELS } from './seedance';

const GOOGLE_PRICING = 'https://ai.google.dev/gemini-api/docs/pricing';
const KLING_PRICING = 'https://kling.ai/document-api/productBilling/billingMethod';
const BYTEPLUS_PRICING = 'https://docs.byteplus.com/en/docs/modelark/model-pricing';
export const DEFAULT_OPENAI_IMAGE_MODEL = 'gpt-image-2.5-flare';
export const SEEDREAM_55_MODEL_ID = 'dola-seedream-5-5-261028';
const SEEDREAM_50_PRO_MODEL_ID = 'dola-seedream-5-0-pro-260628';
const SEEDREAM_50_FLASH_MODEL_ID = 'dola-seedream-5-0-flash-260915';

const OPENAI_PRICING = 'https://developers.openai.com/api/docs/pricing';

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
const GOOGLE_VOICES = [
  'Achernar', 'Achird', 'Algenib', 'Algieba', 'Alnilam', 'Aoede', 'Autonoe', 'Callirrhoe', 'Charon', 'Despina',
  'Enceladus', 'Erinome', 'Fenrir', 'Gacrux', 'Iapetus', 'Kore', 'Laomedeia', 'Leda', 'Orus', 'Puck',
  'Pulcherrima', 'Rasalgethi', 'Sadachbia', 'Sadaltager', 'Schedar', 'Sulafat', 'Umbriel', 'Vindemiatrix', 'Zephyr', 'Zubenelgenubi',
];
const GOOGLE_VIDEO_SETTINGS: MediaSettingField[] = [aspect(options(['16:9', '9:16'])), duration([4, 6, 8, 10], 8), resolution(['360p', '720p', '1080p', '4k'], '720p')];
const KLING_VIDEO_SETTINGS: MediaSettingField[] = [aspect(options(['16:9', '9:16', '1:1'])), duration([5, 10, 15], 5), resolution(['720p', '1080p', '4k'], '1080p'), nativeAudio];
const fixedPrice = (unit: MediaModelDescriptor['pricing']['unit'], usd: number, note: string, sourceUrl: string, extra: Partial<MediaModelDescriptor['pricing']> = {}): MediaModelDescriptor['pricing'] => ({ unit, usd, note, sourceUrl, settlement: 'catalog', ...extra });
const usagePrice = (unit: MediaModelDescriptor['pricing']['unit'], usd: number, note: string, sourceUrl: string, extra: Partial<MediaModelDescriptor['pricing']> = {}): MediaModelDescriptor['pricing'] => ({ unit, usd, note, sourceUrl, settlement: 'provider_usage', ...extra });

const openaiModels: MediaModelDescriptor[] = [
  ...[
    ['gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst', 'Detailed image generation and precise reference-based editing.', ['OpenAI', 'current', 'precise edits', 'transparent PNG']],
    ['gpt-image-2.6-flare', 'GPT Image 2.6 Flare', 'Fast image generation and editing.', ['OpenAI', 'current', 'edits', 'transparent PNG']],
    ['gpt-image-2.5-flare', 'GPT Image 2.5 Flare', 'Fast, high-quality everyday image generation and editing.', ['OpenAI', 'current', 'default', 'edits', 'transparent PNG']],
    ['gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst', 'Precise image editing and high-quality generation.', ['OpenAI', 'current', 'precise edits', 'transparent PNG']],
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
    modelKey: `openai:audio:${speechModel}`, provider: 'openai', modelId: speechModel, displayName: 'GPT Realtime 2.1 Mini Speech',
    description: 'Reads your words aloud in the voice and style you choose.', kind: 'audio', operations: ['generate'], inputKinds: [], maxInputs: 0, tier: 'fast', async: false,
    settings: [
      { key: 'voice', label: 'Voice', type: 'select', default: 'coral', options: options(speechVoices) },
      { key: 'style', label: 'Style', type: 'text', help: 'How to say it, such as calm, excited or whispering.' },
      { key: 'format', label: 'Format', type: 'select', default: 'mp3', options: options(['mp3', 'wav', 'aac', 'opus']) },
    ],
    pricing: fixedPrice('audio_token', 0.00002, 'about 20 audio tokens a second', OPENAI_PRICING),
    badges: ['OpenAI', 'styles'],
  },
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
    settings: GOOGLE_IMAGE_SETTINGS, pricing: fixedPrice('image', 0.067, 'per image; rate varies by resolution', GOOGLE_PRICING, { variants: { '0.5k': 0.045, '1k': 0.067, '2k': 0.101, '4k': 0.151 } }), badges: ['SynthID', 'up to 4K'],
  },
  {
    modelKey: 'google:image:gemini-3-pro-image', provider: 'google', modelId: 'gemini-3-pro-image', displayName: 'Nano Banana Pro',
    description: 'Precision control, text rendering, and brand consistency.', kind: 'image', operations: ['generate', 'transform'], inputKinds: ['image'], maxInputs: 14, tier: 'frontier', async: false,
    settings: GOOGLE_IMAGE_SETTINGS.map((field) => field.key === 'imageSize' ? { ...field, options: options(['1K', '2K', '4K']) } : field),
    pricing: fixedPrice('image', 0.134, 'per image; rate varies by resolution', GOOGLE_PRICING, { variants: { '1k': 0.134, '2k': 0.134, '4k': 0.24 } }), badges: ['SynthID', 'up to 4K'],
  },
  {
    modelKey: 'google:video:gemini-omni-1.2-flash', provider: 'google', modelId: 'gemini-omni-1.2-flash', displayName: 'Gemini Omni 1.2 Flash',
    description: 'Fast video with native audio from words, a picture, or a first and last frame.', kind: 'video', operations: ['generate', 'transform'], inputKinds: ['image'], maxInputs: 2, tier: 'standard', async: true,
    settings: GOOGLE_VIDEO_SETTINGS,
    // $12 per 1M output tokens, at 1,931, 5,792, 8,688 and 17,376 tokens a second.
    pricing: fixedPrice('second', 0.0695, 'per generated second with audio; rate varies by resolution', GOOGLE_PRICING, { variants: { '360p': 0.0232, '720p': 0.0695, '1080p': 0.1043, '4k': 0.2085 } }),
    badges: ['native audio', 'up to 4K', 'SynthID'],
  },
  ...([
    ['gemini-3.8-flash-lite-tts', 'Gemini 3.8 Speech Lite', 'Reads words exactly as written, in a voice and style you choose. Quick and low priced.', 'fast', 0.000012],
    ['gemini-3.8-flash-tts', 'Gemini 3.8 Speech', 'The most expressive reading, with close control of voice, pace and tone.', 'standard', 0.000018],
  ] as const).map(([modelId, displayName, description, tier, usd]) => ({
    modelKey: `google:audio:${modelId}`, provider: 'google', modelId, displayName, description, kind: 'audio' as const,
    operations: ['generate'] as ('generate')[], inputKinds: [] as MediaModelDescriptor['inputKinds'], maxInputs: 0, tier, async: false,
    settings: [
      { key: 'voice', label: 'Voice', type: 'select' as const, default: 'Kore', options: options(GOOGLE_VOICES) },
      { key: 'style', label: 'Style', type: 'text' as const, help: 'How to say it, such as calm, excited or whispering.' },
      { key: 'format', label: 'Format', type: 'select' as const, default: 'mp3', options: options(['mp3', 'wav']) },
    ],
    pricing: fixedPrice('audio_token', usd, 'about 25 audio tokens a second', GOOGLE_PRICING), badges: ['styles', '30 voices', 'SynthID'],
  })),
  ...([
    ['lyria-3-clip-preview', 'Lyria 3 Clip', 'Thirty-second musical clips, loops, and previews.', 'fast', 0.04, 1],
    ['lyria-3.5', 'Lyria 3.5', 'Full songs with clear structure, guided by words or a picture.', 'standard', 0.08, 1],
    ['lyria-4', 'Lyria 4', 'The newest music model, for songs of up to five minutes.', 'frontier', 0.1, 0],
  ] as const).map(([modelId, displayName, description, tier, usd, maxInputs]) => ({
    modelKey: `google:music:${modelId}`, provider: 'google', modelId, displayName, description, kind: 'music' as const,
    operations: ['generate'] as ('generate')[], inputKinds: (maxInputs ? ['image'] : []) as MediaModelDescriptor['inputKinds'], maxInputs, tier, async: false, settings: [],
    pricing: fixedPrice('request', usd, 'per generation request', GOOGLE_PRICING), badges: ['48 kHz stereo'],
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

/**
 * Models a provider has switched off or is about to, and what answers for
 * them now, so saved projects, agents and apps that name one keep working.
 */
const omni = 'google:video:gemini-omni-1.2-flash';
const REPLACED: Record<string, string> = {
  'gpt-image-2': 'openai:image:gpt-image-2.6-flare', // 10 February 2027
  'gpt-4o-mini-tts': `openai:audio:${speechModel}`, // 6 January 2027
  'sora-2': omni, // 24 September 2026
  'sora-2-pro': omni,
  'veo-3.1-generate-preview': omni, // 22 October 2026
  'veo-3.1-fast-generate-preview': omni,
  'veo-3.1-lite-generate-preview': omni,
  'gemini-3.1-flash-tts-preview': 'google:audio:gemini-3.8-flash-tts', // 30 January 2027
  'lyria-3-pro-preview': 'google:music:lyria-3.5',
};
const replacement = (name: string) => REPLACED[name.slice(name.lastIndexOf(':') + 1)];

/** The model that answers for this name today: a model key if it was replaced. */
export const currentMediaModel = (name: string) => replacement(name) ?? name;

export function getMediaModel(provider: string, name: string, kind?: string) {
  const current = replacement(name);
  const selector = current ?? name;
  const from = current ? current.split(':')[0] : provider;
  const byKey = MEDIA_MODEL_REGISTRY.find((entry) => entry.provider === from && entry.modelKey === selector);
  const matches = MEDIA_MODEL_REGISTRY.filter((entry) => entry.provider === from && entry.modelId === selector && (!kind || entry.kind === kind));
  const model = byKey ?? (matches.length === 1 ? matches[0] : undefined);
  if (!model) throw new BadRequestException(`Unsupported or ambiguous media model "${name}"`);
  return model;
}

/** Settings saved for a replaced model, in the words of the one that took over. */
export function currentSettings(model: MediaModelDescriptor, name: string, saved: Record<string, unknown>) {
  if (!replacement(name)) return saved;
  const { instructions, ...rest } = saved;
  const settings: Record<string, unknown> = { ...(instructions !== undefined ? { style: instructions } : {}), ...rest };
  if (typeof settings.voice === 'string') settings.voice = speechVoice(settings.voice);
  return Object.fromEntries(
    Object.entries(settings).filter(([key, value]) => {
      const field = model.settings.find((entry) => entry.key === key);
      return field && (!field.options || field.options.some((option) => option.value === String(value)));
    }),
  );
}

export function mediaPriceOverride(model: MediaModelDescriptor) {
  const envName = `${model.provider.toUpperCase()}_MEDIA_PRICE_USD_JSON`;
  const value = safePriceOverride(process.env[envName], model.modelKey, model.modelId);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function isMediaModelPriceConfigured(model: MediaModelDescriptor) {
  return !model.pricing.requiresOverride || Boolean(mediaPriceOverride(model));
}

/** Use the same settings and estimate as a new generation without references. */
export function studioMediaExample(model: MediaModelDescriptor) {
  if (!isMediaModelPriceConfigured(model)) return;
  const settings = normalizeSettings(model, {});
  const characters = 120;
  const credits = studioCredits(estimateMediaCost(model, 'x'.repeat(characters), settings));
  if (!credits) return;
  return {
    credits,
    ...(model.kind === 'video' ? { seconds: Number(settings.durationSeconds ?? 5) } : {}),
    ...(model.kind === 'audio' ? { characters } : {}),
  };
}

export function estimateMediaCost(model: MediaModelDescriptor, prompt: string, settings: Record<string, unknown>, inputKinds: string[] = []) {
  const override = mediaPriceOverride(model);
  const unitPrice = override ?? selectUnitPrice(model, settings, inputKinds);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) return NaN;
  if (model.pricing.unit === 'second') return unitPrice * clampNumber(settings.durationSeconds, 1, 30, 5);
  if (model.pricing.unit === 'million_video_tokens') {
    return (estimateSeedanceTokens(model, settings, inputKinds) * unitPrice) / 1_000_000;
  }
  if (model.pricing.unit === 'audio_token' && model.provider === 'openai') return (speechCost(prompt.length) * unitPrice) / model.pricing.usd;
  if (model.pricing.unit === 'audio_token') {
    const seconds = Math.max(1, prompt.length / 12);
    const estimatedInputTokens = Math.ceil(prompt.length / 4);
    return seconds * 25 * unitPrice + estimatedInputTokens / 1_000_000;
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
    return override ?? model.pricing.variants?.[size] ?? unitPrice;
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
    const resolution = String(settings.resolution ?? model.settings.find((field) => field.key === 'resolution')?.default ?? '1080p').toLowerCase();
    const audio = Boolean(settings.nativeAudio ?? false) ? 'audio' : 'silent';
    const video = inputKinds.includes('video') ? ':video' : '';
    return variants[`${resolution}${video}:${audio}`] ?? variants[`${resolution}:${audio}`] ?? variants[resolution] ?? model.pricing.usd;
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
