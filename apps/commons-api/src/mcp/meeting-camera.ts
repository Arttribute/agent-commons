import { createCanvas } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { safeFetch } from '~/utils/safe-fetch';
import { providerBytes } from './provider-json';

// Preserve the fragment. It carries the character, colors, accessories and
// head/body view. Only platform-hosted PNG uploads can trigger a network read.
export function meetingAvatar(avatar?: string | null) {
  if (!avatar || /^\/?placeholder\.svg(?:[?#]|$)/i.test(avatar)) return 'default';
  if (/^\/agent-face\/[a-z-]{1,32}\.png(?:#v1-[a-z0-9-]{1,110})?$/i.test(avatar)) return avatar;
  if (/^(?:https?:\/\/(?:(?:www|staging)\.)?agentcommons\.io\/|\/?)(?:commons-copilot\.png|ac-icon\.svg)(?:[?#]|$)/i.test(avatar)) {
    return '/commons-copilot.png';
  }
  if (/^(?:https?:\/\/(?:[a-z0-9-]+\.)?business\.agentcommons\.io\/|\/?)business-copilot\.png(?:[?#]|$)/i.test(avatar)) {
    return '/business-copilot.png';
  }
  const gateway = process.env.GATEWAY_URL ?? 'gateway.pinata.cloud';
  if (/^[a-z0-9.-]+$/i.test(gateway) && avatar.startsWith(`https://${gateway}/ipfs/`) &&
      /^https:\/\/[a-z0-9.-]+\/ipfs\/[a-z0-9]{32,90}$/i.test(avatar)) return avatar;
  return undefined;
}

function portraitRenderer() {
  // The production image prebuilds this bundle. A source checkout can also
  // run the API without first building the app or starting a browser.
  const path = resolve(process.cwd(), 'dist/meeting-portrait.cjs');
  if (!existsSync(path)) {
    if (process.env.NODE_ENV === 'production') throw new Error('Camera renderer unavailable');
    require(resolve(process.cwd(), 'scripts/build-meeting-portrait.cjs'))();
  }
  return require(path);
}

function cameraName(botName: string) {
  return botName.replace(/^AI transcription - /, '').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 24);
}

export function cameraDocument(): { html: string; policy: string } {
  portraitRenderer();
  return require(resolve(process.cwd(), 'dist/meeting-camera.json'));
}

export function meetingOrigin() {
  if (process.env.APP_ENV === 'staging') return 'https://ag-b7136e87d30944de9c1020597d7fb5ce.ecs.eu-west-1.on.aws';
  if (process.env.APP_ENV === 'production') return 'https://api.agentcommons.io';
  throw new Error('Public meeting endpoints are unavailable in this environment');
}

// Only the approved public look, colors and display name travel to the
// renderer. The fragment never goes to the HTTP server or its logs.
export function motionCamera(src: string, seed: string, botName: string, background = '#1b1a19', accent?: string) {
  if (src.startsWith('https:') || (src !== 'default' && meetingAvatar(src) !== src) ||
      !cameraColor(background) || (accent !== undefined && !cameraColor(accent))) throw new Error('Unsupported motion settings');
  const studio = portraitRenderer();
  const look = studio.readLook(src) ?? studio.defaultLook(seed);
  const hash = new URLSearchParams({ look: studio.faceUrl(look), name: cameraName(botName), background, accent: accent ?? look.accent });
  return { kind: 'webpage', config: { url: meetingOrigin() + '/v1/meeting-events/camera#' + hash } };
}

function character(src: string, seed: string) {
  const studio = portraitRenderer();
  const look = studio.readLook(src) ?? studio.defaultLook(seed);
  const canvas = createCanvas(448, 448);
  Object.assign(canvas, { getBoundingClientRect: () => ({ width: 448, height: 448 }) });
  const agent = new studio.Agent(canvas, {
    view: studio.avatarView(look), facing: studio.avatarSide(look),
    look: studio.motionLook(look), live: false, reducedMotion: true,
  });
  try {
    return { image: canvas.toBuffer('image/png'), accent: look.accent as string };
  } finally {
    agent.destroy();
  }
}

async function uploadedPortrait(src: string) {
  const response = await safeFetch(src, { redirect: 'error', signal: AbortSignal.timeout(6000) });
  const bytes = await providerBytes(response, 2 * 1024 * 1024);
  if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw new Error('Expected PNG');
  const image = await sharp(bytes, { limitInputPixels: 2_000_000, animated: false })
    .resize(448, 448, { fit: 'contain', background: '#00000000' }).png().toBuffer();
  return { image, accent: '#10b981' };
}

export function cameraColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[a-f\d]{6}$/i.test(value);
}

export async function cameraImage(src: string, seed: string, botName: string, background = '#1b1a19', accent?: string) {
  if ((src !== 'default' && meetingAvatar(src) !== src) || !cameraColor(background)) throw new Error('Unsupported avatar');
  const avatar = src.startsWith('https:') ? await uploadedPortrait(src) : character(src, seed);
  const color = accent ?? avatar.accent;
  if (!cameraColor(color)) throw new Error('Unsupported accent');
  const name = cameraName(botName);
  const [r, g, b] = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const ink = .299 * r + .587 * g + .114 * b >= 140 ? '#151413' : '#fafaf9';
  const frame = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <defs><radialGradient id="light"><stop stop-color="${color}" stop-opacity=".12"/>
      <stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs>
    <rect width="1280" height="720" fill="${background}"/>
    <ellipse cx="640" cy="313" rx="454" ry="365" fill="url(#light)"/>
    <text x="640" y="620" fill="${ink}" font-family="sans-serif" text-anchor="middle" font-size="36"><tspan font-weight="bold">${name}</tspan><tspan fill="${color}" dx="18">●</tspan><tspan dx="18" fill-opacity=".78">Agent Commons AI</tspan></text>
  </svg>`);
  const jpeg = await sharp(frame).composite([{ input: avatar.image, left: 416, top: 89 }]).jpeg({ quality: 90 }).toBuffer();
  return { kind: 'jpeg', b64_data: jpeg.toString('base64') };
}
