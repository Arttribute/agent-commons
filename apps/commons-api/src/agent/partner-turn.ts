import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AIMessageChunk } from '@langchain/core/messages';
import { randomUUID } from 'node:crypto';
import { Observable } from 'rxjs';
import { z } from 'zod';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';
import type { ModelProviderFactory } from '~/modules/model-provider/model-provider.factory';
import { calculateCost, DEFAULT_MODEL_ID } from '~/modules/model-provider/model-registry';
import type { UsageService } from '~/modules/usage/usage.service';
import { extractTokenUsageFromLLMResult } from '~/modules/usage/token-usage.util';
import type { AgentService } from './agent.service';
import {
  ExpressionReader,
  expressionGuide,
  expressionList,
  readExpressions,
  type ExpressionMark,
} from './expressions';

// Mirror the gateway's restricted project key rule. Only authenticated
// principal claims decide which runtime is available, never a field in JSON.
export function restrictedPartner(p?: ApiKeyPrincipal) {
  return Boolean(
    p?.authMethod === 'gateway' &&
      p.projectId &&
      p.scopes?.some((scope) =>
        /^(runtime|distribution|storage|billing):/.test(scope),
      ),
  );
}

/**
 * A key that may only run agents beside the runtime gets isolated text turns.
 * One that may also read agents was made for the agents themselves, so they run
 * whole: with their tools, memory and computer.
 */
export function isolatedPartner(p?: ApiKeyPrincipal) {
  return restrictedPartner(p) && !p!.scopes!.includes('agents:read');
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
    /** What the app's character can show. The model picks and places them. */
    expressions: expressionList.optional(),
  })
  .strict();

// Longer, streamed work for the same isolated runtime: a storyboard, a game
// document, or a description of a private reference. Images arrive inline from
// the partner server. URLs are never fetched and nothing is stored.
const imageData = z
  .string()
  .max(2_800_000)
  .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/);
const streamedTurn = z
  .object({
    agentId: z.string().min(1).max(128),
    messages: z.tuple([
      z
        .object({
          role: z.literal('user'),
          content: z.string().trim().min(1).max(120_000),
        })
        .strict(),
    ]),
    images: z.array(imageData).max(4).optional(),
    maxOutputTokens: z.number().int().min(16).max(32_000).optional(),
    reasoningEffort: z.enum(['none', 'low', 'medium', 'high']).optional(),
    computerRequest: textTurn.shape.computerRequest,
    provenance: textTurn.shape.provenance,
    expressions: expressionList.optional(),
  })
  .strict();

export type PartnerStreamEvent =
  | { type: 'delta'; text: string }
  /** Sent just before the words it belongs to. */
  | ({ type: 'expression' } & ExpressionMark)
  | { type: 'keepalive' }
  | { type: 'error'; message: string }
  | {
      type: 'done';
      content: string;
      expressions?: ExpressionMark[];
      usage: {
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
        cachedTokens: number;
      };
      metadata: {
        traceId: string;
        execution: 'isolated-text';
        complete: boolean;
        model: { provider: string; modelId: string };
      };
    };

type Dependencies = {
  /** `fresh` skips anything remembered from an earlier call. */
  getAgent: (input: {
    agentId: string;
    fresh?: boolean;
  }) => ReturnType<AgentService['getAgent']>;
  models: Pick<ModelProviderFactory, 'resolveRunModel' | 'build'>;
  usage: Pick<
    UsageService,
    'authorizeAgentRun' | 'authorizeModelCall' | 'finalizeAgentRun'
  > & { record: (event: Parameters<UsageService['record']>[0]) => Promise<unknown> };
};

function requirePartner(p: ApiKeyPrincipal) {
  if (
    !restrictedPartner(p) ||
    p.principalType !== 'user' ||
    !p.principalId ||
    !p.workspaceId ||
    !p.scopes?.includes('agents:run')
  ) {
    throw new ForbiddenException('Use a scoped partner project key');
  }
}

async function partnerAgent(
  p: ApiKeyPrincipal,
  agentId: string,
  { getAgent, models }: Pick<Dependencies, 'getAgent' | 'models'>,
) {
  const mine = (item: { workspaceId: string | null; ownerUserId: string | null }) =>
    item.workspaceId === p.workspaceId && item.ownerUserId === p.principalId;
  let agent = await getAgent({ agentId });
  // It may have moved here with its project a moment ago.
  if (!mine(agent)) agent = await getAgent({ agentId, fresh: true });
  if (
    !mine(agent) ||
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
    provider: agent.modelProvider ?? 'openai',
    modelId: agent.modelId ?? DEFAULT_MODEL_ID,
  });
  return { agent, instructions, model };
}

/** Saved instructions of an agent this project may use, for a live call. */
export async function partnerInstructions(
  p: ApiKeyPrincipal,
  agentId: string,
  dependencies: Pick<Dependencies, 'getAgent' | 'models'>,
) {
  return (await partnerAgent(p, agentId, dependencies)).instructions;
}

// Reasoning and tool parts never leave the runtime.
function textOf(content: AIMessageChunk['content']) {
  return typeof content === 'string'
    ? content
    : content
        .map((part) =>
          part.type === 'text' && typeof part.text === 'string'
            ? part.text
            : '',
        )
        .join('');
}

// No dispatcher, chat session, workspace prompt, connected accounts, tool
// bindings or memory. Meter the single call through the standard credit flow.
export async function partnerTurn(
  p: ApiKeyPrincipal,
  body: unknown,
  dependencies: Dependencies,
) {
  requirePartner(p);
  const { models, usage } = dependencies;
  const parsed = textTurn.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      'Supply one text message with no additional capabilities',
    );
  const { agentId, messages, expressions } = parsed.data;
  const {
    agent,
    instructions: saved,
    model,
  } = await partnerAgent(p, agentId, dependencies);
  const instructions = expressions
    ? saved + '\n\n' + expressionGuide(expressions)
    : saved;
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
      tokens.cacheWriteTokens,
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
    const answer = textOf(reply.content).trim();
    const acted = expressions && readExpressions(answer, expressions);
    const content = acted ? acted.text : answer;
    if (
      !content ||
      reply.tool_calls?.length ||
      reply.invalid_tool_calls?.length
    ) {
      throw new ServiceUnavailableException('Expected a text answer');
    }
    return {
      content,
      ...(acted ? { expressions: acted.marks } : {}),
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

/**
 * The same isolated turn, streamed. Validation and the credit hold finish
 * before the stream opens, so a refused request keeps its HTTP status. Closing
 * the connection stops the model and settles what was generated so far.
 */
export async function partnerStream(
  p: ApiKeyPrincipal,
  body: unknown,
  dependencies: Dependencies,
): Promise<Observable<PartnerStreamEvent>> {
  requirePartner(p);
  const { models, usage } = dependencies;
  const parsed = streamedTurn.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      'Supply one text message, up to four inline images and an output limit',
    );
  const { agentId, messages, images = [], expressions } = parsed.data;
  const { instructions: saved, model } = await partnerAgent(
    p,
    agentId,
    dependencies,
  );
  const instructions = expressions
    ? saved + '\n\n' + expressionGuide(expressions)
    : saved;
  const maxTokens = parsed.data.maxOutputTokens ?? 1024;
  const llm = models.build({
    ...model,
    maxTokens,
    reasoningEffort: parsed.data.reasoningEffort ?? 'low',
    ...(maxTokens <= 1024 ? { verbosity: 'low' as const } : {}),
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
  // Vision input is billed by the provider in tokens. Reserve a generous
  // allowance for each picture and settle the reported count.
  const visionReserve = 'x'.repeat(images.length * 8000);
  try {
    await usage.authorizeModelCall({
      ...meter,
      reservationId: creditReservationId,
      prompts: [instructions, prompt, visionReserve],
      maxOutputTokens: maxTokens,
    });
  } catch (error) {
    await usage.finalizeAgentRun(creditReservationId);
    throw error;
  }
  return new Observable<PartnerStreamEvent>((subscriber) => {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 280_000);
    const keepalive = setInterval(
      () => subscriber.next({ type: 'keepalive' }),
      10_000,
    );
    const run = async () => {
      const start = performance.now();
      let content = '';
      let whole: AIMessageChunk | undefined;
      let failed = false;
      const reader = expressions && new ExpressionReader(expressions);
      const send = (parts: ReturnType<ExpressionReader['push']>) => {
        for (const part of parts)
          subscriber.next(
            part.type === 'text' ? { type: 'delta', text: part.text } : part,
          );
      };
      try {
        const stream = await llm.stream(
          [
            { role: 'system', content: instructions },
            {
              role: 'user',
              content: images.length
                ? [
                    { type: 'text', text: prompt },
                    ...images.map((url) => ({
                      type: 'image_url',
                      image_url: { url },
                    })),
                  ]
                : prompt,
            },
          ],
          { signal: controller.signal },
        );
        for await (const chunk of stream) {
          whole = whole ? whole.concat(chunk) : chunk;
          const text = textOf(chunk.content);
          if (!text) continue;
          content += text;
          if (reader) send(reader.push(text));
          else subscriber.next({ type: 'delta', text });
        }
        if (reader) send(reader.end());
      } catch {
        failed = true;
      }
      const reported = whole
        ? extractTokenUsageFromLLMResult({
            generations: [[{ message: whole }]],
          })
        : undefined;
      // A stopped stream has no provider receipt. Charge the text that was
      // produced from a character estimate, never the whole reservation.
      const tokens =
        reported?.inputTokens && !failed
          ? reported
          : content
            ? (() => {
                const inputTokens =
                  Math.ceil((instructions.length + prompt.length) / 4) +
                  images.length * 1000;
                const outputTokens = Math.ceil(content.length / 4);
                return {
                  inputTokens,
                  outputTokens,
                  cachedTokens: 0,
                  cacheWriteTokens: 0,
                  totalTokens: inputTokens + outputTokens,
                };
              })()
            : undefined;
      if (tokens) {
        const { inputTokens, outputTokens, cachedTokens, totalTokens } = tokens;
        await usage.record({
          ...meter,
          agentId,
          traceId,
          durationMs: Math.round(performance.now() - start),
          creditReservationId,
          inputTokens,
          outputTokens,
          cachedTokens,
          totalTokens,
          costUsd: calculateCost(
            model.provider,
            model.modelId,
            inputTokens,
            outputTokens,
            cachedTokens,
            tokens.cacheWriteTokens,
          ),
        });
      }
      const spoken = (reader ? reader.text : content).trim();
      if (failed || !tokens || !spoken)
        return subscriber.next({
          type: 'error',
          message: 'Partner model unavailable',
        });
      const reason =
        whole?.response_metadata?.finish_reason ??
        (
          whole?.response_metadata?.incomplete_details as
            | { reason?: string }
            | undefined
        )?.reason;
      subscriber.next({
        type: 'done',
        content: spoken,
        ...(reader
          ? {
              expressions: reader.marks.map((m) => ({
                ...m,
                at: Math.min(m.at, spoken.length),
              })),
            }
          : {}),
        usage: {
          inputTokens: tokens.inputTokens,
          outputTokens: tokens.outputTokens,
          totalTokens: tokens.totalTokens,
          cachedTokens: tokens.cachedTokens,
        },
        metadata: {
          traceId,
          execution: 'isolated-text',
          complete: !/length|max/.test(String(reason ?? '')),
          model: { provider: model.provider, modelId: model.modelId },
        },
      });
    };
    void run()
      .catch(() =>
        subscriber.next({
          type: 'error',
          message: 'Partner model unavailable',
        }),
      )
      .finally(async () => {
        clearTimeout(deadline);
        clearInterval(keepalive);
        await usage.finalizeAgentRun(creditReservationId).catch(() => null);
        subscriber.complete();
      });
    return () => {
      clearInterval(keepalive);
      controller.abort();
    };
  });
}
