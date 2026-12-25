import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { safeFetch } from '~/utils/safe-fetch';
import { modelArkApiKey, modelArkBaseUrl } from '~/utils/modelark';
import {
  actualMediaCostFromUsage,
  estimateMediaCost,
  mediaUnitPrice,
  seedreamImagePrice,
  SEEDREAM_55_MODEL_ID,
} from '../media-model.registry';
import type {
  MediaGenerateRequest,
  MediaInputAsset,
  MediaProviderAdapter,
  MediaProviderOutput,
} from '../media.types';
import { seedanceReferenceRoles, seedanceVideoParameters } from '../seedance';

const VIDEO_TASKS_PATH = '/contents/generations/tasks';

type BytePlusAsset = Omit<MediaInputAsset, 'buffer'> & { buffer?: Buffer };
type BytePlusRequest = Omit<MediaGenerateRequest, 'inputs'> & {
  inputs: BytePlusAsset[];
};

@Injectable()
export class BytePlusMediaProvider implements MediaProviderAdapter {
  readonly id = 'byteplus';

  supports(modelId: string) {
    return /seedream|seedance/i.test(modelId);
  }

  isConfigured() {
    return Boolean(modelArkApiKey());
  }

  async generate(input: BytePlusRequest): Promise<MediaProviderOutput> {
    return input.model.kind === 'image' ? this.image(input) : this.video(input);
  }

  private async image(input: BytePlusRequest): Promise<MediaProviderOutput> {
    const modelId = input.model.modelId;
    const seedream55 = modelId === SEEDREAM_55_MODEL_ID;
    const requestedFormat =
      seedream55 || modelId.includes('5-0') ? 'png' : undefined;
    const background = input.settings.background ??
      input.model.settings.find((field) => field.key === 'background')?.default;
    const resolution = String(
      input.settings.imageSize ??
        input.model.settings.find((field) => field.key === 'imageSize')
          ?.default ??
        '2K',
    );
    const isUhd = seedream55 && resolution === '4K';
    const aspectRatio = input.settings.aspectRatio;
    const prompt =
      aspectRatio && aspectRatio !== 'auto' && !isUhd
        ? `${input.prompt}\nUse a ${String(aspectRatio)} aspect ratio.`
        : input.prompt;
    // Several references or a 2K canvas can take longer than a status poll.
    const payload = await this.request('/images/generations', {
      method: 'POST',
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: modelId,
        prompt,
        ...(input.inputs.length ? { image: input.inputs.map(dataUrl) } : {}),
        size: isUhd ? '3840x2160' : resolution,
        ...(requestedFormat ? { output_format: requestedFormat } : {}),
        ...(background ? { background } : {}),
        response_format: 'b64_json',
        watermark: false,
      }),
    });
    const image = payload?.data?.[0];
    const encoded = image?.b64_json;
    if (!encoded)
      throw new BadGatewayException('ModelArk returned no generated image.');
    const outputFormat =
      image.output_format === 'png' || image.output_format === 'jpeg'
        ? image.output_format
        : (requestedFormat ?? 'jpeg');
    const mimeType = outputFormat === 'png' ? 'image/png' : 'image/jpeg';
    const size = typeof image.size === 'string' ? image.size : undefined;
    const price = seedreamImagePrice(
      input.model,
      input.settings,
      input.inputs.length,
      size,
    );
    const providerUsage = {
      ...safeUsage(payload.usage),
      generatedImages: 1,
      inputImages: input.inputs.length,
      outputSize: size,
      inputCostUsd: price.inputUsd,
    };
    return {
      buffer: Buffer.from(encoded, 'base64'),
      mimeType,
      extension: mimeType === 'image/png' ? 'png' : 'jpg',
      providerOperationId: payload.id ?? payload.created?.toString(),
      metadata: {
        requestId: payload.id,
        usage: providerUsage,
        size,
        background: image.background,
      },
      billing: {
        actualCostUsd: price.totalUsd,
        quantity: 1,
        unit: 'image',
        unitPriceUsd: price.outputUsd,
        source: price.usesSize ? 'provider_usage' : 'catalog',
        providerUsage,
      },
    };
  }

  private async video(input: BytePlusRequest): Promise<MediaProviderOutput> {
    const inputKinds = input.inputs.map((asset) => asset.kind);
    const roles = seedanceReferenceRoles(
      input.model,
      input.settings,
      inputKinds,
    );
    const created = await this.request(VIDEO_TASKS_PATH, {
      method: 'POST',
      body: JSON.stringify({
        model: input.model.modelId,
        ...seedanceVideoParameters(input.model, input.settings, roles),
        content: [
          { type: 'text', text: input.prompt },
          ...input.inputs.map((asset, index) => {
            const type = `${asset.kind}_url`;
            return {
              type,
              [type]: { url: dataUrl(asset) },
              role: roles[index],
            };
          }),
        ],
      }),
    });
    const taskId = String(created?.id ?? created?.task_id ?? '');
    if (!taskId)
      throw new BadGatewayException('ModelArk returned no task identifier.');
    await input.onProgress?.(8, taskId);
    let result: any;
    for (let poll = 0; poll < 240; poll += 1) {
      if (poll) await delay(5_000);
      result = await this.request(
        `${VIDEO_TASKS_PATH}/${encodeURIComponent(taskId)}`,
      );
      const status = String(result?.status ?? '').toLowerCase();
      if (status === 'succeeded') break;
      if (['failed', 'cancelled', 'expired'].includes(status)) {
        throw new BadGatewayException(
          result.error?.message || `Seedance generation ${status}.`,
        );
      }
      await input.onProgress?.(Math.min(92, 10 + poll * 2), taskId);
    }
    if (String(result?.status).toLowerCase() !== 'succeeded')
      throw new BadGatewayException('Seedance generation timed out.');
    const url =
      result.content?.video_url ??
      result.content?.[0]?.video_url ??
      result.video_url;
    if (typeof url !== 'string' || !url)
      throw new BadGatewayException('ModelArk returned no generated video.');
    const tokens = Number(result.usage?.completion_tokens);
    const completionTokens =
      Number.isSafeInteger(tokens) && tokens > 0 ? tokens : 0;
    if (!completionTokens && inputKinds.includes('video')) {
      // The authorization includes the maximum reference duration. Capture
      // only reported usage for these jobs.
      throw new BadGatewayException(
        'ModelArk returned no usage for this video reference job.',
      );
    }
    const unitPriceUsd = mediaUnitPrice(
      input.model,
      input.settings,
      inputKinds,
    );
    const estimated = estimateMediaCost(
      input.model,
      input.prompt,
      input.settings,
      inputKinds,
    );
    const fps = result.framespersecond ?? result.fps;
    const providerUsage = {
      completionTokens,
      unitPriceUsd,
      totalTokens: result.usage?.total_tokens,
      durationSeconds: result.duration,
      resolution: result.resolution,
      fps,
    };
    const actualCostUsd = actualMediaCostFromUsage(
      input.model,
      providerUsage,
      estimated,
    );
    await input.onProgress?.(95, taskId);
    const downloaded = await downloadProviderOutput(url, 500 * 1024 * 1024);
    return {
      buffer: downloaded.buffer,
      mimeType: 'video/mp4',
      extension: 'mp4',
      providerOperationId: taskId,
      metadata: {
        taskId,
        usage: providerUsage,
        durationSeconds: result.duration,
        resolution: result.resolution,
        ratio: result.ratio,
        fps,
        audio: result.generate_audio ?? result.audio,
      },
      billing: {
        actualCostUsd,
        quantity: completionTokens,
        unit: 'video_token',
        unitPriceUsd: unitPriceUsd / 1_000_000,
        source: completionTokens > 0 ? 'provider_usage' : 'catalog',
        providerUsage,
      },
    };
  }

  private async request(path: string, init: RequestInit = {}) {
    const baseUrl = modelArkBaseUrl();
    const key = modelArkApiKey();
    if (!key)
      throw new ServiceUnavailableException(
        'BytePlus ModelArk media generation is not configured on this environment.',
      );
    const response = await safeFetch(`${baseUrl}${path}`, {
      signal: AbortSignal.timeout(30_000),
      ...init,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
    });
    const payload = (await response.json().catch(() => null)) as any;
    if (!response.ok)
      throw new BadGatewayException(
        payload?.error?.message ||
          payload?.message ||
          `ModelArk API returned ${response.status}.`,
      );
    return payload;
  }
}

function dataUrl(asset: BytePlusAsset) {
  if (asset.url) return asset.url;
  if (!asset.buffer)
    throw new BadRequestException(
      `${asset.name} is missing a provider-readable reference.`,
    );
  if (asset.buffer.byteLength > 50 * 1024 * 1024)
    throw new BadRequestException(
      `${asset.name} is too large for an inline provider reference.`,
    );
  return `data:${asset.mimeType};base64,${asset.buffer.toString('base64')}`;
}

function safeUsage(value: unknown) {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

async function downloadProviderOutput(url: string, maxBytes: number) {
  const response = await safeFetch(url, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok)
    throw new BadGatewayException(
      `Could not download provider output (${response.status}).`,
    );
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > maxBytes)
    throw new BadRequestException(
      'Provider output exceeds the supported size.',
    );
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > maxBytes)
    throw new BadRequestException(
      'Provider output exceeds the supported size.',
    );
  return { buffer };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
