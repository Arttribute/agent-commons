import { ServiceUnavailableException } from '@nestjs/common';

type Voice = { id: string; name: string; provider: 'elevenlabs' };
const idPattern = /^[a-zA-Z0-9_-]{5,80}$/;
let catalog: { until: number; voices: Promise<Voice[]> } | undefined;

// Never expose the platform account's private voices, voice clones or samples.
async function defaults(key: string): Promise<Voice[]> {
  const response = await fetch(
    'https://api.elevenlabs.io/v2/voices?voice_type=default&category=premade&page_size=100',
    { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(5000) },
  );
  if (!response.ok) throw Error('Voice list unavailable');
  const data = (await response.json()) as {
    voices?: { category?: unknown; voice_id?: unknown; name?: unknown }[];
  };
  const voices = new Map<string, Voice>();
  for (const voice of data.voices ?? []) {
    if (
      voice?.category === 'premade' &&
      typeof voice.voice_id === 'string' &&
      idPattern.test(voice.voice_id) &&
      typeof voice.name === 'string' &&
      voice.name.trim()
    ) {
      voices.set(voice.voice_id, {
        id: voice.voice_id,
        name: voice.name.trim(),
        provider: 'elevenlabs',
      });
    }
  }
  return [...voices.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function elevenVoices(search = '') {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return [];
  if (!catalog || catalog.until <= Date.now()) {
    catalog = {
      until: Date.now() + 300000,
      voices: defaults(key).catch(() => {
        catalog = undefined;
        throw new ServiceUnavailableException('ElevenLabs voices unavailable');
      }),
    };
  }
  const query = search.trim().toLowerCase();
  return (await catalog.voices).filter((voice) =>
    voice.name.toLowerCase().includes(query),
  );
}

export const elevenModel = 'eleven_flash_v2_5';
export function elevenCost(characters: number) {
  const rate = Number(
    process.env.ELEVENLABS_TTS_COST_USD_PER_1K_CHARACTERS ?? 0.1,
  );
  if (!Number.isFinite(rate) || rate <= 0)
    throw new ServiceUnavailableException('Speech rate unavailable');
  return (characters * rate) / 1000;
}

/** Mono signed 16-bit little-endian audio for a live reply. */
export async function elevenSpeech(
  voice: string,
  text: string,
  signal: AbortSignal,
) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key || !idPattern.test(voice)) throw Error('Voice unavailable');
  const response = await fetch(
    'https://api.elevenlabs.io/v1/text-to-speech/' +
      voice +
      '/stream?output_format=pcm_24000&enable_logging=false',
    {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: elevenModel }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    },
  );
  if (
    !response.ok ||
    !response.body ||
    !/^(audio\/pcm|application\/octet-stream)(;|$)/i.test(
      response.headers.get('content-type') ?? '',
    )
  )
    throw Error('Voice unavailable');
  return response.body;
}
