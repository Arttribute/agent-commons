import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  HttpException,
  Logger,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { AIMessageChunk } from '@langchain/core/messages';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppMeter } from '~/capacity/app-meter.service';
import { textModelAccess } from '~/catalog/access';
import { ModelProviderFactory } from '~/modules/model-provider/model-provider.factory';
import { calculateCost } from '~/modules/model-provider/model-registry';
import { extractTokenUsageFromLLMResult } from '~/modules/usage/token-usage.util';
import {
  ChatError,
  checkOptions,
  findTextModel,
  finishReason,
  parseChatRequest,
  providerError,
  textOf,
  toMessages,
  toolCalls,
  type ChatRequest,
} from './chat-completions';
import { requireProject, type ProjectRequest } from './runtime.controller';

const longest = 280_000;

/** Every refusal, wherever it came from, in the shape clients expect. */
@Catch()
export class ChatErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ChatErrorFilter.name);
  catch(problem: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (!(problem instanceof HttpException))
      this.logger.error((problem as Error)?.stack ?? String(problem));
    if (res.headersSent) return void res.end();
    const error =
      problem instanceof HttpException
        ? problem
        : new ChatError(500, 'internal_error', 'Something went wrong here. Try again.');
    res.status(error.getStatus()).json(errorBody(error));
  }
}

function errorBody(error: HttpException) {
  const status = error.getStatus();
  const given = error.getResponse();
  const body = (typeof given === 'string' ? { message: given } : given) as Record<string, any>;
  return {
    error: {
      message: Array.isArray(body.message) ? body.message.join('. ') : (body.message ?? error.message),
      type:
        status === 401 ? 'authentication_error'
        : status === 402 ? 'insufficient_quota'
        : status === 403 ? 'permission_error'
        : status === 429 ? 'rate_limit_error'
        : status >= 500 ? 'api_error'
        : 'invalid_request_error',
      code: body.code ?? null,
      param: body.param ?? null,
    },
  };
}

/** Calls a model directly: no agent, tools of ours, memory or stored text. */
@Controller({ version: '1', path: 'chat/completions' })
@UseFilters(ChatErrorFilter)
export class ChatController {
  private readonly logger = new Logger(ChatController.name);
  constructor(
    private readonly models: ModelProviderFactory,
    private readonly usage: AppMeter,
  ) {}

  @Post()
  async complete(@Req() req: ProjectRequest, @Body() body: unknown, @Res() res: Response) {
    const p = requireProject(req, 'runtime:chat');
    const request = parseChatRequest(body);
    const model = findTextModel(request.model);
    const access = await textModelAccess(model.provider);
    if (access !== 'ready')
      throw new ChatError(
        400,
        access === 'own_key' ? 'own_key_required' : 'model_unavailable',
        access === 'own_key'
          ? `${model.displayName} runs on your own ${model.provider} key. Add it to an agent to use this model.`
          : `${model.displayName} is not hosted here.`,
        'model',
      );
    checkOptions(request, model);

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(longest)]);
    const { messages, prompts, images } = await toMessages(request, model, signal);
    const maxTokens = Math.min(
      request.max_completion_tokens ?? request.max_tokens ?? 4096,
      model.provider === 'hosted-free' ? 2048 : 64_000,
    );

    const meter = { provider: model.provider, modelId: model.modelId, isByok: false };
    const traceId = randomUUID();
    const hold = await this.usage.authorizeAgentRun({
      ...meter,
      traceId,
      principalId: p.principalId,
      workspaceId: p.workspaceId,
    });
    const creditReservationId = hold?.reservationId;
    const started = performance.now();
    let whole: AIMessageChunk | undefined;
    let settled = false;
    const settle = async () => {
      if (settled) return undefined;
      settled = true;
      const reported = whole
        ? extractTokenUsageFromLLMResult({ generations: [[{ message: whole }]] })
        : undefined;
      // A stopped answer has no receipt. Charge only what was produced.
      const written = whole ? textOf(whole.content).length + JSON.stringify(toolCalls(whole)).length - 2 : 0;
      const inputTokens = Math.ceil(prompts.join('').length / 4) + images * 1000;
      const outputTokens = Math.ceil(written / 4);
      const tokens = reported?.inputTokens
        ? reported
        : written > 0
          ? { inputTokens, outputTokens, cachedTokens: 0, cacheWriteTokens: 0, totalTokens: inputTokens + outputTokens }
          : undefined;
      if (tokens)
        await this.usage.record({
          ...meter,
          traceId,
          durationMs: Math.round(performance.now() - started),
          creditReservationId,
          inputTokens: tokens.inputTokens,
          outputTokens: tokens.outputTokens,
          cachedTokens: tokens.cachedTokens,
          totalTokens: tokens.totalTokens,
          costUsd: calculateCost(
            model.provider, model.modelId, tokens.inputTokens, tokens.outputTokens,
            tokens.cachedTokens, tokens.cacheWriteTokens,
          ),
        });
      return tokens;
    };

    try {
      await this.usage.authorizeModelCall({
        ...meter,
        reservationId: creditReservationId,
        prompts: [...prompts, 'x'.repeat(images * 8000)],
        maxOutputTokens: maxTokens,
      });
      const llm = this.runnable(request, model, maxTokens);
      const stream = await llm.stream(messages, { signal }).catch((error: unknown) => {
        throw this.failed(error, model, signal);
      });
      const base = {
        id: `chatcmpl-${traceId.replaceAll('-', '')}`,
        created: Math.floor(Date.now() / 1000),
        model: model.modelId,
      };
      res.setHeader('Cache-Control', 'no-store');

      if (!request.stream) {
        try {
          for await (const chunk of stream) whole = whole ? whole.concat(chunk) : chunk;
        } catch (error) {
          throw this.failed(error, model, signal);
        }
        const tokens = await settle();
        const calls = toolCalls(whole);
        const content = whole ? textOf(whole.content) : '';
        if (!content && !calls.length && finishReason(whole) === 'stop')
          throw new ChatError(503, 'model_unavailable', `${model.displayName} returned an empty answer. Try again.`);
        return void res.status(200).json({
          ...base,
          object: 'chat.completion',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: content || null,
                ...(calls.length ? { tool_calls: calls } : {}),
              },
              finish_reason: finishReason(whole),
            },
          ],
          usage: usageOf(tokens),
        });
      }
      await this.send(res, stream, base, request, model, signal, settle, (next) => (whole = next), () => whole);
    } finally {
      await settle().catch((error) => this.logger.error(`Usage was not recorded: ${error.message}`));
      await this.usage.finalizeAgentRun(creditReservationId).catch(() => null);
    }
  }

  private async send(
    res: Response,
    stream: AsyncIterable<AIMessageChunk>,
    base: { id: string; created: number; model: string },
    request: ChatRequest,
    model: ReturnType<typeof findTextModel>,
    signal: AbortSignal,
    settle: () => Promise<Parameters<typeof usageOf>[0]>,
    keep: (whole: AIMessageChunk) => void,
    current: () => AIMessageChunk | undefined,
  ) {
    const send = (data: unknown) => res.write(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);
    const piece = (delta: object, finish_reason: string | null = null) =>
      send({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] });
    const open = () => {
      if (res.headersSent) return;
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      piece({ role: 'assistant', content: '' });
    };
    // A model can think for a while before its first word.
    const quiet = setInterval(() => {
      open();
      res.write(': keepalive\n\n');
    }, 15_000);
    /** Providers number tool calls differently. Callers get 0, 1, 2. */
    const slots = new Map<string, number>();
    try {
      for await (const chunk of stream) {
        const whole = current();
        keep(whole ? whole.concat(chunk) : chunk);
        const words = textOf(chunk.content);
        if (words) {
          open();
          piece({ content: words });
        }
        for (const part of chunk.tool_call_chunks ?? []) {
          const key = String(part.index ?? part.id ?? slots.size);
          const first = !slots.has(key);
          if (first) slots.set(key, slots.size);
          open();
          piece({
            tool_calls: [
              {
                index: slots.get(key),
                ...(first ? { id: part.id || `call_${slots.get(key)}`, type: 'function' } : {}),
                function: { ...(first ? { name: part.name ?? '' } : {}), arguments: part.args ?? '' },
              },
            ],
          });
        }
      }
      open();
      piece({}, finishReason(current()));
      const tokens = await settle();
      if (request.stream_options?.include_usage)
        send({ ...base, object: 'chat.completion.chunk', choices: [], usage: usageOf(tokens) });
      send('[DONE]');
    } catch (error) {
      const failure = this.failed(error, model, signal);
      // Nothing sent yet, so the caller can still have a proper status.
      if (!res.headersSent) throw failure;
      if (!res.destroyed) send(errorBody(failure));
    } finally {
      clearInterval(quiet);
    }
    res.end();
  }

  private runnable(request: ChatRequest, model: ReturnType<typeof findTextModel>, maxTokens: number) {
    const llm = this.models.build({
      provider: model.provider,
      modelId: model.modelId,
      maxTokens,
      // These models choose for themselves unless the caller says otherwise.
      temperature: request.temperature ?? 1,
      topP: request.top_p ?? undefined,
      presencePenalty: request.presence_penalty ?? undefined,
      frequencyPenalty: request.frequency_penalty ?? undefined,
      reasoningEffort: request.reasoning_effort ?? undefined,
      verbosity: request.verbosity ?? undefined,
    });
    const options: Record<string, unknown> = {
      ...(request.stop ? { stop: [request.stop].flat() } : {}),
      ...(request.response_format && request.response_format.type !== 'text'
        ? { response_format: request.response_format }
        : {}),
    };
    if (request.tools?.length && request.tool_choice !== 'none') {
      const choice = request.tool_choice;
      return llm.bindTools!(request.tools as any, {
        ...options,
        ...(choice && choice !== 'auto'
          ? { tool_choice: typeof choice === 'string' ? (model.provider === 'openai' ? 'required' : 'any') : choice.function.name }
          : {}),
      } as any);
    }
    return Object.keys(options).length ? (llm as any).withConfig(options) : llm;
  }

  private failed(error: unknown, model: ReturnType<typeof findTextModel>, signal: AbortSignal) {
    if (error instanceof HttpException) return error;
    const failure = providerError(signal.aborted ? (signal.reason ?? error) : error, model);
    if (!signal.aborted)
      this.logger.warn(`${model.modelId}: ${String((error as Error)?.message ?? error).slice(0, 300)}`);
    return failure;
  }
}

function usageOf(
  tokens?: { inputTokens: number; outputTokens: number; cachedTokens: number; totalTokens: number },
) {
  return {
    prompt_tokens: tokens?.inputTokens ?? 0,
    completion_tokens: tokens?.outputTokens ?? 0,
    total_tokens: (tokens?.inputTokens ?? 0) + (tokens?.outputTokens ?? 0),
    prompt_tokens_details: { cached_tokens: tokens?.cachedTokens ?? 0 },
  };
}
