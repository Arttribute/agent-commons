import {
  BadRequestException,
  CanActivate,
  ConflictException,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Response } from 'express';
import {
  S3Client,
  DeleteObjectCommand,
  GetObjectCommand,
  type GetObjectCommandOutput,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { DeveloperBillingService } from '~/billing/developer-billing.service';
import { AppMeter } from '~/capacity/app-meter.service';
import { DatabaseService } from '~/modules/database';
import { ProjectHomeGuard } from './project-home.guard';
import { StorageTotals, type StorageOwner } from './storage-totals';
import { requireProject, type ProjectRequest } from './runtime.controller';

// Operators can size a deployment without a release. Listing is paged below.
const limit = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};
const limits = {
  objects: limit('PROJECT_STORAGE_MAX_OBJECTS', 5000),
  bytes: limit('PROJECT_STORAGE_MAX_MIB', 4096) * 1024 * 1024,
  objectBytes: 20 * 1024 * 1024,
};
const paidLimits = {
  ...limits,
  objects: limit('PROJECT_STORAGE_PAID_MAX_OBJECTS', 5_000_000),
  bytes: limit('PROJECT_STORAGE_PAID_MAX_MIB', 5 * 1024 * 1024) * 1024 * 1024,
};
const generatedBytes = 200 * 1024 * 1024;
/** A listing this long comes in pages. */
const wholeList = 5_000;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function objectId(id: string) {
  if (!uuid.test(id))
    throw new BadRequestException('Expected a lowercase UUID v4');
  return id;
}
const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
export function storagePrefix(
  req: ProjectRequest,
  action: 'write' | 'read' | 'delete',
) {
  const { workspaceId, filesWorkspaceId, projectId } = requireProject(
    req,
    'storage:' + action,
  );
  return (
    'project-media/v1/' + hash(JSON.stringify([filesWorkspaceId ?? workspaceId, projectId])) + '/'
  );
}
function storageOwner(req: ProjectRequest): StorageOwner {
  const p = req.principal!;
  return {
    projectId: p.projectId!,
    workspaceId: p.filesWorkspaceId ?? p.workspaceId!,
    principalId: p.principalId,
  };
}
// No names, URLs, S3 options or project IDs come from multipart fields. This
// checks container signatures only. Callers remain responsible for content.
export function mediaType(bytes: Buffer) {
  if (
    bytes.length >= 24 &&
    bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    bytes.toString('ascii', 12, 16) === 'IHDR'
  )
    return 'image/png';
  if (bytes.length >= 12 && bytes.subarray(0, 3).toString('hex') === 'ffd8ff')
    return 'image/jpeg';
  if (
    bytes.length >= 16 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  if (
    bytes.length >= 16 &&
    bytes.toString('ascii', 4, 8) === 'ftyp' &&
    /^(isom|iso[2-9]|mp4[12]|avc1|M4V )$/.test(bytes.toString('ascii', 8, 12))
  )
    return 'video/mp4';
  if (
    bytes.length >= 16 &&
    bytes.subarray(0, 4).toString('hex') === '1a45dfa3' &&
    bytes.subarray(0, 128).includes('webm')
  )
    return 'video/webm';
  if (
    bytes.length >= 44 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WAVE'
  )
    return 'audio/wav';
  if (
    bytes.length >= 128 &&
    (bytes.toString('ascii', 0, 3) === 'ID3' ||
      (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2))
  )
    return 'audio/mpeg';
  throw new BadRequestException('Use PNG, JPEG, WebP, MP4, WebM, MP3 or WAV');
}
function absent(error: unknown) {
  return ['NoSuchKey', 'NotFound'].includes(
    (error as { name?: string })?.name || '',
  );
}
function taken(error: unknown) {
  const { name, $metadata } = (error ?? {}) as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return name === 'PreconditionFailed' || $metadata?.httpStatusCode === 412;
}
@Injectable()
class StorageUploadGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<ProjectRequest>();
    storagePrefix(req, 'write');
    objectId(String(req.params.id));
    return true;
  }
}

@Controller({ version: '1', path: 'storage/objects' })
@UseGuards(ProjectHomeGuard)
export class StorageController {
  private readonly s3 = new S3Client({
    region: process.env.AGENT_FILES_S3_REGION || process.env.AWS_REGION,
    maxAttempts: 2,
  });
  private readonly totals: StorageTotals;
  constructor(
    db: DatabaseService,
    @Optional() private readonly developer?: DeveloperBillingService,
    @Optional() private readonly meter?: AppMeter,
  ) {
    this.totals = new StorageTotals(db);
  }
  private bucket() {
    const bucket = process.env.AGENT_FILES_S3_BUCKET;
    if (!bucket)
      throw new ServiceUnavailableException('Private storage unavailable');
    return bucket;
  }
  // The bucket prefix is the inventory. Running totals sit beside it so an
  // upload does not have to list every file.
  private async inventory(prefix: string) {
    const found: { Key?: string; Size?: number; LastModified?: Date }[] = [];
    let token: string | undefined;
    do {
      const page = await this.s3.send(
        new ListObjectsV2Command({
          Bucket: this.bucket(),
          Prefix: prefix,
          MaxKeys: 1000,
          ContinuationToken: token,
        }),
        { abortSignal: AbortSignal.timeout(4000) },
      );
      found.push(...(page.Contents || []));
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
      if (page.IsTruncated && !token)
        throw new ServiceUnavailableException('Check storage quota');
    } while (token && found.length <= wholeList);
    if (token) throw new ServiceUnavailableException('List this project in pages');
    const items = this.items(prefix, found);
    return {
      items,
      bytes: items.reduce((n, item) => n + item.bytes, 0),
      limits,
    };
  }
  private items(
    prefix: string,
    found: { Key?: string; Size?: number; LastModified?: Date }[],
  ) {
    return found.map((entry) => {
      if (
        !entry.Key?.startsWith(prefix) ||
        !uuid.test(entry.Key.slice(prefix.length)) ||
        entry.Size === undefined
      )
        throw new ServiceUnavailableException('Check storage inventory');
      return {
        id: entry.Key.slice(prefix.length),
        bytes: entry.Size,
        modified: entry.LastModified,
      };
    });
  }
  @Get()
  async list(
    @Req() req: ProjectRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('after') after?: string,
  ) {
    const prefix = storagePrefix(req, 'read');
    const owner = storageOwner(req);
    res.setHeader('Cache-Control', 'private, no-store');
    const [totals, most] = await Promise.all([
      this.totals.read(owner),
      this.allowance(owner),
    ]);
    if (!after && (totals?.objects ?? 0) <= wholeList) {
      const all = await this.inventory(prefix);
      if (totals?.bytes !== all.bytes || totals.objects !== all.items.length)
        await this.totals.set(owner, all.bytes, all.items.length);
      return { data: { ...all, limits: most } };
    }
    const page = await this.s3.send(
      new ListObjectsV2Command({
        Bucket: this.bucket(),
        Prefix: prefix,
        MaxKeys: 1000,
        ...(after ? { StartAfter: prefix + objectId(after) } : {}),
      }),
      { abortSignal: AbortSignal.timeout(4000) },
    );
    const items = this.items(prefix, page.Contents || []);
    return {
      data: {
        items,
        bytes: totals?.bytes ?? 0,
        objects: totals?.objects ?? items.length,
        limits: most,
        next: page.IsTruncated ? items.at(-1)?.id : undefined,
      },
    };
  }
  @Post(':id')
  @UseGuards(StorageUploadGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: limits.objectBytes, files: 1, fields: 0, parts: 2 },
    }),
  )
  async put(
    @Req() req: ProjectRequest,
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file?.buffer?.length || file.buffer.length > limits.objectBytes)
      throw new BadRequestException('Check file size');
    return this.keep(req, id, file);
  }
  /** Generated video can be larger than an upload may be. */
  async keep(
    req: ProjectRequest,
    id: string,
    file: { buffer: Buffer; mimetype: string },
  ) {
    const prefix = storagePrefix(req, 'write');
    const owner = storageOwner(req);
    const object = { Bucket: this.bucket(), Key: prefix + objectId(id) };
    if (!file.buffer.length || file.buffer.length > generatedBytes)
      throw new BadRequestException('Check file size');
    const bytes = file.buffer.length,
      mimeType = mediaType(file.buffer),
      sha256 = hash(file.buffer);
    if (mimeType !== file.mimetype)
      throw new BadRequestException('Mismatched media type');
    const most = await this.allowance(owner);
    if (!(await this.totals.read(owner))) {
      const counted = await this.inventory(prefix);
      await this.totals.set(owner, counted.bytes, counted.items.length, true);
    }
    // Claim the space first. Files are then written side by side.
    if (!(await this.totals.claim(owner, bytes, most))) {
      if (await this.same(object, sha256)) return { data: { id, bytes, mimeType, sha256 } };
      throw new ConflictException('Storage limit reached');
    }
    try {
      await this.s3.send(
        new PutObjectCommand({
          ...object,
          IfNoneMatch: '*',
          Body: file.buffer,
          ContentLength: bytes,
          ContentType: mimeType,
          ContentDisposition: 'attachment',
          CacheControl: 'private, no-store',
          Metadata: { sha256 },
          ChecksumSHA256: Buffer.from(sha256, 'hex').toString('base64'),
          ServerSideEncryption: process.env.AGENT_FILES_S3_KMS_KEY_ID
            ? 'aws:kms'
            : 'AES256',
          SSEKMSKeyId: process.env.AGENT_FILES_S3_KMS_KEY_ID,
        }),
        { abortSignal: AbortSignal.timeout(12000 + Math.round(bytes / 2000)) },
      );
    } catch (error) {
      await this.totals.release(owner, bytes);
      if (!taken(error)) throw error;
      // The same file again is a retry. A different one must not replace it.
      if (!(await this.same(object, sha256)))
        throw new ConflictException('Object ID already used');
    }
    return { data: { id, bytes, mimeType, sha256 } };
  }
  private async same(object: { Bucket: string; Key: string }, sha256: string) {
    const head = await this.s3
      .send(new HeadObjectCommand(object), {
        abortSignal: AbortSignal.timeout(3000),
      })
      .catch((error) => {
        if (absent(error)) return null;
        throw error;
      });
    return head?.Metadata?.sha256 === sha256;
  }
  /** An app that pays for its storage is not held to the included allowance. */
  private async allowance(owner: StorageOwner) {
    const paid = await this.developer?.payer(owner.principalId);
    return paid ? paidLimits : limits;
  }
  @Get(':id')
  async download(
    @Req() req: ProjectRequest,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const output = await this.source(req, id);
    await this.meter?.transferred(output.ContentLength ?? 0);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-SHA256', output.Metadata?.sha256 || '');
    return new StreamableFile(output.Body as Readable, {
      type: output.ContentType || 'application/octet-stream',
      length: output.ContentLength,
      disposition: 'attachment; filename="' + id + '"',
    });
  }
  async source(
    req: ProjectRequest,
    id: string,
  ): Promise<
    GetObjectCommandOutput & {
      Body: NonNullable<GetObjectCommandOutput['Body']>;
    }
  > {
    const prefix = storagePrefix(req, 'read');
    const output = await this.s3
      .send(
        new GetObjectCommand({
          Bucket: this.bucket(),
          Key: prefix + objectId(id),
        }),
        { abortSignal: AbortSignal.timeout(60000) },
      )
      .catch((error) => {
        if (absent(error)) throw new NotFoundException();
        throw error;
      });
    if (!output.Body) throw new NotFoundException();
    return { ...output, Body: output.Body };
  }
  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: ProjectRequest, @Param('id') id: string) {
    const prefix = storagePrefix(req, 'delete');
    const object = { Bucket: this.bucket(), Key: prefix + objectId(id) };
    // A plain DeleteObject only creates a delete marker on these versioned
    // buckets. Erase the exact immutable version, even after an ambiguous retry.
    const head = await this.s3
      .send(new HeadObjectCommand(object), {
        abortSignal: AbortSignal.timeout(4000),
      })
      .catch((error) => {
        if (absent(error)) return null;
        throw error;
      });
    if (!head) return;
    if (!head.VersionId || head.VersionId === 'null')
      throw new ServiceUnavailableException('Check bucket versioning');
    await this.s3.send(
      new DeleteObjectCommand({ ...object, VersionId: head.VersionId }),
      { abortSignal: AbortSignal.timeout(5000) },
    );
    await this.totals.release(storageOwner(req), head.ContentLength ?? 0);
  }
}
