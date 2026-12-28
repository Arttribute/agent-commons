import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { Logger } from '@nestjs/common';
import { premiumModel, readAsSpoken, readingCost, readModel } from '~/partner/read-aloud';

/** OpenAI's successor to its speech model, which stops on 6 January 2027. */
export const speechModel = readModel;
/** Speaks when OpenAI cannot. */
const standIn = 'gemini-3.8-flash-lite-tts';

/** The voices apps and agents can name, and the closest one Google has. */
const voices: Record<string, string> = {
  alloy: 'Kore',
  ash: 'Algieba',
  ballad: 'Umbriel',
  cedar: 'Achird',
  coral: 'Sulafat',
  echo: 'Iapetus',
  marin: 'Aoede',
  sage: 'Vindemiatrix',
  shimmer: 'Leda',
  verse: 'Sadachbia',
};
export const speechVoices = Object.keys(voices);
/** Three voices went with the old model. Their names still work. */
const renamed: Record<string, string> = { fable: 'ballad', nova: 'alloy', onyx: 'cedar' };
export const speechVoice = (name: string) => renamed[name] ?? name;
export const knownVoice = (name: string) => speechVoice(name) in voices;

export type SpeechFormat = 'mp3' | 'pcm' | 'wav' | 'opus' | 'aac' | 'flac';
export const speechTypes: Record<SpeechFormat, string> = {
  mp3: 'audio/mpeg',
  pcm: 'audio/pcm',
  wav: 'audio/wav',
  opus: 'audio/ogg; codecs=opus',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

/**
 * What a reading costs us: $20 per million audio tokens, at 20 tokens a
 * second, and a little for the text. It is charged as the reading starts, so
 * this goes by length, at an ordinary pace of 13 characters a second.
 */
export function speechCost(characters: number) {
  return Math.max(1, characters / 13) * 20 * (20 / 1e6) + 0.0002;
}

/** The most a premium reading could cost, at a slow pace, held while it runs. */
export function premiumCeiling(characters: number) {
  return Math.max(2, characters / 8) * 20 * (64 / 1e6) + 0.005;
}

const googleKey = () => process.env.GOOGLE_API_KEY ?? process.env.GEMINI_API_KEY;
export const speechReady = () => Boolean(process.env.OPENAI_API_KEY || googleKey());

/** Mono 16-bit PCM at 24 kHz, as it is spoken. */
async function* spoken(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let buffer = '';
  let bytes = 0;
  for await (const part of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(part, { stream: true });
    let end: number;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (!line.startsWith('data:') || line.endsWith('[DONE]')) continue;
      const event = JSON.parse(line.slice(5));
      if (event.event_type === 'error') throw new Error('Speech stopped');
      if (typeof event.delta?.data !== 'string') continue;
      const audio = Buffer.from(event.delta.data, 'base64');
      bytes += audio.length;
      yield audio;
    }
  }
  if (!bytes) throw new Error('No speech returned');
}

/** A header for audio whose length is not known yet. Players read to the end. */
const wavHeader = Buffer.from(
  '52494646ffffffff57415645666d74201000000001000100c05d000080bb00000200100064617461ffffffff',
  'hex',
);

function encoded(audio: AsyncIterable<Buffer>, format: SpeechFormat) {
  if (format === 'pcm') return Readable.from(audio);
  if (format === 'wav')
    return Readable.from(
      (async function* () {
        yield wavHeader;
        yield* audio;
      })(),
    );
  const output = {
    mp3: ['-b:a', '96k', '-write_xing', '0', '-f', 'mp3'],
    opus: ['-c:a', 'libopus', '-b:a', '48k', '-f', 'ogg'],
    aac: ['-c:a', 'aac', '-b:a', '96k', '-f', 'adts'],
    flac: ['-f', 'flac'],
  }[format];
  const encoder = spawn(
    'ffmpeg',
    // The input is always the same, so there is nothing to look for. Without
    // this the encoder holds back several seconds of speech to work it out.
    ['-v', 'error', '-probesize', '32', '-analyzeduration', '0', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', 'pipe:0', ...output, '-flush_packets', '1', 'pipe:1'],
    { stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const source = Readable.from(audio);
  const fail = (error: Error) => {
    encoder.kill('SIGKILL');
    encoder.stdout.destroy(error);
  };
  source.once('error', fail);
  encoder.once('error', fail);
  encoder.stdin.on('error', () => source.destroy());
  encoder.stdout.once('close', () => {
    source.destroy();
    encoder.kill('SIGKILL');
  });
  source.pipe(encoder.stdin);
  return encoder.stdout as Readable;
}

type Speech = {
  text: string;
  voice: string;
  style?: string;
  format?: SpeechFormat;
  signal?: AbortSignal;
};

const logger = new Logger('Speech');

/** Resolves with the first sound, so a refusal is an error and not an empty file. */
async function google(input: Speech, key: string) {
  const slow = new AbortController();
  const timer = setTimeout(() => slow.abort(), 7_000);
  try {
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          model: standIn,
          stream: true,
          store: false,
          input: [
            {
              type: 'user_input',
              content: [
                {
                  type: 'text',
                  text: input.text,
                  ...(input.style
                    ? { annotations: [{ type: 'speech_metadata', style: input.style }] }
                    : {}),
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice: voices[input.voice] }] },
        }),
        signal: input.signal ? AbortSignal.any([input.signal, slow.signal]) : slow.signal,
      },
    );
    if (!response.ok || !response.body) throw new Error(`answered ${response.status}`);
    const audio = spoken(response.body);
    const first = await audio.next();
    return (async function* () {
      if (first.value) yield first.value;
      yield* audio;
    })();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Speaks the text as it is written, and resolves once audio is on its way.
 * If OpenAI is down, busy or says something else, Google speaks instead.
 */
export async function streamSpeech(input: Speech): Promise<Readable> {
  const voice = knownVoice(input.voice) ? speechVoice(input.voice) : 'coral';
  const format = input.format ?? 'mp3';
  const [openai, other] = [process.env.OPENAI_API_KEY, googleKey()];
  if (openai)
    try {
      return encoded(await readAsSpoken({ ...input, voice, key: openai }), format);
    } catch (error) {
      input.signal?.throwIfAborted();
      if (!other) throw error;
      logger.warn(`${speechModel} ${error instanceof Error ? error.message : 'failed'}, so ${standIn} speaks`);
    }
  if (!other) throw new Error('Speech is not configured');
  return encoded(await google({ ...input, voice }, other), format);
}

/**
 * A premium voice as it speaks. Every word is followed, and the reading stops if
 * it leaves the text. Nothing stands in for it, so a voice people know never
 * changes. `used` settles once with the real cost, also when it was cut short.
 */
export async function streamPremium(input: Speech) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Speech is not configured');
  let settle: (used: { cost: number; details: Record<string, number> }) => void;
  const used = new Promise<{ cost: number; details: Record<string, number> }>((resolve) => (settle = resolve));
  const audio = await readAsSpoken({
    ...input,
    key,
    model: premiumModel,
    exact: true,
    onUsage(usage, bytes) {
      try {
        settle(readingCost(usage, premiumModel));
      } catch {
        // Cut short, so go by the sound: 48,000 bytes and 20 tokens a second.
        const audioTokens = Math.ceil((bytes / 48_000) * 20);
        settle({ cost: (audioTokens * 64) / 1e6 + 0.0005, details: { audioTokens } });
      }
    },
  });
  return { audio: encoded(audio, input.format ?? 'mp3'), used };
}

export async function speechBuffer(input: Speech) {
  const parts: Buffer[] = [];
  for await (const part of await streamSpeech(input)) parts.push(Buffer.from(part));
  const audio = Buffer.concat(parts);
  if (input.format === 'wav') {
    audio.writeUInt32LE(audio.length - 8, 4);
    audio.writeUInt32LE(audio.length - 44, 40);
  }
  return audio;
}
