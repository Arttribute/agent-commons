import { currentModelId, DEFAULT_MODEL_ID, getModelInfo, MODEL_REGISTRY } from './model-registry';
import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ModelConfig, ModelProviderName } from './model-provider.interface';
import { buildOpenAIModel } from './providers/openai.provider';
import { buildAnthropicModel } from './providers/anthropic.provider';
import { buildOllamaModel } from './providers/ollama.provider';
import { buildGoogleModel } from './providers/google.provider';
import { buildGroqModel } from './providers/groq.provider';
import { buildMistralModel } from './providers/mistral.provider';
import { buildBytePlusModel } from './providers/byteplus.provider';
import { modelArkApiKey } from '~/utils/modelark';

export const DEFAULT_MODEL_CONFIG: ModelConfig = {
  provider: 'openai',
  modelId: DEFAULT_MODEL_ID,
};

@Injectable()
export class ModelProviderFactory {
  private readonly logger = new Logger(ModelProviderFactory.name);

  /**
   * Build a LangChain chat model from a ModelConfig.
   * Falls back to DEFAULT_MODEL_CONFIG if no config provided.
   */
  build(config?: Partial<ModelConfig>): BaseChatModel {
    const resolved: ModelConfig = {
      ...DEFAULT_MODEL_CONFIG,
      ...config,
    };
    resolved.modelId = currentModelId(resolved.provider, resolved.modelId);

    this.logger.debug(
      `Building model: ${resolved.provider}/${resolved.modelId}`,
    );

    switch (resolved.provider as ModelProviderName) {
      case 'openai':
      case 'openrouter':
      case 'xai':
      case 'custom':
        return buildOpenAIModel(resolved);
      case 'hosted-free':
        return buildOpenAIModel({ ...resolved, maxTokens: Math.min(resolved.maxTokens ?? 2048, 2048) });
      case 'byteplus':
        return buildBytePlusModel(resolved);
      case 'anthropic':
        return buildAnthropicModel(resolved);
      case 'google':
        return buildGoogleModel(resolved) as unknown as BaseChatModel;
      case 'groq':
        return buildGroqModel(resolved);
      case 'mistral':
        return buildMistralModel(resolved);
      case 'ollama':
        return buildOllamaModel(resolved);
      default: {
        this.logger.warn(
          `Unknown provider "${resolved.provider}", falling back to OpenAI`,
        );
        return buildOpenAIModel({ ...resolved, provider: 'openai' });
      }
    }
  }

  /**
   * Convenience: build from a session model JSONB (supports both old {name} and new {provider, modelId} formats).
   */
  buildFromSessionModel(
    sessionModel: Record<string, any> | null | undefined,
    agentConfig?: Partial<ModelConfig>,
  ): BaseChatModel {
    return this.build(this.resolveSessionModel(sessionModel, agentConfig));
  }

  /** Resolve the exact model configuration used for both billing and runtime. */
  resolveSessionModel(
    sessionModel: Record<string, any> | null | undefined,
    agentConfig?: Partial<ModelConfig>,
  ): ModelConfig {
    if (!sessionModel || sessionModel.source === "agent") {
      return this.platformConfig({ ...DEFAULT_MODEL_CONFIG, ...agentConfig });
    }

    // Support legacy format: { name: 'gpt-5.5' }
    const provider =
      sessionModel.provider ??
      this.inferProviderFromModelName(sessionModel.name) ??
      'openai';
    const modelId =
      sessionModel.modelId ?? sessionModel.name ?? DEFAULT_MODEL_CONFIG.modelId;

    return this.platformConfig({
      provider,
      modelId,
      apiKey: sessionModel.apiKey ?? (provider === agentConfig?.provider ? agentConfig?.apiKey : undefined),
      baseUrl: sessionModel.baseUrl ?? (provider === agentConfig?.provider ? agentConfig?.baseUrl : undefined),
      temperature: sessionModel.temperature ?? agentConfig?.temperature,
      maxTokens: sessionModel.maxTokens ?? agentConfig?.maxTokens,
      topP: sessionModel.topP ?? agentConfig?.topP,
      presencePenalty:
        sessionModel.presencePenalty ?? agentConfig?.presencePenalty,
      frequencyPenalty:
        sessionModel.frequencyPenalty ?? agentConfig?.frequencyPenalty,
      reasoningEffort:
        sessionModel.reasoningEffort ?? agentConfig?.reasoningEffort,
      verbosity: sessionModel.verbosity ?? agentConfig?.verbosity,
    });
  }

  private platformConfig(config: ModelConfig): ModelConfig {
    if (config.provider !== 'byteplus') return config;
    this.resolveRunModel(config);
    // Use the runtime key and ordinary platform credit authorization.
    return { ...config, apiKey: undefined, baseUrl: undefined };
  }

  /** A per-turn platform model must never inherit a different provider's BYOK credentials. */
  resolveRunModel(selection: unknown): ModelConfig {
    if (!selection || typeof selection !== 'object')
      throw new BadRequestException('Invalid model selection');
    const { provider, modelId } = selection as Record<string, unknown>;
    const model = MODEL_REGISTRY.find(
      (entry) =>
        entry.provider === provider &&
        entry.modelId === currentModelId(String(provider), String(modelId)) &&
        entry.tier !== 'local',
    );
    if (!model)
      throw new BadRequestException(
        'Choose a model from the Commons model catalog',
      );
    if (model.provider === 'hosted-free' && (!process.env.HOSTED_FREE_MODEL_BASE_URL || !process.env.HOSTED_FREE_MODEL_API_KEY)) {
      throw new BadRequestException('The Commons Free model is not available yet.');
    }
    if (model.provider === 'byteplus' && !modelArkApiKey()) {
      throw new BadRequestException('BytePlus ModelArk is not configured in this environment.');
    }
    return { provider: model.provider, modelId: model.modelId, ...(model.provider === 'hosted-free' ? { maxTokens: 2048 } : {}) };
  }

  /** Infer provider from a legacy model name string */
  private inferProviderFromModelName(
    name?: string,
  ): ModelProviderName | undefined {
    if (!name) return undefined;
    if (
      name.startsWith('gpt-') ||
      /^o[134](-|$)/.test(name)
    )
      return 'openai';
    if (name.startsWith('grok-')) return 'xai';
    if (getModelInfo('byteplus', name)) return 'byteplus';
    if (name.startsWith('claude-')) return 'anthropic';
    if (name.startsWith('gemini-')) return 'google';
    if (name.startsWith('mistral-') || name.startsWith('mixtral-'))
      return 'mistral';
    if (name.startsWith('llama') || name.startsWith('qwen')) return 'ollama';
    return undefined;
  }
}
