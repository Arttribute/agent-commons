import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  MediaGenerateRequest,
  MediaProviderAdapter,
  MediaProviderOutput,
} from '../media.types';

@Injectable()
export class GoogleMediaProvider implements MediaProviderAdapter {
  readonly id = 'google';

  supports(modelId: string) {
    return /^(gemini-|lyria-)/.test(modelId);
  }

  async generate(input: MediaGenerateRequest): Promise<MediaProviderOutput> {
    const client = this.client();
    if (input.model.kind === 'video') return this.video(client, input);
    if (input.model.kind === 'image') return this.image(client, input);
    if (input.model.kind === 'audio') return this.speech(client, input);
    if (input.model.kind === 'music') return this.music(client, input);
    throw new BadRequestException(`Unsupported media kind ${input.model.kind}`);
  }

  private client() {
    const apiKey = process.env.GOOGLE_API_KEY ?? process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Google media generation is not configured on this environment.',
      );
    }
    return new GoogleGenAI({ apiKey });
  }

  private async image(client: GoogleGenAI, request: MediaGenerateRequest) {
    const input: any[] = [{ type: 'text', text: request.prompt }];
    for (const asset of request.inputs) {
      if (!asset.mimeType.startsWith('image/')) {
        throw new BadRequestException('Nano Banana inputs must be images.');
      }
      input.push({
        type: 'image',
        mime_type: asset.mimeType,
        data: asset.buffer.toString('base64'),
      });
    }
    const interaction: any = await (client.interactions as any).create({
      model: request.model.modelId,
      input,
      response_format: {
        type: 'image',
        mime_type: 'image/png',
        aspect_ratio: String(request.settings.aspectRatio ?? '1:1'),
        ...(request.model.modelId !== 'gemini-3.1-flash-lite-image'
          ? { image_size: String(request.settings.imageSize ?? '1K') }
          : {}),
      },
    });
    const output = interaction.output_image;
    if (!output?.data) throw new BadGatewayException('Google returned no image.');
    return {
      buffer: Buffer.from(output.data, 'base64'),
      mimeType: output.mime_type ?? 'image/png',
      extension: output.mime_type === 'image/jpeg' ? 'jpg' : 'png',
      providerOperationId: interaction.id,
      metadata: { interactionId: interaction.id, synthId: true },
    } satisfies MediaProviderOutput;
  }

  private async speech(client: GoogleGenAI, request: MediaGenerateRequest) {
    const voice = String(request.settings.voice ?? 'Kore');
    const style = String(request.settings.style ?? '').trim();
    const wav = request.settings.format === 'wav';
    const interaction: any = await (client.interactions as any).create({
      model: request.model.modelId,
      input: [{
        type: 'user_input',
        content: [{
          type: 'text',
          text: request.prompt,
          ...(style ? { annotations: [{ type: 'speech_metadata', style }] } : {}),
        }],
      }],
      response_format: { type: 'audio', mime_type: wav ? 'audio/wav' : 'audio/mp3' },
      generation_config: { speech_config: [{ voice }] },
    });
    const output = interaction.output_audio;
    if (!output?.data) throw new BadGatewayException('Google returned no speech audio.');
    return {
      buffer: Buffer.from(output.data, 'base64'),
      mimeType: wav ? 'audio/wav' : 'audio/mpeg',
      extension: wav ? 'wav' : 'mp3',
      providerOperationId: interaction.id,
      metadata: { interactionId: interaction.id, voice, synthId: true },
    } satisfies MediaProviderOutput;
  }

  private async music(client: GoogleGenAI, request: MediaGenerateRequest) {
    const input: any[] = [{ type: 'text', text: request.prompt }];
    const image = request.inputs[0];
    if (image) {
      if (!image.mimeType.startsWith('image/')) {
        throw new BadRequestException('Lyria reference input must be an image.');
      }
      input.push({
        type: 'image',
        mime_type: image.mimeType,
        data: image.buffer.toString('base64'),
      });
    }
    const interaction: any = await (client.interactions as any).create({
      model: request.model.modelId,
      input,
      response_format: { type: 'audio' },
    });
    const output = interaction.output_audio;
    if (!output?.data) throw new BadGatewayException('Google returned no music audio.');
    return {
      buffer: Buffer.from(output.data, 'base64'),
      mimeType: output.mime_type ?? 'audio/mpeg',
      extension: 'mp3',
      providerOperationId: interaction.id,
      metadata: { interactionId: interaction.id, lyrics: interaction.output_text },
    } satisfies MediaProviderOutput;
  }

  /** One picture is the first frame, and a second one is the last. */
  private async video(client: GoogleGenAI, request: MediaGenerateRequest) {
    if (request.inputs.some((input) => !input.mimeType.startsWith('image/')))
      throw new BadRequestException('Video references must be images.');
    await request.onProgress?.(10);
    const interaction: any = await (client.interactions as any).create({
      model: request.model.modelId,
      input: [
        ...request.inputs.map((image) => ({ type: 'image', mime_type: image.mimeType, data: image.buffer.toString('base64') })),
        { type: 'text', text: request.prompt },
      ],
      response_format: {
        type: 'video',
        aspect_ratio: String(request.settings.aspectRatio ?? '16:9'),
        resolution: String(request.settings.resolution ?? '720p'),
        duration: `${Number(request.settings.durationSeconds ?? 8)}s`,
        delivery: 'uri',
      },
      ...(request.inputs.length ? { generation_config: { video_config: { task: 'image_to_video' } } } : {}),
    });
    await request.onProgress?.(85, interaction.id);
    const output = interaction.output_video;
    if (!output?.uri && !output?.data) {
      const words = typeof interaction.output_text === 'string' ? `: ${interaction.output_text.slice(0, 300)}` : '.';
      throw new BadGatewayException(`Google returned no video (${interaction.status ?? 'unknown'})${words}`);
    }
    return {
      buffer: output.data ? Buffer.from(output.data, 'base64') : await this.download(client, output.uri),
      mimeType: 'video/mp4',
      extension: 'mp4',
      providerOperationId: interaction.id,
      metadata: { interactionId: interaction.id, nativeAudio: true, synthId: true },
    } satisfies MediaProviderOutput;
  }

  private async download(client: GoogleGenAI, uri: string) {
    const name = /files\/[\w-]+/.exec(uri)?.[0];
    if (!name) throw new BadGatewayException('Google returned a video without a file.');
    for (let polls = 0; ; polls += 1) {
      const file: any = await client.files.get({ name });
      if (file.state === 'ACTIVE') break;
      if (file.state === 'FAILED' || polls > 120) throw new BadGatewayException('Google could not prepare the video.');
      await delay(3_000);
    }
    const directory = await mkdtemp(join(tmpdir(), 'agent-commons-video-'));
    const downloadPath = join(directory, 'generated.mp4');
    try {
      await client.files.download({ file: name, downloadPath });
      return await readFile(downloadPath);
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
