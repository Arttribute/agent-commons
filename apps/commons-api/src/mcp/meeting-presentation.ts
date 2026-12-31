import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { safeFetch } from '~/utils/safe-fetch';
import { providerJson } from './provider-json';

// Only an owner-approved, flattened JPEG. Never forward a URL, slide deck,
// source file, viewport stream, EXIF or AI-generated markup to the audience.
export async function presentationImage(input: unknown) {
  const invalid = () => new BadRequestException('Preview one slide or snapshot and confirm sharing.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const { shareConsent, jpeg, ...extra } = input as Record<string, unknown>;
  if (Object.keys(extra).length || shareConsent !== true || typeof jpeg !== 'string' ||
      jpeg.length > 1_700_000 || !/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(jpeg)) throw invalid();
  try {
    const bytes = Buffer.from(jpeg, 'base64');
    if (bytes.toString('base64') !== jpeg) throw invalid();
    const image = sharp(bytes, { limitInputPixels: 1920 * 1080, failOn: 'warning' });
    const info = await image.metadata();
    if (info.format !== 'jpeg' || !info.width || !info.height || info.width > 1920 || info.height > 1080) throw invalid();
    const clean = await image.rotate().resize(1600, 900, { fit: 'contain', background: '#111111' })
      .jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    if (clean.length > 1_350_000) throw invalid();
    return { kind: 'jpeg', b64_data: clean.toString('base64') };
  } catch { throw invalid(); }
}

export async function presentSnapshot(endpoint: string, auth: Record<string,string>, stop: boolean, input: unknown) {
  const url = endpoint + 'output_screenshare/';
  if (stop) {
    const response = await safeFetch(url, { method: 'DELETE', headers: auth, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Unable to confirm stop');
    return { message: 'Stop requested. Confirm that sharing has ended in the call.' };
  }
  await providerJson(url, auth, await presentationImage(input));
  return { message: 'Presentation requested. Check that everyone can see it. Use Stop sharing to clear the screen.' };
}
