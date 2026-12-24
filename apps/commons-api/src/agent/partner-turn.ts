import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';
import type { ModelProviderFactory } from '~/modules/model-provider/model-provider.factory';
import { calculateCost } from '~/modules/model-provider/model-registry';
import type { UsageService } from '~/modules/usage/usage.service';
import { extractTokenUsageFromLLMResult } from '~/modules/usage/token-usage.util';
import type { AgentService } from './agent.service';

// Mirror the gateway's restricted project key rule. Only authenticated
// principal claims decide which runtime is available, never a field in JSON.
export function restrictedPartner(p?: ApiKeyPrincipal) {
  return Boolean(
    p?.authMethod === 'gateway' &&
      p.projectId &&
      p.scopes?.some((scope) => /^(runtime|distribution|storage|billing):/.test(scope)),
  );
}

const textTurn = z
  .object({
    agentId: z.string().min(1).max(128),
    messages: z.tuple([
      z
        .object({
          role: z.literal('user'),
          content: z.string().trim().min(1).max(4096),
        })
        .strict(),
    ]),
    computerRequest: z
      .object({ enabled: z.literal(false) })
      .strict()
      .optional(),
    provenance: z
      .object({ mode: z.literal('off') })
      .strict()
      .optional(),
  })
  .strict();

type Dependencies = {
  getAgent: AgentService['getAgent'];
  models: Pick<ModelProviderFactory, 'resolveRunModel' | 'build'>;
  usage: Pick<
    UsageService,
    'authorizeAgentRun' | 'authorizeModelCall' | 'record' | 'finalizeAgentRun'
  >;
};

// No dispatcher, chat session, workspace prompt, connected accounts, tool
// bindings or memory. Meter the single call through the standard credit flow.
export async function partnerTurn(
  p: ApiKeyPrincipal,
  body: unknown,
  { getAgent, models, usage }: Dependencies,
) {
  if (
    !restrictedPartner(p) ||
    p.principalType !== 'user' ||
    !p.principalId ||
    !p.workspaceId ||
    !p.scopes?.includes('agents:run')
  ) {
    throw new ForbiddenException('Use a scoped partner project key');
  }
  const parsed = textTurn.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      'Supply one text message with no additional capabilities',
    );
  const { agentId, messages } = parsed.data;
  const agent = await getAgent({ agentId });
  if (
    agent.workspaceId !== p.workspaceId ||
    agent.ownerUserId !== p.principalId ||
    agent.isDefault ||
    agent.isSystemManaged ||
    agent.runtimeType !== 'native' ||
    agent.modelApiKey ||
    agent.modelBaseUrl
  ) {
    throw new ForbiddenException(
      'Use a native, workspace-owned agent with a platform model',
    );
  }
  const instructions = agent.instructions?.trim();
  if (!instructions || instructions.length > 8192) {
    throw new BadRequestException(
      'Configure agent instructions of up to 8192 characters',
    );
  }
  const model = models.resolveRunModel({
    provider: agent.modelProvider,
    modelId: agent.modelId,
  });
  const maxTokens = Math.min(512, Math.max(1, agent.maxTokens ?? 512));
  const llm = models.build({
    ...model,
    maxTokens,
    reasoningEffort: 'low',
    verbosity: 'low',
  });
  const traceId = randomUUID();
  const meter = {
    provider: model.provider,
    modelId: model.modelId,
    isByok: false,
  };
  const reservation = await usage.authorizeAgentRun({
    ...meter,
    traceId,
    principalId: p.principalId,
    workspaceId: p.workspaceId,
    agentId,
  });
  const creditReservationId = reservation?.reservationId;
  const prompt = messages[0].content;
  try {
    await usage.authorizeModelCall({
      ...meter,
      reservationId: creditReservationId,
      prompts: [instructions, prompt],
      maxOutputTokens: maxTokens,
    });
    const start = performance.now();
    const reply = await llm
      .invoke(
        [
          { role: 'system', content: instructions },
          { role: 'user', content: prompt },
        ],
        { signal: AbortSignal.timeout(9000) },
      )
      .catch(() => {
        throw new ServiceUnavailableException('Partner model unavailable');
      });
    const durationMs = Math.round(performance.now() - start);
    const tokens = extractTokenUsageFromLLMResult({
      generations: [[{ message: reply }]],
    });
    if (!tokens?.inputTokens)
      throw new ServiceUnavailableException('Missing model usage');
    const { inputTokens, outputTokens, cachedTokens, totalTokens } = tokens;
    const costUsd = calculateCost(
      model.provider,
      model.modelId,
      inputTokens,
      outputTokens,
      cachedTokens,
    );
    await usage.record({
      ...meter,
      agentId,
      traceId,
      durationMs,
      creditReservationId,
      inputTokens,
      outputTokens,
      cachedTokens,
      totalTokens,
      costUsd,
    });
    const content =
      typeof reply.content === 'string'
        ? reply.content.trim()
        : reply.content
            .filter(
              (part) => part.type === 'text' && typeof part.text === 'string',
            )
            .map((part) => part.text)
            .join('')
            .trim();
    if (
      !content ||
      reply.tool_calls?.length ||
      reply.invalid_tool_calls?.length
    ) {
      throw new ServiceUnavailableException('Expected a text answer');
    }
    return {
      content,
      usage: { inputTokens, outputTokens, totalTokens, cachedTokens },
      metadata: {
        traceId,
        execution: 'isolated-text',
        model: { provider: model.provider, modelId: model.modelId },
      },
    };
  } finally {
    await usage.finalizeAgentRun(creditReservationId);
  }
}
