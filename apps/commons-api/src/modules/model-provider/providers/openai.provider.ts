import { Logger } from '@nestjs/common';
import { ChatOpenAI, type ChatOpenAIFields } from '@langchain/openai';
import { ModelConfig } from '../model-provider.interface';
import { UnstoredResponses } from './openai-responses';
import { HOSTED_FREE_MODEL_ID } from '../model-registry';

/**
 * Builds a LangChain ChatOpenAI instance from a ModelConfig.
 * Supports BYOK (bring your own key) via config.apiKey.
 */
export function buildOpenAIModel(config: ModelConfig): ChatOpenAI {
  const logger = new Logger('OpenAIProvider');

  const providerDefaults: Record<string, { apiKey?: string; baseURL?: string }> = {
    openai: { apiKey: process.env.OPENAI_API_KEY },
    openrouter: {
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: 'https://openrouter.ai/api/v1',
    },
    xai: {
      apiKey: process.env.XAI_API_KEY,
      baseURL: 'https://api.x.ai/v1',
    },
    custom: {},
    'hosted-free': {
      apiKey: process.env.HOSTED_FREE_MODEL_API_KEY,
      baseURL: process.env.HOSTED_FREE_MODEL_BASE_URL,
    },
  };
  const defaults = providerDefaults[config.provider] ?? providerDefaults.openai;
  // A caller can select this model, but can never replace the platform-owned
  // inference endpoint or secret with values saved in a session or agent.
  const apiKey = config.provider === 'hosted-free' ? defaults.apiKey : config.apiKey ?? defaults.apiKey;
  const baseURL = config.provider === 'hosted-free' ? defaults.baseURL : config.baseUrl ?? defaults.baseURL;
  if (config.provider === 'hosted-free' && (!apiKey || !baseURL || config.modelId !== HOSTED_FREE_MODEL_ID)) {
    throw new Error('The Commons Free model service is unavailable.');
  }
  if (!apiKey) {
    logger.warn(`No API key found for ${config.provider} — requests may fail`);
  }
  if (config.provider === 'custom' && !baseURL) {
    throw new Error('Custom model providers require modelBaseUrl');
  }
  const isGpt6 = config.provider === 'openai' && /^gpt-6(?:\.|-)/.test(config.modelId);
  const isGpt5 = config.provider === 'openai' && config.modelId.startsWith('gpt-5');
  // gpt-5.1 and later replaced 'minimal' with 'none' and added 'xhigh';
  // the original gpt-5 family only knows minimal→high. Sending an effort a
  // snapshot doesn't support is a hard 400, so clamp per family.
  const isVersionedGpt5 =
    config.provider === 'openai' && /^gpt-5\.\d/.test(config.modelId);
  // o1/o3/o4 reasoning models also reject sampling params, and their effort
  // floor is 'low' (no none/minimal like the gpt-5 family).
  const isOSeries =
    config.provider === 'openai' && /^o[134](-|$)/.test(config.modelId);
  const isReasoningModel = isGpt5 || isGpt6 || isOSeries;

  let reasoningEffort = isReasoningModel
    ? normalizeReasoningEffort(
        config.reasoningEffort ?? process.env.AGENT_OPENAI_REASONING_EFFORT,
      )
    : undefined;
  if (isGpt6 && (reasoningEffort === 'none' || reasoningEffort === 'minimal')) {
    // Terra and Luna can answer without thinking. Sol and Astra start at low.
    reasoningEffort = /-(terra|luna)$/.test(config.modelId) ? 'none' : 'low';
  } else if (isOSeries && reasoningEffort) {
    if (reasoningEffort === 'none' || reasoningEffort === 'minimal') reasoningEffort = 'low';
    if (reasoningEffort === 'xhigh') reasoningEffort = 'high';
  } else if (isVersionedGpt5 && reasoningEffort === 'minimal') {
    reasoningEffort = 'none';
  } else if (isGpt5 && !isVersionedGpt5 && reasoningEffort) {
    if (reasoningEffort === 'none') reasoningEffort = 'minimal';
    if (reasoningEffort === 'xhigh') reasoningEffort = 'high';
  }
  const verbosity = isGpt5 || isGpt6
    ? normalizeVerbosity(
        config.verbosity ?? process.env.AGENT_OPENAI_TEXT_VERBOSITY,
      )
    : undefined;

  const fields: ChatOpenAIFields = {
    model: config.modelId,
    // Modern reasoning models need Responses for function tools. Keep
    // OpenAI-compatible third-party endpoints on their existing chat API.
    useResponsesApi: config.provider === 'openai' && (isGpt5 || isGpt6),
    apiKey,
    // Reasoning models choose their own sampling parameters. Sending legacy
    // temperature/top-p/penalty defaults can make otherwise valid requests
    // fail on newer model snapshots.
    temperature: isReasoningModel ? undefined : config.temperature ?? 0,
    maxTokens: config.maxTokens,
    topP: isReasoningModel ? undefined : config.topP,
    presencePenalty: isReasoningModel ? undefined : config.presencePenalty,
    frequencyPenalty: isReasoningModel ? undefined : config.frequencyPenalty,
    reasoning: reasoningEffort ? { effort: reasoningEffort } : undefined,
    verbosity,
    // OpenAI only: compatible third-party endpoints may reject the field.
    promptCacheKey:
      config.provider === 'openai' ? config.promptCacheKey : undefined,
    streaming: true,
    configuration: baseURL ? { baseURL } : undefined,
  };
  return new ChatOpenAI(
    fields.useResponsesApi
      ? { ...fields, responses: new UnstoredResponses(fields) }
      : fields,
  );
}

function normalizeReasoningEffort(value?: string) {
  if (!value) return undefined;
  const normalized = value.toLowerCase();
  return ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(normalized)
    ? (normalized as 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh')
    : undefined;
}

function normalizeVerbosity(value?: string) {
  if (!value) return undefined;
  const normalized = value.toLowerCase();
  return ['low', 'medium', 'high'].includes(normalized)
    ? (normalized as 'low' | 'medium' | 'high')
    : undefined;
}
