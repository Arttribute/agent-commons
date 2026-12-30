import { MEDIA_MODEL_REGISTRY, mediaPriceOverride } from '~/media/media-model.registry';
import type { MediaModelDescriptor, MediaSettingField } from '~/media/media.types';
import { DEFAULT_TRANSCRIPTION_MODEL } from '~/audio/audio-models';
import { speechCost, speechReady, speechVoices } from '~/audio/speech';
import { publishedRates } from '~/billing/rate-card';
import { studioCredits, studioRate } from '~/credit/studio-pricing';
import { calculateCost, offeredModels, replacedBy, DEFAULT_MODEL_ID, type ModelRegistryEntry } from '~/modules/model-provider/model-registry';
import { supportsJson } from '~/partner/chat-completions';
import { mediaId, mediaReady, textModelAccess, type Access } from './access';

export const makers = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  deepseek: 'DeepSeek',
  bytedance: 'ByteDance',
  meta: 'Meta',
  mistral: 'Mistral AI',
  qwen: 'Qwen',
  kling: 'Kling AI',
  elevenlabs: 'ElevenLabs',
} as const;
type Maker = keyof typeof makers;

export type ModelKind =
  | 'text' | 'image' | 'video' | 'speech' | 'music' | 'transcription' | 'live' | 'decisions';

export type Price = { label: string; usd: number; unit: string };
export type CatalogModel = {
  studioCredits?: ReturnType<typeof studioExample>;
  /** Send this as `model`. */
  id: string;
  name: string;
  kind: ModelKind;
  maker: Maker;
  makerName: string;
  /** Where it runs, when that is not its maker. */
  host?: string;
  description: string;
  tier: 'frontier' | 'standard' | 'fast' | 'free' | 'local';
  access: Access;
  recommended?: boolean;
  contextWindow?: number;
  inputs: string[];
  outputs: string[];
  features: string[];
  prices: Price[];
  settings?: Pick<MediaSettingField, 'key' | 'label' | 'type' | 'default' | 'options' | 'min' | 'max' | 'step' | 'help'>[];
  maxInputs?: number;
  voices?: string[];
  endpoint: { method: 'POST'; path: string; scope: string };
};

const about: Record<string, { text: string; maker?: Maker; host?: string; recommended?: boolean }> = {
  'gpt-6.3-astra': { text: 'OpenAI\'s most capable model, for long research, hard code and careful judgement.' },
  'gpt-6.2-astra': { text: 'Strong at demanding reasoning and long documents. The generation before 6.3.' },
  'gpt-6.2-sol': { text: 'The default for new agents. Handles reasoning, code and tasks that use several tools.', recommended: true },
  'gpt-5.6-sol': { text: 'Dependable at multi-step work that uses tools, with a long context.' },
  'gpt-5.5': { text: 'Balanced writing, code and tool use.' },
  'gpt-5.4': { text: 'Capable general model with a long context, at half the price of 5.5.' },
  'gpt-5.4-mini': { text: 'Quick and inexpensive, for chat, extraction and simple tools.', recommended: true },
  'gpt-6.1-terra': { text: 'Everyday quality at a low price, for chat, writing and apps that use tools.' },
  'gpt-6-luna': { text: 'The lowest price OpenAI model here. Good for short, high-volume tasks.' },
  'claude-fable-5-2': { text: 'Anthropic\'s most capable model, for the hardest reasoning and long agent work.' },
  'claude-opus-5-6': { text: 'For complex code, analysis and long tasks that use tools.' },
  'claude-sonnet-5-6': { text: 'Balanced speed and depth, strong at code and tool use.' },
  'claude-haiku-5-5': { text: 'Fast replies for chat, sorting and lightweight tools.' },
  'gemini-3.6-flash': { text: 'Fast and capable across text and images, with a million-token context.', recommended: true },
  'gemini-3.5-flash-lite': { text: 'Very low price and latency for summaries, tagging and routing.' },
  'gemini-3.8-flash': { text: 'Google\'s strongest Flash model, for long agent work, code and big documents.' },
  'mistral-large-latest': { text: 'Mistral\'s flagship, strong in European languages.' },
  'openai/gpt-oss-120b': { text: 'OpenAI\'s open model, served at very high speed.', maker: 'openai', host: 'Groq' },
  'deepseek-v4-1-flash-261017': { text: 'Excellent value: long context, image input and tools at a very low price.', maker: 'deepseek', host: 'BytePlus', recommended: true },
  'deepseek-v4-1-flash-economy-261017': { text: 'The same model on slower capacity, for background work.', maker: 'deepseek', host: 'BytePlus' },
  'deepseek-v4-pro-ga-260813': { text: 'DeepSeek\'s strongest model, for reasoning and code.', maker: 'deepseek', host: 'BytePlus' },
  'dola-seed-2-1-turbo-260628': { text: 'ByteDance\'s general model with image input and tools.', maker: 'bytedance', host: 'BytePlus' },
  'Qwen/Qwen3-1.7B-FP8': { text: 'A small model we host at no charge, for trying things out. Daily limits apply.', maker: 'qwen', host: 'Agent Commons' },
  'llama3.2': { text: 'Runs on your own computer with Ollama.', maker: 'meta', host: 'Your computer' },
  'qwen2.5': { text: 'Runs on your own computer with Ollama.', maker: 'qwen', host: 'Your computer' },
};

const chat = { method: 'POST', path: '/v1/chat/completions', scope: 'runtime:chat' } as const;
const media = { method: 'POST', path: '/v1/runtime/media', scope: 'runtime:media' } as const;
const speech = { method: 'POST', path: '/v1/runtime/speech', scope: 'runtime:speech' } as const;

type Rates = ReturnType<typeof publishedRates>;

/** A single uncached call with the same reading and writing task for each model. */
function studioExample(model: ModelRegistryEntry, access: Access) {
  if (access !== 'ready' || model.tier === 'free' || model.tier === 'local') return;
  const inputTokens = 750;
  const outputTokens = 250;
  const inputPerMillion = studioRate(model.inputPricePer1kTokens * 1000);
  const outputPerMillion = studioRate(model.outputPricePer1kTokens * 1000);
  const credits = studioCredits(
    calculateCost(model.provider, model.modelId, inputTokens, outputTokens),
  );
  if (!inputPerMillion || !outputPerMillion || !credits) return;
  return { inputTokens, outputTokens, inputPerMillion, outputPerMillion, credits };
}

async function textModel(model: ModelRegistryEntry, rates: Rates): Promise<CatalogModel> {
  const info = about[model.modelId];
  const access = await textModelAccess(model.provider);
  const rate = rates.models.find((item) => item.provider === model.provider && item.modelId === model.modelId);
  const maker = info?.maker ?? (model.provider in makers ? (model.provider as Maker) : 'openai');
  const reasoning = /^(gpt-[5-9]|openai\/gpt-oss|claude|gemini-3|deepseek)/.test(model.modelId);
  return {
    id: model.modelId,
    name: model.displayName.replace(/ \((Groq|Local)\)$/, '').replace(/^Commons Free · /, ''),
    kind: 'text',
    maker,
    makerName: makers[maker],
    ...(info?.host ? { host: info.host } : {}),
    description: info?.text ?? '',
    tier: model.tier,
    access,
    studioCredits: studioExample(model, access),
    ...(info?.recommended ? { recommended: true } : {}),
    contextWindow: model.contextWindow,
    inputs: model.supportsVision ? ['text', 'image'] : ['text'],
    outputs: ['text'],
    features: [
      ...(model.supportsStreaming ? ['streaming'] : []),
      ...(model.supportsTools ? ['tools'] : []),
      ...(supportsJson(model) ? ['json'] : []),
      ...(reasoning ? ['reasoning'] : []),
      ...(model.cachedInputPricePer1kTokens ? ['caching'] : []),
    ],
    prices: rate
      ? [
          { label: 'Input', usd: rate.inputPerMillion, unit: '1M tokens' },
          ...(rate.cachedInputPerMillion < rate.inputPerMillion
            ? [{ label: 'Cached input', usd: rate.cachedInputPerMillion, unit: '1M tokens' }]
            : []),
          { label: 'Output', usd: rate.outputPerMillion, unit: '1M tokens' },
        ]
      : [],
    endpoint: chat,
  };
}

const mediaMaker: Record<string, Maker> = { openai: 'openai', google: 'google', kling: 'kling', byteplus: 'bytedance' };
const unitName: Record<MediaModelDescriptor['pricing']['unit'], string> = {
  image: 'image',
  second: 'second',
  request: 'request',
  audio_token: '1M audio tokens',
  million_video_tokens: '1M video tokens',
};
const bestMedia = new Set([
  'gpt-image-2.6-flare', 'gemini-3.1-flash-image', 'dola-seedream-5-5-261028',
  'gemini-omni-1.2-flash', 'kling-v3', 'dreamina-seedance-2-5-flash-261115',
]);

/** '1080p:video:silent' reads as '1080p, from video, silent'. */
function variantName(key: string) {
  const names: Record<string, string> = {
    audio: 'with audio', silent: 'silent', video: 'from video', video_input: 'with video input',
    input_image: 'Each reference image',
  };
  const name = key
    .split(':')
    .map((part) => names[part] ?? part.replace(/^(\d+)x(\d+)$/, '$1×$2').replace(/^([\d.]+)k$/, '$1K'))
    .join(', ');
  return name[0]!.toUpperCase() + name.slice(1);
}

function mediaModel(model: MediaModelDescriptor, rates: Rates): CatalogModel {
  const maker = mediaMaker[model.provider] ?? 'openai';
  const rate = rates.media.find((item) => item.provider === model.provider && item.modelId === model.modelId && item.kind === model.kind);
  // The same step from our rate to a customer price as the published one.
  const scale = rate && model.pricing.usd > 0 ? rate.price / model.pricing.usd : 0;
  const perUnit = model.pricing.unit === 'audio_token' ? 1e6 : 1;
  const usd = (value: number) => Number((value * scale * perUnit).toPrecision(4));
  const unit = model.provider === 'openai' && model.kind === 'image' ? 'image' : unitName[model.pricing.unit];
  const variants = mediaPriceOverride(model) ? [] : Object.entries(model.pricing.variants ?? {});
  const prices: Price[] = !scale
    ? []
    : variants.length && model.kind === 'image' && model.provider !== 'byteplus'
      ? variants.map(([key, value]) => ({ label: variantName(key), usd: usd(value), unit }))
      : model.pricing.unit === 'second' && variants.length
        ? variants.map(([key, value]) => ({ label: variantName(key), usd: usd(value), unit }))
        : [
            { label: variants.length ? 'Standard' : 'Price', usd: usd(model.pricing.usd), unit },
            ...variants.map(([key, value]) => ({ label: variantName(key), usd: usd(value), unit: key === 'input_image' ? 'image' : unit })),
          ];
  return {
    id: mediaId(model),
    name: model.displayName,
    kind: model.kind === 'audio' ? 'speech' : model.kind,
    maker,
    makerName: makers[maker],
    ...(model.provider === 'byteplus' ? { host: 'BytePlus' } : {}),
    description: model.description,
    tier: model.tier,
    access: mediaReady(model) ? 'ready' : 'unavailable',
    ...(bestMedia.has(model.modelId) ? { recommended: true } : {}),
    // References are private images from the project's own storage.
    inputs: ['text', ...(model.inputKinds.includes('image') ? ['image'] : [])],
    outputs: [model.kind === 'music' || model.kind === 'audio' ? 'audio' : model.kind],
    features: (model.badges ?? [])
      .filter((badge) => !/^(openai|current|default|usage reconciled|retires)/i.test(badge))
      .map((badge) => badge[0]!.toLowerCase() + badge.slice(1)),
    prices,
    settings: publicSettings(model),
    ...(model.inputKinds.includes('image') ? { maxInputs: Math.min(8, model.maxInputs) } : {}),
    endpoint: media,
  };
}

/** What a project may choose. Formats we cannot store are left out. */
export function publicSettings(model: MediaModelDescriptor) {
  return model.settings.map(({ key, label, type, default: initial, options, min, max, step, help }) => ({
    key, label, type, default: initial,
    ...(options
      ? { options: key === 'format' ? options.filter((item) => /^(mp3|wav)$/.test(item.value)) : options }
      : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(step !== undefined ? { step } : {}),
    ...(help ? { help } : {}),
  }));
}

/** Voices, transcription and checks have their own endpoints. */
function runtimeModels(rates: Rates): CatalogModel[] {
  const access: Access = process.env.OPENAI_API_KEY ? 'ready' : 'unavailable';
  const base = { maker: 'openai' as const, makerName: makers.openai, access };
  const per = (usd: number) => Number((usd * (rates.voice.liveCallPerMinute / liveBase())).toPrecision(3));
  const voices = (prefix: string, names: string[]) => names.map((name) => `${prefix}-${name}`);
  return [
    {
      ...base, id: 'live-fast', name: 'Live Fast', kind: 'live', tier: 'fast', recommended: true,
      description: 'Spoken conversation with the quickest replies. People can interrupt it naturally.',
      inputs: ['audio'], outputs: ['audio'],
      features: ['interruptions', 'live checks', 'hand off to an agent'],
      prices: [{ label: 'Call', usd: rates.voice.liveCallPerMinute, unit: 'minute' }],
      endpoint: { method: 'POST', path: '/v1/realtime/calls', scope: 'runtime:realtime' },
    },
    {
      ...base, id: 'live', name: 'Live', kind: 'live', tier: 'frontier',
      description: 'The newest conversation model, for richer and longer calls.',
      inputs: ['audio'], outputs: ['audio'],
      features: ['interruptions', 'live checks', 'hand off to an agent'],
      prices: [{ label: 'Call', usd: rates.voice.liveCallPerMinute, unit: 'minute' }],
      endpoint: { method: 'POST', path: '/v1/realtime/calls', scope: 'runtime:realtime' },
    },
    {
      ...base, access: speechReady() ? 'ready' : 'unavailable', id: 'fast', name: 'Fast voices', kind: 'speech', tier: 'fast', recommended: true,
      description: 'Starts speaking before the sentence is finished. Takes a style, such as calm or excited.',
      inputs: ['text'], outputs: ['audio'], features: ['streaming', 'style'],
      voices: voices('fast', speechVoices),
      prices: [{ label: 'About', usd: per(speechCost(1000)), unit: '1,000 characters' }],
      endpoint: speech,
    },
    {
      ...base, id: 'studio', name: 'Studio voices', kind: 'speech', tier: 'standard',
      description: 'Natural reading, checked word for word before any audio is sent.',
      inputs: ['text'], outputs: ['audio'], features: ['exact reading'],
      voices: voices('studio', ['cedar', 'coral', 'marin']),
      prices: [{ label: 'Audio', usd: per(20), unit: '1M audio tokens' }],
      endpoint: speech,
    },
    {
      ...base, id: 'premium', name: 'Premium voices', kind: 'speech', tier: 'frontier',
      description: 'The most expressive voices. They can play as they speak, and every word is checked.',
      inputs: ['text'], outputs: ['audio'], features: ['streaming', 'exact reading', 'expressive'],
      voices: voices('premium', ['cedar', 'coral', 'marin']),
      prices: [{ label: 'Audio', usd: per(64), unit: '1M audio tokens' }],
      endpoint: speech,
    },
    {
      ...base, id: DEFAULT_TRANSCRIPTION_MODEL, name: 'GPT Transcribe', kind: 'transcription', tier: 'frontier', recommended: true,
      description: 'Turns recordings into text with few mistakes, across many languages and in noisy rooms.',
      inputs: ['audio'], outputs: ['text'], features: ['many languages'],
      prices: [{ label: 'Audio', usd: rates.voice.transcriptionPerMinute, unit: 'minute' }],
      endpoint: { method: 'POST', path: '/v1/audio/transcriptions', scope: 'runtime:transcribe' },
    },
    {
      ...base, id: 'decisions', name: 'Decisions', kind: 'decisions', tier: 'fast', recommended: true,
      description: 'Asks up to eight yes or no questions about a text and returns a probability for each, in well under a second.',
      inputs: ['text'], outputs: ['probabilities'], features: ['moderation', 'routing', 'classification'],
      prices: [{ label: 'Input', usd: rates.decisionsPerMillionTokens, unit: '1M tokens' }],
      endpoint: { method: 'POST', path: '/v1/runtime/decisions', scope: 'runtime:decisions' },
    },
  ];
}

const liveBase = () => {
  const value = Number(process.env.REALTIME_USD_PER_MINUTE);
  return Number.isFinite(value) && value > 0 ? value : 0.05;
};

export const computers = {
  starter: { vcpu: 1, memoryGb: 2, storageGb: 10 },
  standard: { vcpu: 2, memoryGb: 4, storageGb: 20 },
  performance: { vcpu: 4, memoryGb: 8, storageGb: 50 },
  gpu: { vcpu: 8, memoryGb: 32, storageGb: 100, gpu: 'NVIDIA' },
} as const;

/** Everything a developer can build with, and what it costs them. */
export async function catalog() {
  const rates = publishedRates();
  const text = await Promise.all(offeredModels().map((model) => textModel(model, rates)));
  const models = [
    ...text,
    ...MEDIA_MODEL_REGISTRY.map((model) => mediaModel(model, rates)),
    ...runtimeModels(rates),
  ].filter((model) => model.access !== 'unavailable');
  const present = new Set(models.map((model) => model.maker));
  return {
    currency: rates.currency,
    defaultModel: DEFAULT_MODEL_ID,
    makers: (Object.keys(makers) as Maker[]).filter((id) => present.has(id)).map((id) => ({ id, name: makers[id] })),
    models,
    computers: (Object.keys(computers) as (keyof typeof computers)[]).map((id) => ({
      id, ...computers[id], usdPerHour: rates.computePerHour[id],
    })),
    storage: { perGbMonth: rates.storagePerGbMonth, freeGb: rates.freeStorageGb, transferPerGb: rates.transferPerGb },
    volume: rates.volume,
  };
}

/** The list format model pickers and client libraries expect. */
export async function modelList() {
  const rates = publishedRates();
  const entries = await Promise.all(
    offeredModels().map(async (model) => ({ model, access: await textModelAccess(model.provider) })),
  );
  return entries
    .filter(({ access }) => access !== 'unavailable')
    .map(({ model, access }) => {
      const rate = rates.models.find((item) => item.provider === model.provider && item.modelId === model.modelId);
      const {
        inputPricePer1kTokens: _in, outputPricePer1kTokens: _out, cachedInputPricePer1kTokens: _cached,
        longContextInputMultiplier: _a, longContextOutputMultiplier: _b, ...rest
      } = model;
      const thousand = (value = 0) => Number((value / 1000).toPrecision(6));
      return {
        id: model.modelId,
        object: 'model' as const,
        created: 0,
        owned_by: about[model.modelId]?.maker ?? model.provider,
        ...rest,
        access,
        replaces: replacedBy(model.provider, model.modelId),
        studioCredits: studioExample(model, access),
        ...(model.modelId === DEFAULT_MODEL_ID ? { default: true } : {}),
        inputPricePer1kTokens: thousand(rate?.inputPerMillion),
        cachedInputPricePer1kTokens: thousand(rate?.cachedInputPerMillion),
        outputPricePer1kTokens: thousand(rate?.outputPerMillion),
      };
    });
}
