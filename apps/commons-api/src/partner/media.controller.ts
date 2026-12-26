import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Optional,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { DatabaseService } from '~/modules/database';
import { DeveloperBillingService } from '~/billing/developer-billing.service';
import { UsageService } from '~/modules/usage';
import { BytePlusMediaProvider } from '~/media/providers/byteplus-media.provider';
import { OpenAIMediaProvider } from '~/media/providers/openai-media.provider';
import { getMediaModel, estimateMediaCost } from '~/media/media-model.registry';
import type { MediaProviderAdapter } from '~/media/media.types';
import { requireProject, type ProjectRequest } from './runtime.controller';
import {
  StorageController,
  storagePrefix,
  mediaType,
} from './storage.controller';

const uuid = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
const models = {
  'seedream-flash': ['byteplus', 'dola-seedream-5-0-flash-260915'],
  'seedream-5.5': ['byteplus', 'dola-seedream-5-5-261028'],
  'gpt-image-flare': ['openai', 'gpt-image-2.6-flare'],
  'gpt-image-sunburst': ['openai', 'gpt-image-2.6-sunburst'],
  'seedance-flash': ['byteplus', 'dreamina-seedance-2-5-flash-261115'],
  'seedance-fast': ['byteplus', 'dreamina-seedance-2-0-fast-260128'],
} as const;
const settingsShape = z
  .object({
    aspectRatio: z
      .enum(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'])
      .optional(),
    // Stills
    size: z.enum(['1K', '2K']).optional(),
    quality: z.enum(['low', 'medium', 'high']).optional(),
    background: z.enum(['opaque', 'transparent']).optional(),
    // Clips
    seconds: z.number().int().min(4).max(12).optional(),
    resolution: z.enum(['480p', '720p']).optional(),
    audio: z.boolean().optional(),
    frames: z.enum(['first', 'first_last', 'reference']).optional(),
  })
  .strict();
const request = z
  .object({
    id: uuid,
    /** One private image. Same as a single entry in inputs. */
    input: uuid.optional(),
    /** Private images in the order the prompt refers to them. */
    inputs: z.array(uuid).min(1).max(8).optional(),
    /** Transparent pixels mark the area to repaint in the first input. */
    mask: uuid.optional(),
    prompt: z.string().trim().min(1).max(6000),
    model: z.enum(Object.keys(models) as [keyof typeof models]),
    settings: settingsShape.optional(),
    maxCostUsd: z.number().positive().max(5),
  })
  .strict()
  .refine((v) => {
    const video = v.model.startsWith('seedance-');
    const ids = v.inputs ?? (v.input ? [v.input] : []);
    const s = v.settings ?? {};
    return (
      !(v.input && v.inputs) &&
      new Set([v.id, ...ids]).size === ids.length + 1 &&
      (!v.mask ||
        (v.model.startsWith('gpt-image-') &&
          ids.length > 0 &&
          !ids.includes(v.mask) &&
          v.mask !== v.id)) &&
      (video
        ? ids.length > 0 && !s.size && !s.quality && !s.background
        : !s.seconds && !s.resolution && s.audio === undefined && !s.frames) &&
      (s.frames !== 'first_last' || ids.length === 2) &&
      (s.frames !== 'first' || ids.length === 1)
    );
  });
// The OpenAI image endpoint has three canvas shapes. Use the closest one.
const openaiRatio = {
  '1:1': '1:1',
  '16:9': '3:2',
  '4:3': '3:2',
  '3:2': '3:2',
  '9:16': '2:3',
  '3:4': '2:3',
  '2:3': '2:3',
} as const;
export function mediaPlan(body: unknown) {
  const parsed = request.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      'Supply a new job UUID, model, prompt and USD limit. Video needs a private source UUID.',
    );
  const { settings: chosen = {}, ...job } = parsed.data;
  const [provider, modelId] = models[job.model];
  const model = getMediaModel(provider, modelId);
  if (!model) throw new ServiceUnavailableException('Model unavailable');
  const inputs = job.inputs ?? (job.input ? [job.input] : []);
  const video = model.kind === 'video';
  const settings: Record<string, unknown> = video
    ? {
        durationSeconds: chosen.seconds ?? 4,
        generateAudio: chosen.audio ?? false,
        resolution: chosen.resolution ?? '480p',
        referenceMode:
          chosen.frames === 'first_last'
            ? 'first_last'
            : chosen.frames === 'reference' || inputs.length > 1
              ? 'reference'
              : 'auto',
        aspectRatio: chosen.aspectRatio ?? '16:9',
      }
    : provider === 'openai'
      ? {
          quality: chosen.quality ?? 'medium',
          background: chosen.background ?? 'opaque',
          aspectRatio: openaiRatio[chosen.aspectRatio ?? '1:1'],
        }
      : {
          imageSize: chosen.size ?? '1K',
          background: chosen.background ?? 'opaque',
          aspectRatio: chosen.aspectRatio ?? '1:1',
        };
  const references = inputs.map(() => 'image');
  const estimate = estimateMediaCost(model, job.prompt, settings, references);
  // Allow for video frame rounding, reference tokens and the provider's
  // size-based image tiers.
  const ceiling = video
    ? Math.ceil(estimate * 115) / 100
    : provider === 'openai'
      ? Math.ceil((estimate * 1.5 + references.length * 0.03) * 100) / 100
      : Math.max(
          estimate,
          estimateMediaCost(
            model,
            job.prompt,
            { ...settings, imageSize: '4K' },
            references,
          ),
        );
  if (!Number.isFinite(ceiling) || ceiling <= 0 || ceiling > job.maxCostUsd)
    throw new BadRequestException(
      'Model rate exceeds budget or is unavailable',
    );
  return {
    job,
    inputs,
    model,
    settings,
    ceiling,
    capability: video ? 'video_generation' : 'image_generation',
  };
}
// Receipts written before settings and multiple references existed hashed the
// parsed job alone. Keep that shape so an interrupted request still matches.
function fingerprinted(body: unknown, job: object) {
  const settings = (body as { settings?: unknown }).settings;
  return settings === undefined ? job : { ...job, settings };
}
/**
 * How far a job is. Providers do not report this, so it comes from how long
 * the same kind of job usually takes, and never claims to be finished.
 */
export type JobProgress = {
  fraction: number;
  estimated: true;
  startedAt: string;
  expectedMs: number;
};
export function jobProgress(
  started: number,
  expectedMs: number,
  now = Date.now(),
): JobProgress {
  const t = Math.max(0, now - started) / expectedMs;
  // Steady up to the usual time, then slower and slower.
  const fraction = t < 1 ? 0.85 * t : 0.85 + 0.13 * (1 - Math.exp(1 - t));
  return {
    fraction: Math.round(fraction * 1000) / 1000,
    estimated: true,
    startedAt: new Date(started).toISOString(),
    expectedMs,
  };
}
/** Remembers recent jobs, so the estimate follows the provider's real speed. */
export class UsualTimes {
  private readonly seen = new Map<string, number[]>();
  add(kind: string, ms: number) {
    const list = [...(this.seen.get(kind) ?? []), ms].slice(-15);
    this.seen.set(kind, list);
  }
  of(kind: string, fallback: number) {
    const list = [...(this.seen.get(kind) ?? [])].sort((a, b) => a - b);
    return list.length < 3 ? fallback : list[Math.floor(list.length / 2)];
  }
}
/** A first guess, before this server has finished a few of its own. */
export function firstGuess(plan: {
  model: { kind: string; provider: string; modelId: string };
  inputs: string[];
  settings: Record<string, unknown>;
}) {
  const { model, settings, inputs } = plan;
  if (model.kind === 'video')
    return 45_000 + Number(settings.durationSeconds ?? 4) * 6_000;
  if (model.provider === 'openai')
    return settings.quality === 'high' ? 60_000 : 30_000;
  return (
    (/flash/.test(model.modelId) ? 9_000 : 18_000) *
      (settings.imageSize === '2K' ? 1.5 : 1) +
    Math.min(3, inputs.length) * 2_000
  );
}
type JobState = {
  id: string;
  status: 'working' | 'ready' | 'failed';
  progress?: JobProgress;
  outputId: string;
  model: string;
  estimatedCostUsd: number;
  actualCostUsd?: number;
  sha256?: string;
  bytes?: number;
  mimeType?: string;
};
const maxReferenceBytes = 12 * 1024 * 1024;
type Claim = {
  state: JobState;
  fingerprint: string;
  started: number;
  /** Missing on jobs from before progress was reported. */
  expectedMs?: number;
};
function receipts(req: ProjectRequest, id: string) {
  requireProject(req, 'runtime:media');
  if (!uuid.safeParse(id).success)
    throw new BadRequestException('Invalid media ID');
  const prefix = storagePrefix(req, 'read').replace(
    'project-media/',
    'project-jobs/',
  );
  return prefix + id;
}

// Keep prompts and references out of durable job metadata. Two immutable,
// private receipts coordinate retries across API replicas. After worker
// interruption status expires to failed. Never resubmit a paid provider task.
@Controller({ version: '1', path: 'runtime/media' })
export class PartnerMediaController {
  private readonly s3 = new S3Client({
    region: process.env.AGENT_FILES_S3_REGION || process.env.AWS_REGION,
    maxAttempts: 2,
  });
  private readonly files: StorageController;
  private readonly provider = new BytePlusMediaProvider();
  private readonly openai = new OpenAIMediaProvider();
  private readonly times = new UsualTimes();
  constructor(
    db: DatabaseService,
    private readonly usage: UsageService,
    @Optional() developer?: DeveloperBillingService,
  ) {
    this.files = new StorageController(db, developer);
  }
  private bucket() {
    const bucket = process.env.AGENT_FILES_S3_BUCKET;
    if (!bucket)
      throw new ServiceUnavailableException('Private storage unavailable');
    return bucket;
  }
  private async write(key: string, value: Claim | JobState) {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket(),
        Key: key,
        Body: JSON.stringify(value),
        ContentType: 'application/json',
        CacheControl: 'private,no-store',
        IfNoneMatch: '*',
        ServerSideEncryption: process.env.AGENT_FILES_S3_KMS_KEY_ID
          ? 'aws:kms'
          : 'AES256',
        SSEKMSKeyId: process.env.AGENT_FILES_S3_KMS_KEY_ID,
      }),
      { abortSignal: AbortSignal.timeout(5000) },
    );
  }
  private async read<T>(key: string): Promise<T | undefined> {
    try {
      const item = await this.s3.send(
        new GetObjectCommand({ Bucket: this.bucket(), Key: key }),
        { abortSignal: AbortSignal.timeout(4000) },
      );
      if (item.Body) return JSON.parse(await item.Body.transformToString());
    } catch (e) {
      if ((e as Error).name === 'NoSuchKey') return;
    }
    throw new ServiceUnavailableException('Cannot check media job');
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async status(@Req() req: ProjectRequest, @Param('id') id: string) {
    const key = receipts(req, id);
    const done = await this.read<JobState>(key + '.done');
    if (done) return { data: done };
    const claim = await this.read<Claim>(key);
    if (!claim) throw new NotFoundException();
    if (Date.now() - claim.started > 30 * 60000) claim.state.status = 'failed';
    return {
      data:
        claim.state.status === 'working' && claim.expectedMs
          ? {
              ...claim.state,
              progress: jobProgress(claim.started, claim.expectedMs),
            }
          : claim.state,
    };
  }
  @Post()
  @HttpCode(202)
  @Header('Cache-Control', 'private, no-store')
  async start(@Req() req: ProjectRequest, @Body() body: unknown) {
    const p = requireProject(req, 'runtime:media');
    storagePrefix(req, 'write');
    const plan = mediaPlan(body),
      { job, inputs, model, ceiling, capability } = plan;
    const key = receipts(req, job.id);
    const ready =
      model.provider === 'openai'
        ? Boolean(process.env.OPENAI_API_KEY)
        : this.provider.isConfigured();
    if (!ready) throw new ServiceUnavailableException('Provider unavailable');
    const state: JobState = {
      id: job.id,
      status: 'working',
      outputId: job.id,
      model: model.modelId,
      estimatedCostUsd: ceiling,
    };
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(fingerprinted(body, job)))
      .digest('hex');
    const started = Date.now(),
      kind = [
        model.modelId,
        plan.settings.durationSeconds,
        plan.settings.resolution ?? plan.settings.imageSize,
        inputs.length > 0,
      ].join(':'),
      expectedMs = this.times.of(kind, firstGuess(plan));
    try {
      await this.write(key, { state, fingerprint, started, expectedMs });
    } catch (e) {
      if ((e as Error).name !== 'PreconditionFailed')
        throw new ServiceUnavailableException(
          'Check media status before retrying',
        );
      const prior = await this.read<Claim>(key);
      if (prior?.fingerprint !== fingerprint)
        throw new ConflictException('Job ID already used');
      return this.status(req, job.id);
    }
    try {
      const buffers = await Promise.all(
        inputs.map((id) => this.reference(req, id)),
      );
      const mask = job.mask ? await this.reference(req, job.mask) : undefined;
      const metadata = {
        projectId: p.projectId,
        model: model.modelId,
        units: 1,
      };
      const idempotencyKey = 'create:' + key;
      const hold = await this.usage.authorizeCapability({
        principalId: p.principalId,
        capability,
        estimatedCostUsd: ceiling,
        idempotencyKey,
        metadata,
      });
      const principal = { principal: p } as ProjectRequest;
      void this.finish(
        principal,
        plan,
        key,
        state,
        buffers,
        mask,
        hold?.reservationId,
      )
        .then((ready) => ready && this.times.add(kind, Date.now() - started))
        .catch(() => console.error('Media receipt unavailable', job.id));
      return {
        data: { ...state, progress: jobProgress(started, expectedMs) },
      };
    } catch (e) {
      await this.write(key + '.done', { ...state, status: 'failed' });
      throw e;
    }
  }
  private async reference(req: ProjectRequest, id: string) {
    const ref = await this.files.source(req, id);
    if (
      !ref.ContentLength ||
      ref.ContentLength > maxReferenceBytes ||
      !ref.ContentType?.startsWith('image/')
    ) {
      (ref.Body as { destroy?: () => void }).destroy?.();
      throw new BadRequestException('Use a private image up to 12 MiB');
    }
    const buffer = Buffer.from(await ref.Body.transformToByteArray());
    if (
      mediaType(buffer) !== ref.ContentType ||
      createHash('sha256').update(buffer).digest('hex') !== ref.Metadata?.sha256
    )
      throw new BadRequestException('Check reference');
    return buffer;
  }
  private async finish(
    req: ProjectRequest,
    plan: ReturnType<typeof mediaPlan>,
    key: string,
    state: JobState,
    buffers: Buffer[],
    mask: Buffer | undefined,
    reservationId?: string | null,
  ) {
    const { job, inputs, model, settings, ceiling, capability } = plan;
    let result: JobState = { ...state, status: 'failed' };
    let captured = false;
    try {
      const provider: Pick<MediaProviderAdapter, 'generate'> =
        model.provider === 'openai' ? this.openai : this.provider;
      const output = await provider.generate({
        model,
        prompt: job.prompt,
        settings,
        operation: buffers.length ? 'transform' : 'generate',
        ...(mask ? { mask } : {}),
        inputs: buffers.map((buffer, i) => ({
          itemId: inputs[i],
          name: 'reference-' + (i + 1),
          kind: 'image',
          mimeType: mediaType(buffer),
          buffer,
        })),
      });
      const cost = output.billing?.actualCostUsd;
      if (
        !cost ||
        !Number.isFinite(cost) ||
        cost < 0 ||
        cost > ceiling ||
        mediaType(output.buffer) !== output.mimeType ||
        !output.mimeType.startsWith(model.kind + '/')
      )
        throw Error('Unexpected provider result');
      const { data: item } = await this.files.put(req, job.id, {
        buffer: output.buffer,
        mimetype: output.mimeType,
      } as Express.Multer.File);
      await this.usage.settleCapability({
        reservationId,
        capability,
        actualCostUsd: cost,
        idempotencyKey: 'create:' + key + ':capture',
        metadata: {
          model: model.modelId,
          projectId: req.principal!.projectId,
          units: 1,
          ...(model.kind === 'video'
            ? { durationMs: Number(settings.durationSeconds) * 1000 }
            : {}),
        },
      });
      captured = true;
      result = { ...state, ...item, status: 'ready', actualCostUsd: cost };
    } catch {
      if (!captured)
        await this.usage
          .releaseCapability(reservationId)
          .catch(() => console.error('Media hold needs review', job.id));
    }
    await this.write(key + '.done', result);
    return result.status === 'ready';
  }
}
