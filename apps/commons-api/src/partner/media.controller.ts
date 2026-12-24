import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  HttpCode,
  NotFoundException,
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
import { UsageService } from '~/modules/usage';
import { BytePlusMediaProvider } from '~/media/providers/byteplus-media.provider';
import { getMediaModel, estimateMediaCost } from '~/media/media-model.registry';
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
  'seedream-flash': 'dola-seedream-5-0-flash-260915',
  'seedream-5.5': 'dola-seedream-5-5-261028',
  'seedance-flash': 'dreamina-seedance-2-5-flash-261115',
  'seedance-fast': 'dreamina-seedance-2-0-fast-260128',
};
const request = z
  .object({
    id: uuid,
    input: uuid.optional(),
    prompt: z.string().trim().min(1).max(900),
    model: z.enum([
      'seedream-flash',
      'seedream-5.5',
      'seedance-flash',
      'seedance-fast',
    ]),
    maxCostUsd: z.number().positive().max(1),
  })
  .strict()
  .refine(
    (v) =>
      v.id !== v.input &&
      (v.input !== undefined || v.model.startsWith('seedream-')),
  );
export function mediaPlan(body: unknown) {
  const parsed = request.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      'Supply a new job UUID, model, prompt and USD limit. Video needs a private source UUID.',
    );
  const job = parsed.data,
    model = getMediaModel('byteplus', models[job.model]);
  if (!model) throw new ServiceUnavailableException('Model unavailable');
  const video = model.kind === 'video';
  const settings = video
    ? {
        durationSeconds: 4,
        generateAudio: false,
        resolution: '480p',
        referenceMode: 'auto',
        aspectRatio: '16:9',
      }
    : { imageSize: '1K', background: 'opaque', aspectRatio: '1:1' };
  const references = job.input ? ['image'] : [];
  const estimate = estimateMediaCost(model, job.prompt, settings, references);
  // Allow for video frame rounding and the provider's size-based image tiers.
  const ceiling = video
    ? Math.ceil(estimate * 115) / 100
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
    model,
    settings,
    ceiling,
    capability: video ? 'video_generation' : 'image_generation',
  };
}
type JobState = {
  id: string;
  status: 'working' | 'ready' | 'failed';
  outputId: string;
  model: string;
  estimatedCostUsd: number;
  actualCostUsd?: number;
  sha256?: string;
  bytes?: number;
  mimeType?: string;
};
type Claim = { state: JobState; fingerprint: string; started: number };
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
  constructor(
    db: DatabaseService,
    private readonly usage: UsageService,
  ) {
    this.files = new StorageController(db);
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
    return { data: claim.state };
  }
  @Post()
  @HttpCode(202)
  @Header('Cache-Control', 'private, no-store')
  async start(@Req() req: ProjectRequest, @Body() body: unknown) {
    const p = requireProject(req, 'runtime:media');
    storagePrefix(req, 'write');
    const plan = mediaPlan(body),
      { job, model, ceiling, capability } = plan;
    const key = receipts(req, job.id);
    if (!this.provider.isConfigured())
      throw new ServiceUnavailableException('Provider unavailable');
    const state: JobState = {
      id: job.id,
      status: 'working',
      outputId: job.id,
      model: model.modelId,
      estimatedCostUsd: ceiling,
    };
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(job))
      .digest('hex');
    try {
      await this.write(key, { state, fingerprint, started: Date.now() });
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
      const buffer = job.input
        ? await this.reference(req, job.input)
        : undefined;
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
        buffer,
        hold?.reservationId,
      ).catch(() => console.error('Media receipt unavailable', job.id));
      return { data: state };
    } catch (e) {
      await this.write(key + '.done', { ...state, status: 'failed' });
      throw e;
    }
  }
  private async reference(req: ProjectRequest, id: string) {
    const ref = await this.files.source(req, id);
    if (
      !ref.ContentLength ||
      ref.ContentLength > 4 * 1024 * 1024 ||
      !ref.ContentType?.startsWith('image/')
    ) {
      (ref.Body as { destroy?: () => void }).destroy?.();
      throw new BadRequestException('Use a private image up to 4 MiB');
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
    buffer: Buffer | undefined,
    reservationId?: string | null,
  ) {
    const { job, model, settings, ceiling, capability } = plan;
    let result: JobState = { ...state, status: 'failed' };
    let captured = false;
    try {
      const output = await this.provider.generate({
        model,
        prompt: job.prompt,
        settings,
        operation: buffer ? 'transform' : 'generate',
        inputs:
          buffer && job.input
            ? [
                {
                  itemId: job.input,
                  name: 'reference',
                  kind: 'image',
                  mimeType: mediaType(buffer),
                  buffer,
                },
              ]
            : [],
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
          ...(model.kind === 'video' ? { durationMs: 4000 } : {}),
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
  }
}
