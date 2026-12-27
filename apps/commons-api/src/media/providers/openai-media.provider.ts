import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import OpenAI from 'openai';
import { toFile } from 'openai/uploads';
import { speechBuffer, speechModel, speechTypes, type SpeechFormat } from '~/audio/speech';
import { estimateMediaCost } from '../media-model.registry';
import type { MediaGenerateRequest, MediaProviderAdapter, MediaProviderOutput } from '../media.types';

@Injectable()
export class OpenAIMediaProvider implements MediaProviderAdapter {
  readonly id = 'openai';

  supports(modelId: string) {
    return modelId === speechModel || modelId.startsWith('gpt-image-');
  }

  async generate(input: MediaGenerateRequest): Promise<MediaProviderOutput> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new ServiceUnavailableException('OpenAI media generation is not configured on this environment.');
    if (input.model.kind === 'image') return this.image(new OpenAI({ apiKey }), input);
    if (input.model.kind === 'audio') return this.speech(input);
    throw new BadRequestException(`OpenAI does not provide ${input.model.kind} generation in this catalog.`);
  }

  private async image(client: OpenAI, input: MediaGenerateRequest): Promise<MediaProviderOutput> {
    const ratio = String(input.settings.aspectRatio ?? '1:1');
    const size = ratio === 'auto' ? 'auto' : ratio === '3:2' ? '1536x1024' : ratio === '2:3' ? '1024x1536' : '1024x1024';
    const common = {
      model: input.model.modelId,
      prompt: input.prompt,
      size,
      quality: String(input.settings.quality ?? 'medium'),
      background: String(input.settings.background ?? 'auto'),
      output_format: 'png',
    } as any;
    const response = input.inputs.length
      ? await client.images.edit({
          ...common,
          image: await Promise.all(input.inputs.map((asset) => toFile(asset.buffer, asset.name, { type: asset.mimeType }))),
          ...(input.mask ? { mask: await toFile(input.mask, 'mask.png', { type: 'image/png' }) } : {}),
        } as any)
      : await client.images.generate(common);
    const image = response.data?.[0] as any;
    let buffer: Buffer;
    if (image?.b64_json) buffer = Buffer.from(image.b64_json, 'base64');
    else if (image?.url) {
      const downloaded = await fetch(image.url);
      if (!downloaded.ok) throw new BadGatewayException('Could not download the generated OpenAI image.');
      buffer = Buffer.from(await downloaded.arrayBuffer());
    } else throw new BadGatewayException('OpenAI returned no generated image.');
    const usage = (response as any).usage as Record<string, any> | undefined;
    const fallbackCostUsd = estimateMediaCost(input.model, input.prompt, input.settings, input.inputs.map((asset) => asset.kind));
    const textInputTokens = Number(usage?.input_tokens_details?.text_tokens ?? 0);
    const imageInputTokens = Number(usage?.input_tokens_details?.image_tokens ?? usage?.input_tokens ?? 0);
    const outputTokens = Number(usage?.output_tokens ?? 0);
    const measuredCostUsd = (textInputTokens * 5 + imageInputTokens * 8 + outputTokens * 30) / 1_000_000;
    const actualCostUsd = measuredCostUsd > 0 ? measuredCostUsd : fallbackCostUsd;
    return {
      buffer, mimeType: 'image/png', extension: 'png',
      metadata: { usage, revisedPrompt: image.revised_prompt, size },
      billing: { actualCostUsd, quantity: outputTokens || 1, unit: outputTokens ? 'image_output_token' : 'image', unitPriceUsd: outputTokens ? 30 / 1_000_000 : actualCostUsd, source: outputTokens ? 'provider_usage' : 'catalog', providerUsage: usage },
    };
  }

  private async speech(input: MediaGenerateRequest): Promise<MediaProviderOutput> {
    const format = String(input.settings.format ?? 'mp3') as SpeechFormat;
    const buffer = await speechBuffer({
      text: input.prompt,
      voice: String(input.settings.voice ?? 'coral'),
      style: String(input.settings.style ?? '').trim() || undefined,
      format,
    });
    const actualCostUsd = estimateMediaCost(input.model, input.prompt, input.settings);
    return {
      buffer, mimeType: speechTypes[format].split(';')[0]!, extension: format,
      metadata: { voice: input.settings.voice, style: input.settings.style },
      billing: { actualCostUsd, quantity: Math.ceil(input.prompt.length / 13), unit: 'estimated_audio_second', unitPriceUsd: actualCostUsd, source: 'catalog' },
    };
  }
}
