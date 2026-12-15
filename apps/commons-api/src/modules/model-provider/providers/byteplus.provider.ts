import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ChatOpenAI } from '@langchain/openai';
import { modelArkApiKey, modelArkBaseUrl } from '~/utils/modelark';
import type { ModelConfig } from '../model-provider.interface';
import { getModelInfo } from '../model-registry';

export function buildBytePlusModel(config: ModelConfig): ChatOpenAI {
  if (!getModelInfo('byteplus', config.modelId)) {
    throw new BadRequestException('Choose a BytePlus model from the Commons model catalog.');
  }
  const apiKey = modelArkApiKey();
  if (!apiKey) {
    throw new ServiceUnavailableException('BytePlus ModelArk is not configured in this environment.');
  }
  return new ChatOpenAI({
    model: config.modelId,
    apiKey,
    configuration: { baseURL: modelArkBaseUrl() },
    useResponsesApi: false,
    streaming: true,
    // ModelArk returns usage automatically for the V4.1 Flash family.
    streamUsage: !config.modelId.startsWith('deepseek-v4-1-flash'),
    maxTokens: Math.max(1, config.maxTokens ?? 2_000),
    temperature: config.temperature,
    topP: config.topP,
    // ModelArk thinking tools require sending reasoning_content back on
    // subsequent turns. Standard chat works with the shared message history.
    modelKwargs: { thinking: { type: 'disabled' } },
  });
}
