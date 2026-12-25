import {
  readAloud,
  readModel,
  maxReadCost,
  premiumModel,
  premiumMax,
} from './read-aloud';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { UsageService } from '~/modules/usage';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';

export type ProjectRequest = Request & { principal?: ApiKeyPrincipal };
export function requireProject(req: ProjectRequest, scope: string) {
  const p = req.principal;
  if (
    p?.authMethod !== 'gateway' ||
    !p.projectId ||
    !p.workspaceId ||
    !p.scopes?.includes(scope)
  )
    throw new ForbiddenException('Use a scoped project credential');
  return { ...p, projectId: p.projectId };
}
const predicates = z
  .object({
    input: z.string().trim().min(1).max(4096),
    questions: z
      .array(
        z
          .object({
            name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
            instructions: z.string().trim().min(1).max(600),
          })
          .strict(),
      )
      .min(1)
      .max(8),
  })
  .strict()
  .refine(
    (d) => new Set(d.questions.map((q) => q.name)).size === d.questions.length,
  );
const speech = z
  .object({
    voice: z.string().regex(/^[a-z0-9_-]{1,32}$/),
    text: z.string().trim().min(1).max(600),
    // Delivery and container apply to the streaming fast- voices only.
    style: z.string().trim().min(1).max(400).optional(),
    format: z.enum(['mp3', 'pcm', 'wav']).optional(),
  })
  .strict()
  .refine((v) => v.voice.startsWith('fast-') || (!v.style && !v.format));
// A dedicated speech model reads its input verbatim and starts sending audio
// before the sentence is finished. The realtime voices hold back a whole
// readback to compare its transcript. Pick per product need.
export const fastVoices = [
  'alloy',
  'ash',
  'ballad',
  'cedar',
  'coral',
  'echo',
  'fable',
  'marin',
  'nova',
  'onyx',
  'sage',
  'shimmer',
  'verse',
] as const;
export const fastModel = 'gpt-4o-mini-tts';
// $0.60 per million text tokens and $12 per million audio tokens, with about
// 1,250 audio tokens a minute. The endpoint reports no usage, so charge a slow
// reading pace of 12 characters a second.
export function fastSpeechCost(characters: number) {
  return (
    (characters / 4) * (0.6 / 1e6) +
    Math.max(1, characters / 12) * (1250 / 60) * (12 / 1e6)
  );
}
export function probabilities(data: unknown, names: string[]) {
  const result = z
    .object({
      answers: z.array(
        z.object({ name: z.string(), probability: z.number().min(0).max(1) }),
      ),
    })
    .parse(data);
  const byName = new Map(result.answers.map((a) => [a.name, a.probability]));
  if (
    names.length !== result.answers.length ||
    names.some((n) => !byName.has(n))
  )
    throw new Error('Incomplete decision');
  return Object.fromEntries(byName);
}

// Standard processing for short text. The API includes cache hits and writes in
// input_tokens. Only the aggregate amounts are retained by the credit service.
export function decisionUsage(response: unknown) {
  const count = z.number().int().nonnegative();
  const { usage } = z
    .object({
      usage: z.object({
        input_tokens: count.positive(),
        input_tokens_details: z
          .object({
            cached_tokens: count.default(0),
            cache_write_tokens: count.default(0),
          })
          .optional(),
      }),
    })
    .parse(response);
  const inputTokens = usage.input_tokens;
  const cachedTokens = usage.input_tokens_details?.cached_tokens ?? 0;
  const cacheWriteTokens = usage.input_tokens_details?.cache_write_tokens ?? 0;
  if (cachedTokens + cacheWriteTokens > inputTokens)
    throw Error('Inconsistent decision usage');
  return { inputTokens, cachedTokens, cacheWriteTokens };
}
export function decisionCost(
  usage: ReturnType<typeof decisionUsage>,
  perMillion: number,
) {
  const { inputTokens, cachedTokens, cacheWriteTokens } = usage;
  const regular = inputTokens - cachedTokens - cacheWriteTokens;
  return (
    (perMillion * (regular + cachedTokens * 0.1 + cacheWriteTokens * 1.25)) /
    1_000_000
  );
}

@Controller({ version: '1', path: 'runtime' })
export class RuntimeController {
  constructor(private readonly usage: UsageService) {}
  // Estimate a ceiling first. Settle the reported usage before returning the result.
  // Refuse unrated deployments. Keep prices, provider keys and voice grants server-side.
  private async invoke<T>(
    req: ProjectRequest,
    res: Response,
    capability: string,
    model: string,
    units: number,
    price: number,
    call: () => Promise<T>,
    meter?: (value: T) => {
      units: number;
      cost: number;
      details: Record<string, number>;
    },
  ) {
    const p = requireProject(req, 'runtime:' + capability);
    if (!Number.isFinite(price) || price <= 0)
      throw new ServiceUnavailableException('Runtime rate unavailable');
    const cost = (units * price) / 1000;
    const id = 'runtime:' + randomUUID();
    const metadata = { model, units, projectId: p.projectId };
    const hold = await this.usage.authorizeCapability({
      principalId: p.principalId,
      capability,
      estimatedCostUsd: cost,
      idempotencyKey: id,
      metadata,
    });
    let output: T;
    let actual: {
      units: number;
      cost: number;
      details: Record<string, number>;
    } = { units, cost, details: {} };

    try {
      output = await call();
      if (meter) actual = meter(output);
      if (
        !Number.isFinite(actual.cost) ||
        actual.cost <= 0 ||
        actual.cost > cost
      )
        throw Error('Unexpected runtime charge');
    } catch {
      await this.usage.releaseCapability(hold?.reservationId);
      throw new ServiceUnavailableException('Runtime unavailable');
    }
    await this.usage.settleCapability({
      reservationId: hold?.reservationId,
      capability,
      actualCostUsd: actual.cost,
      idempotencyKey: id + ':capture',
      metadata: { ...metadata, units: actual.units, ...actual.details },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('x-commons-runtime-model', model);
    res.setHeader('x-commons-runtime-units', String(actual.units));
    return output;
  }
  @Post('decisions')
  async decide(
    @Req() req: ProjectRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    requireProject(req, 'runtime:decisions');
    const parsed = predicates.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Supply text and up to eight unique predicates',
      );
    const { input, questions } = parsed.data;
    const model = 'gpt-6-luna';
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new ServiceUnavailableException('Decisions unavailable');
    const rate = Number(process.env.OPENAI_DECISIONS_USD_PER_MILLION ?? '0.10');
    const payload = JSON.stringify({
      model,
      input,
      questions: questions.map((q) => ({ ...q, type: 'predicate' })),
    });
    // A byte per token plus provider framing, with the worst-case cache-write premium.
    const ceiling = Buffer.byteLength(payload) + 4096;
    return this.invoke(
      req,
      res,
      'decisions',
      model,
      ceiling,
      (rate * 1.25) / 1000,
      async () => {
        const r = await fetch('https://api.openai.com/v1/decisions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + key,
          },
          body: payload,
          signal: AbortSignal.timeout(3500),
        });
        if (!r.ok) throw new Error();
        const response = await r.json();
        return {
          data: {
            model,
            usage: decisionUsage(response),
            probabilities: probabilities(
              response,
              questions.map((q) => q.name),
            ),
          },
        };
      },
      ({ data }) => ({
        units: data.usage.inputTokens,
        cost: decisionCost(data.usage, rate),
        details: data.usage,
      }),
    );
  }
  @Post('speech')
  async speak(
    @Req() req: ProjectRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const p = requireProject(req, 'runtime:speech');
    const parsed = speech.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Supply a voice alias and short text');
    const { voice, text } = parsed.data;
    if (
      /^premium-(marin|cedar|coral)$/.test(voice) ||
      voice === 'studio-marin' ||
      voice === 'studio-cedar' ||
      voice === 'studio-coral'
    ) {
      const key = process.env.OPENAI_API_KEY;
      const premium = voice.startsWith('premium-');
      const model = premium ? premiumModel : readModel;
      if (!key) throw new ServiceUnavailableException('Speech unavailable');
      const value = await this.invoke(
        req,
        res,
        'speech',
        model,
        1,
        1000 * (premium ? premiumMax : maxReadCost),
        () =>
          readAloud(
            text,
            voice.split('-')[1] as 'marin' | 'cedar' | 'coral',
            key,
            model,
          ),
        (result) => ({
          units: Array.from(text).length,
          cost: result.cost,
          details: result.details,
        }),
      );
      return new StreamableFile(value.audio, { type: 'audio/wav' });
    }
    const fast = fastVoices.find((name) => voice === 'fast-' + name);
    if (fast) {
      const key = process.env.OPENAI_API_KEY;
      if (!key) throw new ServiceUnavailableException('Speech unavailable');
      const { style, format = 'mp3' } = parsed.data;
      const characters = Array.from(text).length;
      const abort = new AbortController();
      res.once?.('close', () => abort.abort());
      return this.invoke(
        req,
        res,
        'speech',
        fastModel,
        characters,
        (1000 * fastSpeechCost(characters)) / characters,
        async () => {
          const r = await fetch('https://api.openai.com/v1/audio/speech', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer ' + key,
            },
            body: JSON.stringify({
              model: fastModel,
              voice: fast,
              input: text,
              response_format: format,
              ...(style ? { instructions: style } : {}),
            }),
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
          });
          if (!r.ok || !r.body) throw new Error();
          return new StreamableFile(Readable.fromWeb(r.body as any), {
            type:
              format === 'mp3'
                ? 'audio/mpeg'
                : format === 'wav'
                  ? 'audio/wav'
                  : 'audio/pcm',
          });
        },
      );
    }
    let voiceId: unknown;
    try {
      voiceId = JSON.parse(process.env.RUNTIME_VOICES_JSON || '{}')[
        p.projectId
      ]?.[voice];
    } catch {}
    if (typeof voiceId !== 'string' || !/^[-\w]{5,80}$/.test(voiceId))
      throw new ForbiddenException('Voice unavailable for this project');
    const model = 'eleven_flash_v2_5';
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) throw new ServiceUnavailableException('Speech unavailable');
    return this.invoke(
      req,
      res,
      'speech',
      model,
      Array.from(text).length,
      Number(
        process.env.RUNTIME_USD_PER_1K_SPEECH_CHARS ??
          process.env.ELEVENLABS_TTS_COST_USD_PER_1K_CHARACTERS,
      ),
      async () => {
        const r = await fetch(
          'https://api.elevenlabs.io/v1/text-to-speech/' +
            voiceId +
            '/stream?enable_logging=false',
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'xi-api-key': key },
            body: JSON.stringify({ text, model_id: model }),
            signal: AbortSignal.timeout(15000),
          },
        );
        if (
          !r.ok ||
          !r.body ||
          !r.headers.get('content-type')?.startsWith('audio/')
        )
          throw new Error();
        return new StreamableFile(Readable.fromWeb(r.body as any), {
          type: 'audio/mpeg',
        });
      },
    );
  }
}
