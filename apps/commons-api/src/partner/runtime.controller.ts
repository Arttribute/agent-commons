import {
  readAloud,
  readModel,
  maxReadCost,
  premiumModel,
  premiumMax,
  stayReady,
} from './read-aloud';
import { knownVoice, premiumCeiling, speechCost, speechModel, speechReady, speechTypes, streamPremium, streamSpeech } from '~/audio/speech';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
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
import { decisionCost, decisionUsage } from './decision-cost';
import { AppMeter } from '~/capacity/app-meter.service';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';

export { decisionCost, decisionUsage };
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
    text: z.string().trim().min(1).max(1200),
    // Delivery is for fast voices. A container is for voices that stream: the
    // fast ones, and a premium one when it is asked for.
    style: z.string().trim().min(1).max(400).optional(),
    format: z.enum(['mp3', 'pcm', 'wav']).optional(),
  })
  .strict()
  .refine((v) => v.voice.startsWith('fast-') || (!v.style && (!v.format || v.voice.startsWith('premium-'))))
  // A reading that is held back until it is checked has to stay short.
  .refine((v) => v.text.length <= 600 || v.voice.startsWith('fast-') || Boolean(v.format));
// Fast voices check the opening words and send audio as it is spoken. A premium
// voice does the same when a format is named, and follows every word. Without
// one, premium and studio voices hold back a whole readback to compare it.
export const fastModel = speechModel;
export const fastSpeechCost = speechCost;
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

@Controller({ version: '1', path: 'runtime' })
export class RuntimeController
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(RuntimeController.name);
  private rest?: () => void;
  constructor(private readonly usage: AppMeter) {}
  onApplicationBootstrap() {
    const key = process.env.OPENAI_API_KEY;
    // Only where people listen. A laptop or a test opens them when it speaks.
    if (key && process.env.NODE_ENV === 'production')
      this.rest = stayReady([readModel, premiumModel], key);
  }
  onModuleDestroy() {
    this.rest?.();
  }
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
    /** The real cost of an answer that is still being sent. */
    later?: (value: T) => Promise<{ cost: number; details: Record<string, number> }>,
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
    const settle = () =>
      this.usage.settleCapability({
        reservationId: hold?.reservationId,
        capability,
        actualCostUsd: actual.cost,
        idempotencyKey: id + ':capture',
        metadata: { ...metadata, units: actual.units, ...actual.details },
      });
    if (later)
      void later(output)
        .then((used) => {
          actual = { units, ...used, cost: Math.min(cost, used.cost) };
          return settle();
        })
        .catch((error) => this.logger.error(`Could not settle ${capability}: ${error instanceof Error ? error.message : 'failed'}`));
    else await settle();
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
    const known = /^premium-(marin|cedar|coral)$/.exec(voice)?.[1];
    if (known && parsed.data.format) {
      const { format } = parsed.data;
      const characters = Array.from(text).length;
      const abort = new AbortController();
      res.once?.('close', () => abort.abort());
      const { audio } = await this.invoke(
        req,
        res,
        'speech',
        premiumModel,
        characters,
        (1000 * premiumCeiling(characters)) / characters,
        () =>
          streamPremium({
            text,
            voice: known,
            format,
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(60_000)]),
          }),
        undefined,
        ({ used }) => used,
      );
      return new StreamableFile(audio, { type: speechTypes[format] });
    }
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
            voice.split('-')[1]!,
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
    const fast = voice.startsWith('fast-') ? voice.slice(5) : '';
    if (knownVoice(fast)) {
      if (!speechReady()) throw new ServiceUnavailableException('Speech unavailable');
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
        async () =>
          new StreamableFile(
            await streamSpeech({
              text,
              voice: fast,
              style,
              format,
              signal: AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
            }),
            { type: speechTypes[format] },
          ),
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
