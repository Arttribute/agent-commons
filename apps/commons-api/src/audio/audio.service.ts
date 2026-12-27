import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import OpenAI from 'openai';
import { toFile } from 'openai/uploads';
import { UsageService } from '~/modules/usage';
import { speakerTurns } from './speaker-turns';
import { TRANSCRIPTION_MODELS, TRANSCRIPTION_USD_PER_MINUTE, transcriptionModel } from './audio-models';

/**
 * Speech-to-text for chat voice input. Accepts a finished recording
 * (webm/mp4/wav/ogg) and returns the transcription text.
 */
@Injectable()
export class AudioService {
  private readonly logger = new Logger(AudioService.name);
  private readonly openai?: OpenAI;
  private readonly model = transcriptionModel(process.env.AUDIO_TRANSCRIBE_MODEL);

  constructor(private readonly usage: UsageService) {
    if (process.env.OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
  }

  async speakers(file: Express.Multer.File,principalId:string,references?:string){
    if(!file?.buffer?.length)throw new BadRequestException('No audio received');
    return speakerTurns(this.usage,principalId,file.buffer,references);
  }

  async transcribe(
    file: Express.Multer.File,
    billing: {
      principalId: string;
      durationMs: number;
      idempotencyKey: string;
      model?: string;
    },
  ): Promise<{ text: string }> {
    if (!this.openai) {
      throw new ServiceUnavailableException(
        'Transcription is not configured on this server',
      );
    }
    if (!file?.buffer?.length) {
      throw new BadRequestException('No audio received');
    }

    if (billing.model && !TRANSCRIPTION_MODELS.includes(billing.model)) throw new BadRequestException('Choose a supported transcription model.');
    const model = billing.model ? transcriptionModel(billing.model) : this.model;
    const mime = file.mimetype || 'audio/webm';
    const name = file.originalname || defaultFileName(mime);
    const durationMinutes = Math.max(1_000, billing.durationMs) / 60_000;
    const costUsd = durationMinutes * TRANSCRIPTION_USD_PER_MINUTE;
    const reservation = await this.usage.authorizeCapability({
      principalId: billing.principalId,
      capability: 'transcription',
      estimatedCostUsd: costUsd,
      idempotencyKey: `capability:transcription:${billing.idempotencyKey}`,
      metadata: { model, durationMs: billing.durationMs },
    });
    try {
      const upload = await toFile(file.buffer, name, { type: mime });
      const result = await this.openai.audio.transcriptions.create({
        file: upload as any,
        model: model as any,
      } as any, { maxRetries: 0, timeout: patience(file.buffer.length, billing.durationMs) });
      if (!(result as any)?.text?.trim()) throw Error('Empty transcription');
      await this.usage.settleCapability({
        reservationId: reservation?.reservationId,
        capability: 'transcription',
        actualCostUsd: costUsd,
        idempotencyKey: `capability:transcription:${billing.idempotencyKey}:capture`,
        metadata: {
          provider: 'openai',
          model,
          durationMs: billing.durationMs,
        },
      });
      return { text: ((result as any)?.text ?? '').trim() };
    } catch {
      await this.usage.releaseCapability(reservation?.reservationId);
      this.logger.warn('Transcription unavailable');
      throw new BadRequestException(
        'Could not transcribe the audio recording',
      );
    }
  }
}

/** A spoken turn should fail fast. A long recording needs longer to read. */
export function patience(bytes: number, durationMs: number) {
  return Math.min(280_000, Math.max(12_000, bytes > 2_000_000 ? bytes / 25 : 0, durationMs / 2));
}

function defaultFileName(mime: string) {
  if (mime.includes('mp4')) return 'audio.mp4';
  if (mime.includes('ogg')) return 'audio.ogg';
  if (mime.includes('wav')) return 'audio.wav';
  return 'audio.webm';
}
