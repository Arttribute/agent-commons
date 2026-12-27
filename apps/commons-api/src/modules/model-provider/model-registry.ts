import { ModelProviderName } from './model-provider.interface';

export const DEFAULT_MODEL_ID = 'gpt-5.5';
// Apps can move to the less expensive Sol default without requiring a plan
// upgrade. Both defaults still require and settle ordinary usage credits.
export const CREDIT_FUNDED_DEFAULT_MODELS: readonly string[] = [DEFAULT_MODEL_ID, 'gpt-6.2-sol'];

export const HOSTED_FREE_MODEL_ID = 'Qwen/Qwen3-1.7B-FP8';
// Reserve context headroom for tool schemas and tokenizer estimation error.
export const HOSTED_FREE_MAX_ESTIMATED_TOKENS = 6_000;
export const HOSTED_FREE_MAX_TOOLS = 20;

export interface ModelRegistryEntry {
  provider: ModelProviderName;
  modelId: string;
  displayName: string;
  contextWindow: number;
  supportsTools: boolean;
  supportsStreaming: boolean;
  supportsVision: boolean;
  inputPricePer1kTokens: number; // USD
  /** Cache-read price. Omit only when the provider does not publish one. */
  cachedInputPricePer1kTokens?: number; // USD
  outputPricePer1kTokens: number; // USD
  longContextThreshold?: number;
  longContextInputMultiplier?: number;
  longContextOutputMultiplier?: number;
  tier: 'frontier' | 'standard' | 'fast' | 'local' | 'free';
  /** Still answers for agents that name it. New work is offered its successor. */
  previous?: boolean;
}

export const MODEL_REGISTRY: ModelRegistryEntry[] = [
  // ── Anthropic ──────────────────────────────────────────────────────────────
  {
    provider: 'anthropic', modelId: 'claude-fable-5-2', displayName: 'Claude Fable 5.2',
    contextWindow: 1000000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.008, cachedInputPricePer1kTokens: 0.0002, outputPricePer1kTokens: 0.04,
    tier: 'frontier',
  },
  {
    provider: 'anthropic', modelId: 'claude-opus-5-6', displayName: 'Claude Opus 5.6',
    contextWindow: 1000000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.004, cachedInputPricePer1kTokens: 0.0002, outputPricePer1kTokens: 0.02,
    tier: 'frontier',
  },
  {
    provider: 'anthropic', modelId: 'claude-sonnet-5-6', displayName: 'Claude Sonnet 5.6',
    contextWindow: 1000000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.002, cachedInputPricePer1kTokens: 0.0001, outputPricePer1kTokens: 0.01,
    tier: 'standard',
  },
  {
    provider: 'anthropic', modelId: 'claude-haiku-5-5', displayName: 'Claude Haiku 5.5',
    contextWindow: 1000000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.0001, cachedInputPricePer1kTokens: 0.00001, outputPricePer1kTokens: 0.0005,
    longContextThreshold: 100000, longContextInputMultiplier: 5, longContextOutputMultiplier: 5,
    tier: 'fast',
  },
  {
    provider: 'anthropic', modelId: 'claude-opus-4-6', displayName: 'Claude Opus 4.6',
    contextWindow: 1000000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.005, cachedInputPricePer1kTokens: 0.0005, outputPricePer1kTokens: 0.025,
    tier: 'frontier', previous: true,
  },
  {
    provider: 'anthropic', modelId: 'claude-sonnet-4-6', displayName: 'Claude Sonnet 4.6',
    contextWindow: 1000000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.003, cachedInputPricePer1kTokens: 0.0003, outputPricePer1kTokens: 0.015,
    tier: 'standard', previous: true,
  },
  {
    provider: 'anthropic', modelId: 'claude-haiku-4-5-20251001', displayName: 'Claude Haiku 4.5',
    contextWindow: 200000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.001, cachedInputPricePer1kTokens: 0.0001, outputPricePer1kTokens: 0.005,
    tier: 'fast', previous: true,
  },
  // ── OpenAI ─────────────────────────────────────────────────────────────────
  {
    provider: 'openai', modelId: 'gpt-6.3-astra', displayName: 'GPT-6.3 Astra',
    contextWindow: 1050000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.008, cachedInputPricePer1kTokens: 0.0004, outputPricePer1kTokens: 0.04,
    longContextThreshold: 272000, longContextInputMultiplier: 2, longContextOutputMultiplier: 1.5,
    tier: 'frontier',
  },
  {
    provider: 'openai', modelId: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra',
    contextWindow: 1050000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.008, cachedInputPricePer1kTokens: 0.0004, outputPricePer1kTokens: 0.04,
    longContextThreshold: 272000, longContextInputMultiplier: 2, longContextOutputMultiplier: 1.5,
    tier: 'frontier',
  },
  {
    provider: 'openai', modelId: 'gpt-6.2-sol', displayName: 'GPT-6.2 Sol',
    contextWindow: 1050000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.002, cachedInputPricePer1kTokens: 0.0001, outputPricePer1kTokens: 0.01,
    longContextThreshold: 272000, longContextInputMultiplier: 2, longContextOutputMultiplier: 1.5,
    tier: 'frontier',
  },
  {
    provider: 'openai', modelId: 'gpt-6.1-terra', displayName: 'GPT-6.1 Terra',
    contextWindow: 1050000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.001, cachedInputPricePer1kTokens: 0.00005, outputPricePer1kTokens: 0.005,
    longContextThreshold: 272000, longContextInputMultiplier: 2, longContextOutputMultiplier: 1.5,
    tier: 'standard',
  },
  {
    provider: 'openai', modelId: 'gpt-6-luna', displayName: 'GPT-6 Luna',
    contextWindow: 1050000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.0001, cachedInputPricePer1kTokens: 0.00001, outputPricePer1kTokens: 0.0005,
    longContextThreshold: 272000, longContextInputMultiplier: 2, longContextOutputMultiplier: 1.5,
    tier: 'fast',
  },
  {
    provider: 'openai', modelId: 'gpt-5.6-sol', displayName: 'GPT-5.6 Sol',
    contextWindow: 1050000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.005, cachedInputPricePer1kTokens: 0.0005, outputPricePer1kTokens: 0.03,
    longContextThreshold: 272000, longContextInputMultiplier: 2, longContextOutputMultiplier: 1.5,
    tier: 'frontier',
  },
  {
    provider: 'openai',
    modelId: 'gpt-5.5',
    displayName: 'GPT-5.5',
    contextWindow: 1047576,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    inputPricePer1kTokens: 0.005,
    cachedInputPricePer1kTokens: 0.0005,
    outputPricePer1kTokens: 0.03,
    longContextThreshold: 272000,
    longContextInputMultiplier: 2,
    longContextOutputMultiplier: 1.5,
    tier: 'frontier',
  },
  {
    provider: 'openai',
    modelId: 'gpt-5.4',
    displayName: 'GPT-5.4',
    contextWindow: 1047576,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    inputPricePer1kTokens: 0.0025,
    cachedInputPricePer1kTokens: 0.00025,
    outputPricePer1kTokens: 0.015,
    longContextThreshold: 272000,
    longContextInputMultiplier: 2,
    longContextOutputMultiplier: 1.5,
    tier: 'frontier',
  },
  {
    provider: 'openai',
    modelId: 'gpt-5.4-mini',
    displayName: 'GPT-5.4 Mini',
    contextWindow: 400000,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    inputPricePer1kTokens: 0.00075,
    cachedInputPricePer1kTokens: 0.000075,
    outputPricePer1kTokens: 0.0045,
    tier: 'standard',
  },
  // ── Google ─────────────────────────────────────────────────────────────────
  {
    provider: 'google',
    modelId: 'gemini-3.6-flash',
    displayName: 'Gemini 3.6 Flash',
    contextWindow: 1000000,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    inputPricePer1kTokens: 0.0015,
    cachedInputPricePer1kTokens: 0.00015,
    // The rate from 1 January 2027. Google charges half of it until then.
    outputPricePer1kTokens: 0.0075,
    tier: 'frontier',
  },
  {
    provider: 'google',
    modelId: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash-Lite',
    contextWindow: 1000000,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    inputPricePer1kTokens: 0.0003,
    cachedInputPricePer1kTokens: 0.00003,
    outputPricePer1kTokens: 0.0025,
    tier: 'fast',
  },
  {
    provider: 'google',
    modelId: 'gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    contextWindow: 1000000,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: true,
    // The rates from 1 January 2027. Google charges half of them until then.
    inputPricePer1kTokens: 0.0015,
    cachedInputPricePer1kTokens: 0.00015,
    outputPricePer1kTokens: 0.0075,
    tier: 'frontier',
  },
  // ── Mistral ────────────────────────────────────────────────────────────────
  // Mistral's own name for its current Large model, which is Large 4.
  {
    provider: 'mistral', modelId: 'mistral-large-latest', displayName: 'Mistral Large 4',
    contextWindow: 1000000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.0007, cachedInputPricePer1kTokens: 0.00007, outputPricePer1kTokens: 0.0021,
    tier: 'standard',
  },
  // ── Groq ───────────────────────────────────────────────────────────────────
  {
    provider: 'groq', modelId: 'openai/gpt-oss-120b', displayName: 'GPT-OSS 120B (Groq)',
    contextWindow: 131072, supportsTools: true, supportsStreaming: true, supportsVision: false,
    inputPricePer1kTokens: 0.00033, cachedInputPricePer1kTokens: 0.00017, outputPricePer1kTokens: 0.00071,
    tier: 'fast',
  },
  // ── BytePlus ModelArk ────────────────────────────────────────────────────
  // Standard online tariffs. DeepSeek Flash entries use the published peak rate.
  {
    provider: 'byteplus', modelId: 'deepseek-v4-1-flash-261017', displayName: 'DeepSeek V4.1 Flash',
    contextWindow: 1_024_000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.00030, cachedInputPricePer1kTokens: 0.000006, outputPricePer1kTokens: 0.00120,
    tier: 'fast',
  },
  {
    provider: 'byteplus', modelId: 'deepseek-v4-1-flash-economy-261017', displayName: 'DeepSeek V4.1 Flash Economy',
    contextWindow: 1_024_000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.00024, cachedInputPricePer1kTokens: 0.000005, outputPricePer1kTokens: 0.00096,
    tier: 'fast',
  },
  {
    provider: 'byteplus', modelId: 'deepseek-v4-pro-ga-260813', displayName: 'DeepSeek V4 Pro',
    contextWindow: 1_024_000, supportsTools: true, supportsStreaming: true, supportsVision: false,
    inputPricePer1kTokens: 0.00132, cachedInputPricePer1kTokens: 0.000044, outputPricePer1kTokens: 0.00396,
    tier: 'frontier',
  },
  {
    provider: 'byteplus', modelId: 'dola-seed-2-1-turbo-260628', displayName: 'Dola Seed 2.1 Turbo',
    contextWindow: 256_000, supportsTools: true, supportsStreaming: true, supportsVision: true,
    inputPricePer1kTokens: 0.00050, cachedInputPricePer1kTokens: 0.00010, outputPricePer1kTokens: 0.00250,
    tier: 'standard',
  },
  // ── Hosted free fallback ───────────────────────────────────────────────────
  {
    provider: 'hosted-free',
    modelId: HOSTED_FREE_MODEL_ID,
    displayName: 'Commons Free · Qwen3 1.7B',
    // Bound to the proposed single-slice service until an actual GPU load test.
    contextWindow: 8192,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: false,
    inputPricePer1kTokens: 0,
    outputPricePer1kTokens: 0,
    tier: 'free',
  },
  // ── Ollama (local) ─────────────────────────────────────────────────────────
  {
    provider: 'ollama',
    modelId: 'llama3.2',
    displayName: 'Llama 3.2 (Local)',
    contextWindow: 128000,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: false,
    inputPricePer1kTokens: 0,
    outputPricePer1kTokens: 0,
    tier: 'local',
  },
  {
    provider: 'ollama',
    modelId: 'qwen2.5',
    displayName: 'Qwen 2.5 (Local)',
    contextWindow: 128000,
    supportsTools: true,
    supportsStreaming: true,
    supportsVision: false,
    inputPricePer1kTokens: 0,
    outputPricePer1kTokens: 0,
    tier: 'local',
  },
];

/**
 * Models a provider has switched off or will within weeks, and the one it
 * sends their callers to.
 */
const REPLACED: Record<string, string> = {
  'google/gemini-2.0-flash': 'gemini-3.6-flash',
  'google/gemini-2.5-flash': 'gemini-3.6-flash',
  'google/gemini-2.5-pro': 'gemini-3.8-flash',
  // GPT-4o and 4.1 stop on 14 January 2027.
  'openai/gpt-4o': 'gpt-6-luna',
  'openai/gpt-4o-mini': 'gpt-6-luna',
  'openai/gpt-4.1': 'gpt-6-luna',
  'openai/gpt-4.1-mini': 'gpt-6-luna',
  'openai/gpt-4.1-nano': 'gpt-6-luna',
  'openai/gpt-5-nano': 'gpt-6-luna',
  'openai/gpt-3.5-turbo': 'gpt-6.1-terra',
  'openai/gpt-5-mini': 'gpt-6.1-terra',
  'openai/o4-mini': 'gpt-6.1-terra',
  'openai/gpt-4': 'gpt-6.2-sol',
  'openai/gpt-4-turbo': 'gpt-6.2-sol',
  'openai/gpt-5': 'gpt-6.2-sol',
  'openai/o1': 'gpt-6.2-sol',
  'openai/o3': 'gpt-6.2-sol',
  'openai/o3-mini': 'gpt-6.2-sol',
  'groq/llama-3.1-8b-instant': 'openai/gpt-oss-120b',
  'groq/llama-3.3-70b-versatile': 'openai/gpt-oss-120b',
  'groq/mixtral-8x7b-32768': 'openai/gpt-oss-120b',
};

/** Agents and apps that still name a switched-off model keep working. */
export const currentModelId = (provider: string, modelId: string) =>
  REPLACED[`${provider}/${modelId}`] ?? modelId;

/** The stopped models this one answers for. */
export const replacedBy = (provider: string, modelId: string) =>
  Object.keys(REPLACED)
    .filter((name) => name.startsWith(`${provider}/`) && REPLACED[name] === modelId)
    .map((name) => name.slice(provider.length + 1));

/** What new agents and apps can choose from. */
export const offeredModels = () => MODEL_REGISTRY.filter((model) => !model.previous);

export function getModelInfo(
  provider: ModelProviderName,
  modelId: string,
): ModelRegistryEntry | undefined {
  const current = currentModelId(provider, modelId);
  return MODEL_REGISTRY.find(
    (m) => m.provider === provider && m.modelId === current,
  );
}

export function calculateCost(
  provider: ModelProviderName,
  modelId: string,
  inputTokens: number,
  outputTokens: number,
  cachedInputTokens = 0,
  cacheWriteTokens = 0,
): number {
  const model = getModelInfo(provider, modelId);
  if (!model) return 0;
  const cachedTokens = Math.min(
    Math.max(0, cachedInputTokens),
    Math.max(0, inputTokens),
  );
  const uncachedInputTokens = Math.max(0, inputTokens - cachedTokens);
  // Writing to the prompt cache costs a quarter more than plain input, on
  // every provider that reports it.
  const written = Math.min(Math.max(0, cacheWriteTokens), uncachedInputTokens);
  const longContext =
    model.longContextThreshold !== undefined &&
    inputTokens > model.longContextThreshold;
  return (
    ((uncachedInputTokens + written * 0.25) / 1000) *
      model.inputPricePer1kTokens *
      (longContext ? (model.longContextInputMultiplier ?? 1) : 1) +
    (cachedTokens / 1000) *
      (model.cachedInputPricePer1kTokens ?? model.inputPricePer1kTokens) *
      (longContext ? (model.longContextInputMultiplier ?? 1) : 1) +
    (outputTokens / 1000) *
      model.outputPricePer1kTokens *
      (longContext ? (model.longContextOutputMultiplier ?? 1) : 1)
  );
}
