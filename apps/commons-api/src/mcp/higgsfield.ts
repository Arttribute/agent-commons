import { BadRequestException } from '@nestjs/common';
import { providerJson } from './provider-json';

export type HiggsfieldAccount = { keyId: string; keySecret: string; linkedBy: string };
const base = 'https://api.higgsfield.ai/';
const invalid = () => new BadRequestException('Check your Higgsfield action, credentials and approval.');
const id = (v: unknown): v is string => typeof v === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const amount = (v: unknown): v is string => typeof v === 'string' && /^(?:0|[1-9]\d{0,5})(?:\.\d{1,12})?$/.test(v);
export const reservedHiggsfield = (name: string) => /^agc_higgsfield_/i.test(name);

export function higgsfieldConfig(config: Record<string, unknown>, owner: string): HiggsfieldAccount {
  const { keyId, keySecret } = config;
  const valid = (s: unknown): s is string => typeof s === 'string' && /^[\x21-\x39\x3b-\x7e]{8,512}$/.test(s);
  if (!owner || !valid(keyId) || !valid(keySecret) || Object.keys(config).some(k => !['keyId', 'keySecret'].includes(k))) throw invalid();
  return { keyId, keySecret, linkedBy: owner };
}

const actions = {
  image: 'Generate one Muse Image 2.0 image at 1K.',
  video: 'Generate one four-second Muse Video 2.0 clip at 720p.',
  status: 'Check the private output of an existing Higgsfield job by its request ID.',
};
const ratios = ['1:1', '16:9', '9:16'];

export function higgsfieldTools() {
  return Object.entries(actions).map(([key, text]) => {
    const properties: Record<string, unknown> = key === 'status'
      ? { requestId: { type: 'string', description: 'Higgsfield request UUID' } }
      : { prompt: { type: 'string', minLength: 1, maxLength: 2000 }, aspectRatio: { type: 'string', enum: ratios } };
    return {
      name: 'agc_higgsfield_' + key,
      description: 'Higgsfield — ' + text + ' Ask the owner to review privately. Generation can cost money. Never retry, ask for keys or choose a price.',
      inputSchema: { type: 'object' as const, additionalProperties: false, properties, required: Object.keys(properties) },
    };
  });
}

export function higgsfieldTask(name: string, args: Record<string, unknown>) {
  const tool = higgsfieldTools().find(t => t.name === name);
  if (!tool || !args || typeof args !== 'object' || Array.isArray(args) ||
      Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties, key))) throw invalid();
  if (name === 'agc_higgsfield_status') {
    if (!id(args.requestId)) throw invalid();
    return { title: 'Check generation', requestId: args.requestId } as const;
  }
  const { prompt, aspectRatio } = args;
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000 ||
      /[\x00-\x09\x0b-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(prompt) ||
      typeof aspectRatio !== 'string' || !ratios.includes(aspectRatio)) throw invalid();
  const video = name === 'agc_higgsfield_video';
  return {
    title: video ? 'Generate video' : 'Generate image',
    model: video ? 'Muse Video 2.0 · 720p · 4 seconds' : 'Muse Image 2.0 · 1K',
    path: video ? 'meta/muse-video-2.0/text-to-video' : 'meta/muse-image-2.0/text-to-image',
    body: { prompt, aspect_ratio: aspectRatio, ...(video ? { resolution: '720p', duration: 4 } : { resolution: '1k' }) },
  } as const;
}

type Task = ReturnType<typeof higgsfieldTask>;
function auth(account: HiggsfieldAccount) {
  return { Authorization: 'Key ' + account.keyId + ':' + account.keySecret };
}

export async function estimateHiggsfield(account: HiggsfieldAccount, task: Task) {
  if (!task.path) throw invalid();
  try {
    const response = await providerJson(base + 'estimate/' + task.path, auth(account), task.body, 32_768);
    if (amount(response.usd)) return { usd: response.usd };
  } catch { /* Suppress remote responses and credentials. */ }
  throw new BadRequestException('Could not verify the Higgsfield price. No generation submitted.');
}

export async function runHiggsfield(account: HiggsfieldAccount, task: Task, reviewId: string, approvedUsd?: unknown) {
  if (task.path) {
    if (!id(reviewId) || !amount(approvedUsd)) throw invalid();
    const { usd } = await estimateHiggsfield(account, task);
    if (usd !== approvedUsd) throw new BadRequestException('Price changed. No generation submitted.');
    const result = await providerJson(base + task.path, {
      ...auth(account), 'Idempotency-Key': reviewId, 'Hf-Expires-After': '3600',
    }, task.body, 65_536);
    if (!id(result.request_id)) throw invalid();
    return { requestId: result.request_id, estimatedUsd: usd };
  }
  if (approvedUsd !== undefined || !task.requestId) throw invalid();
  const result = await providerJson(base + 'requests/' + task.requestId + '/status', auth(account), undefined, 128_000);
  if (result.request_id !== task.requestId || !['queued', 'in_progress', 'processing', 'completed', 'failed', 'nsfw', 'canceled'].includes(result.status)) throw invalid();
  const output = { status: String(result.status), requestId: task.requestId };
  if (result.status !== 'completed') return output;
  // Return a single link privately as text. Never fetch, embed or log a provider's asset.
  const link = result.images?.[0]?.url ?? result.video?.url;
  if (typeof link !== 'string' || link.length > 5000 || /[\\\s]/.test(link)) throw invalid();
  const url = new URL(link);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      link.includes(account.keySecret) || link.includes(account.keyId)) throw invalid();
  return { ...output, outputUrl: url.href };
}
