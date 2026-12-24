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
  })
  .strict();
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
export class RuntimeController {
  constructor(private readonly usage: UsageService) {}
  // Operator-set tariffs in USD per 1000 input characters (speech) or predicate.
  // Refuse unrated deployments. Keep prices, provider keys and voice grants server-side.
  private async invoke<T>(
    req: ProjectRequest,
    res: Response,
    capability: string,
    model: string,
    units: number,
    price: number,
    call: () => Promise<T>,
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
    try {
      output = await call();
    } catch {
      await this.usage.releaseCapability(hold?.reservationId);
      throw new ServiceUnavailableException('Runtime unavailable');
    }
    await this.usage.settleCapability({
      reservationId: hold?.reservationId,
      capability,
      actualCostUsd: cost,
      idempotencyKey: id + ':capture',
      metadata,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('x-commons-runtime-model', model);
    res.setHeader('x-commons-runtime-units', String(units));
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
    return this.invoke(
      req,
      res,
      'decisions',
      model,
      questions.length,
      Number(process.env.RUNTIME_USD_PER_1K_PREDICATES),
      async () => {
        const r = await fetch('https://api.openai.com/v1/decisions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + key,
          },
          body: JSON.stringify({
            model,
            input,
            questions: questions.map((q) => ({ ...q, type: 'predicate' })),
          }),
          signal: AbortSignal.timeout(3500),
        });
        if (!r.ok) throw new Error();
        return {
          data: {
            model,
            probabilities: probabilities(
              await r.json(),
              questions.map((q) => q.name),
            ),
          },
        };
      },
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
      Number(process.env.RUNTIME_USD_PER_1K_SPEECH_CHARS),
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
