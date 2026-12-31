import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { presentationImage } from './meeting-presentation';
import type { FilesService } from '~/files/files.service';

export const MEETING_FILES = Symbol('MeetingFiles');
export type MeetingFiles = Pick<FilesService, 'meetingSource'>;
type Source = NonNullable<Awaited<ReturnType<MeetingFiles['meetingSource']>>>;

// A one-use offline renderer on our worker. There is no browser account,
// provider credential, remote URL or untrusted HTML. Pass bytes as data only.
let rendering = false;
async function documentPage(source: Source, pageNumber: number) {
  if (rendering) throw new Error('Meeting renderer busy');
  rendering = true;
  try {
    const { default: puppeteer } = await import('puppeteer');
    const script = readFileSync(resolve(process.cwd(), 'dist/meeting-document.js'), 'utf8');
    const browser = await puppeteer.launch({
      headless: true, timeout: 10_000, protocolTimeout: 12_000,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
      args: ['--disable-dev-shm-usage', '--disable-background-networking', '--disable-extensions',
        '--disable-gpu', ...(process.env.AWS_EXECUTION_ENV ? ['--no-sandbox'] : [])],
    });
    try {
      const page = await browser.newPage();
      await page.setOfflineMode(true);
      await page.setRequestInterception(true);
      page.on('request', request => { void request.abort().catch(() => undefined); });
      await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \u0027none\u0027">');
      await page.evaluate(script);
      return await page.evaluate((kind, data, n) => (globalThis as any).renderSlide(kind, data, n),
        source.kind, source.bytes.toString('base64'), pageNumber) as { jpeg: string; count: number } | null;
    } finally { await browser.close(); }
  } finally { rendering = false; }
}

export async function renderMeetingPage(source: Source, page: number) {
  if (source.bytes.length > 12_000_000 || !Number.isInteger(page) || page < 1 || page > 100) return;
  if (source.kind === 'image') {
    const bitmap = sharp(source.bytes, { limitInputPixels: 24_000_000, animated: false });
    const info = await bitmap.metadata();
    if (!['jpeg','png','webp'].includes(info.format) || (info.pages ?? 1) !== 1) return;
    const raw = await bitmap.rotate().resize(1600, 900, { fit: 'contain', background: '#181818' })
      .flatten({ background: '#181818' }).jpeg({ quality: 88 }).toBuffer();
    if (raw.length > 1_250_000) return;
    return { count: source.count, output: { kind: 'jpeg', b64_data: raw.toString('base64') } };
  }
  const frame = await documentPage(source, page);
  if (!frame || !Number.isInteger(frame.count) || frame.count < page || frame.count > 100) return;
  return { count: frame.count, output: await presentationImage({ shareConsent: true, jpeg: frame.jpeg }) };
}
