import { workspaceSecret } from './meeting-tools';
import { cloudDeck, type CloudDeck } from './meeting-computer';
import { BadRequestException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

export type PresentationPlan = {
  shareConsent: true; library: true; control: 'host'; verificationSecret?: string;
  frames?: never; computer?: never; seconds?: never;
} | { shareConsent: true; library?: never } & (
  | { frames: string[]; computer?: never }
  | { frames?: never; computer: CloudDeck }
) & (
  | { control: 'auto'; seconds: 15 | 30 | 60 }
  | { control: 'host' | 'room'; verificationSecret: string }
);

// Recall's real-time workspace signature is distinct from a legacy Svix
// signing key. Verify the untouched raw body before using any meeting text.
export function validSignature(headers: IncomingHttpHeaders, raw: Buffer, secret: string, now = Date.now()) {
  const id = headers['webhook-id'];
  const time = headers['webhook-timestamp'];
  const sig = headers['webhook-signature'];
  if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) ||
      typeof time !== 'string' || !/^\d{10}$/.test(time) || Math.abs(now - Number(time) * 1000) > 60_000 ||
      typeof sig !== 'string' || sig.length > 512 || !secret.startsWith('whsec_')) return false;
  const expected = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(id + '.' + time + '.').update(raw).digest();
  return sig.split(' ').some(item => {
    if (!/^v1,[a-zA-Z0-9+/]{43}=$/.test(item)) return false;
    const actual = Buffer.from(item.slice(3), 'base64');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

export function presentationPlan(input: unknown): PresentationPlan {
  const invalid = () => new BadRequestException('Review the frames, meeting controls and permission again.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const { frames, computer, library, shareConsent, control, seconds, verificationSecret, ...extra } = input as Record<string, unknown>;
  if (shareConsent !== true || Object.keys(extra).length || (computer !== undefined && frames !== undefined)) throw invalid();
  if (library !== undefined) {
    if (library !== true || control !== 'host' || frames !== undefined || computer !== undefined || seconds !== undefined ||
        (verificationSecret !== undefined && !workspaceSecret(verificationSecret))) throw invalid();
    return { library, control, shareConsent, ...(workspaceSecret(verificationSecret) && { verificationSecret }) };
  }
  const cloud = computer === undefined ? undefined : cloudDeck(computer);
  if (!cloud && (!Array.isArray(frames) ||
      frames.length < 1 || frames.length > 12 ||
      frames.some(f => typeof f !== 'string' || f.length > 1_700_000 || !/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(f)) ||
      frames.reduce((n, f) => n + f.length, 0) > 3_000_000)) throw invalid();
  const source = cloud ? { computer: cloud } : { frames: frames as string[] };
  if (control === 'auto' && (seconds === 15 || seconds === 30 || seconds === 60) && verificationSecret === undefined) {
    return { control, seconds, ...source, shareConsent };
  }
  if ((control === 'host' || control === 'room') && seconds === undefined && typeof verificationSecret === 'string' &&
      /^whsec_[a-zA-Z0-9+/]{22,120}={0,2}$/.test(verificationSecret)) {
    return { control, verificationSecret, ...source, shareConsent };
  }
  throw invalid();
}

export function normalize(value: string) {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Match only a complete, addressed command from one finalized utterance.
// No generative model, partial results, speculative advances or text storage.
export function addressedCue(botName: string, control: string, utterance: any) {
  if (control !== 'room' && (control !== 'host' || utterance?.participant?.is_host !== true)) return;
  if (!Number.isSafeInteger(utterance?.participant?.id) || !Array.isArray(utterance.words) ||
      !utterance.words.length || utterance.words.length > 32 ||
      !utterance.words.every((w: any) => typeof w?.text === 'string' && w.text.length < 200)) return;
  const time = utterance.words[0]?.start_timestamp?.relative;
  if (!Number.isFinite(time) || time < 0 || time > 3700) return;
  const name = normalize(botName.replace(/^AI transcription - /, ''));
  const text = normalize(utterance.words.map((w: any) => w.text).join(' ')).replace(/^hey /, '');
  if (!name || !text.startsWith(name + ' ')) return;
  const cue = text.slice(name.length + 1).replace(/^please | please$/g, '');
  return { cue, time: time as number };
}

export function meetingCue(botName: string, control: string, utterance: any, shown: number, count: number) {
  const addressed = addressedCue(botName, control, utterance);
  if (!addressed) return;
  const { cue, time } = addressed;
  const page = /^(?:show |present |go to )?(?:slide|page) (\d{1,2}|[a-z]+)$/.exec(cue)?.[1];
  let target: number;
  if (/^stop (?:sharing|presenting)$/.test(cue)) target = -1;
  else if (/^(present|start presenting|show|share)( (the |your )?(slides|presentation|deck|workbook))?$/.test(cue)) target = 0;
  else if (shown >= 0 && /^next( (slide|page))?$/.test(cue)) target = shown + 1;
  else if (shown > 0 && /^(previous|back)( (slide|page))?$/.test(cue)) target = shown - 1;
  else if (page) {
    const names = ['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
    target = /^\d+$/.test(page) ? Number(page) - 1 : names.indexOf(page);
    if (target < 0) return;
  } else return;
  if (target >= count) return;
  return { target, time: time as number };
}
