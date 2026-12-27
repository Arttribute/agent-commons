import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { listPrice } from '~/billing/rate-card';
import { findMedia, mediaReady } from '~/catalog/access';
import { currentSettings, getMediaModel, estimateMediaCost } from '~/media/media-model.registry';
import { normalizeSettings } from '~/media/media-settings';
import type { MediaModelDescriptor } from '~/media/media.types';
import { seedanceReferenceRoles } from '~/media/seedance';

export const uuid = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
const models = {
  'seedream-flash': ['byteplus', 'dola-seedream-5-0-flash-260915'],
  'seedream-5.5': ['byteplus', 'dola-seedream-5-5-261028'],
  'gpt-image-flare': ['openai', 'gpt-image-2.6-flare'],
  'gpt-image-sunburst': ['openai', 'gpt-image-2.6-sunburst'],
  'seedance-flash': ['byteplus', 'dreamina-seedance-2-5-flash-261115'],
  'seedance-fast': ['byteplus', 'dreamina-seedance-2-0-fast-260128'],
} as const;
const settingsShape = z
  .object({
    aspectRatio: z
      .enum(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'])
      .optional(),
    // Stills
    size: z.enum(['1K', '2K']).optional(),
    quality: z.enum(['low', 'medium', 'high']).optional(),
    background: z.enum(['opaque', 'transparent']).optional(),
    // Clips
    seconds: z.number().int().min(4).max(12).optional(),
    resolution: z.enum(['480p', '720p']).optional(),
    audio: z.boolean().optional(),
    frames: z.enum(['first', 'first_last', 'reference']).optional(),
  })
  .strict();
const request = z
  .object({
    id: uuid,
    /** One private image. Same as a single entry in inputs. */
    input: uuid.optional(),
    /** Private images in the order the prompt refers to them. */
    inputs: z.array(uuid).min(1).max(8).optional(),
    /** Transparent pixels mark the area to repaint in the first input. */
    mask: uuid.optional(),
    prompt: z.string().trim().min(1).max(6000),
    model: z.enum(Object.keys(models) as [keyof typeof models]),
    settings: settingsShape.optional(),
    maxCostUsd: z.number().positive().max(5),
  })
  .strict()
  .refine((v) => {
    const video = v.model.startsWith('seedance-');
    const ids = v.inputs ?? (v.input ? [v.input] : []);
    const s = v.settings ?? {};
    return (
      !(v.input && v.inputs) &&
      new Set([v.id, ...ids]).size === ids.length + 1 &&
      (!v.mask ||
        (v.model.startsWith('gpt-image-') &&
          ids.length > 0 &&
          !ids.includes(v.mask) &&
          v.mask !== v.id)) &&
      (video
        ? ids.length > 0 && !s.size && !s.quality && !s.background
        : !s.seconds && !s.resolution && s.audio === undefined && !s.frames) &&
      (s.frames !== 'first_last' || ids.length === 2) &&
      (s.frames !== 'first' || ids.length === 1)
    );
  });
// The OpenAI image endpoint has three canvas shapes. Use the closest one.
const openaiRatio = {
  '1:1': '1:1',
  '16:9': '3:2',
  '4:3': '3:2',
  '3:2': '3:2',
  '9:16': '2:3',
  '3:4': '2:3',
  '2:3': '2:3',
} as const;
function namedPlan(body: unknown) {
  const parsed = request.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      'Supply a new job UUID, model, prompt and USD limit. Video needs a private source UUID.',
    );
  const { settings: chosen = {}, ...job } = parsed.data;
  const [provider, modelId] = models[job.model];
  const model = getMediaModel(provider, modelId);
  if (!model) throw new ServiceUnavailableException('Model unavailable');
  const inputs = job.inputs ?? (job.input ? [job.input] : []);
  const video = model.kind === 'video';
  const settings: Record<string, unknown> = video
    ? {
        durationSeconds: chosen.seconds ?? 4,
        generateAudio: chosen.audio ?? false,
        resolution: chosen.resolution ?? '480p',
        referenceMode:
          chosen.frames === 'first_last'
            ? 'first_last'
            : chosen.frames === 'reference' || inputs.length > 1
              ? 'reference'
              : 'auto',
        aspectRatio: chosen.aspectRatio ?? '16:9',
      }
    : provider === 'openai'
      ? {
          quality: chosen.quality ?? 'medium',
          background: chosen.background ?? 'opaque',
          aspectRatio: openaiRatio[chosen.aspectRatio ?? '1:1'],
        }
      : {
          imageSize: chosen.size ?? '1K',
          background: chosen.background ?? 'opaque',
          aspectRatio: chosen.aspectRatio ?? '1:1',
        };
  const references = inputs.map(() => 'image');
  const estimate = estimateMediaCost(model, job.prompt, settings, references);
  // Allow for video frame rounding, reference tokens and the provider's
  // size-based image tiers.
  const ceiling = video
    ? Math.ceil(estimate * 115) / 100
    : provider === 'openai'
      ? Math.ceil((estimate * 1.5 + references.length * 0.03) * 100) / 100
      : Math.max(
          estimate,
          estimateMediaCost(
            model,
            job.prompt,
            { ...settings, imageSize: '4K' },
            references,
          ),
        );
  if (!Number.isFinite(ceiling) || ceiling <= 0 || ceiling > job.maxCostUsd)
    throw new BadRequestException(
      'Model rate exceeds budget or is unavailable',
    );
  return {
    job,
    inputs,
    model,
    settings,
    ceiling,
    capability: capabilities[model.kind],
    // Apps budget with these figures as they are.
    price: (usd: number) => usd,
  };
}

const capabilities = {
  image: 'image_generation',
  video: 'video_generation',
  audio: 'text_to_speech',
  music: 'music_generation',
} as const;
/** Short names from the first models, understood by every other one. */
const shortNames: Record<string, string[]> = {
  size: ['imageSize'],
  seconds: ['durationSeconds'],
  audio: ['generateAudio', 'nativeAudio'],
  frames: ['referenceMode'],
};
const anyRequest = z
  .object({
    id: uuid,
    input: uuid.optional(),
    inputs: z.array(uuid).min(1).max(8).optional(),
    mask: uuid.optional(),
    prompt: z.string().trim().min(1).max(6000),
    model: z.string().min(1).max(100),
    settings: z
      .record(z.union([z.string().max(1000), z.number(), z.boolean()]))
      .optional(),
    maxCostUsd: z.number().positive().max(20),
  })
  .strict();

/** Any other model in the catalog, by its catalog ID and its own settings. */
function catalogPlan(body: unknown) {
  const parsed = anyRequest.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new BadRequestException(
      `Check ${issue.path.join('.') || 'the request'}: ${issue.message}`,
    );
  }
  const { settings: chosen = {}, ...job } = parsed.data;
  const model = findMedia(job.model);
  if (!model)
    throw new BadRequestException(
      `There is no media model "${job.model}". List them at GET /v1/catalog.`,
    );
  if (!mediaReady(model))
    throw new ServiceUnavailableException(`${model.displayName} is unavailable`);
  if (job.input && job.inputs)
    throw new BadRequestException('Send input or inputs, not both');
  const inputs = job.inputs ?? (job.input ? [job.input] : []);
  const ids = [job.id, ...inputs, ...(job.mask ? [job.mask] : [])];
  if (new Set(ids).size !== ids.length)
    throw new BadRequestException('Each file and job needs its own UUID');
  const most = model.inputKinds.includes('image') ? Math.min(8, model.maxInputs) : 0;
  if (inputs.length > most)
    throw new BadRequestException(
      most
        ? `${model.displayName} takes up to ${most} images`
        : `${model.displayName} does not take images`,
    );
  if (job.mask && !(model.provider === 'openai' && model.kind === 'image' && inputs.length))
    throw new BadRequestException(
      'A mask needs an OpenAI image model and an image to repaint',
    );
  const offered = new Set(model.settings.map((field) => field.key));
  const named = Object.fromEntries(
    Object.entries(chosen).map(([key, value]) => [
      offered.has(key)
        ? key
        : (shortNames[key]?.find((name) => offered.has(name)) ?? key),
      value,
    ]),
  );
  const settings = normalizeSettings(
    model,
    currentSettings(model, job.model, named),
  );
  for (const field of model.settings)
    if (field.type === 'boolean') {
      const value = settings[field.key];
      if (![true, false, 'true', 'false'].includes(value as boolean))
        throw new BadRequestException(`Invalid ${field.key} setting.`);
      settings[field.key] = value === true || value === 'true';
    }
  if (settings.format !== undefined && !/^(mp3|wav)$/.test(String(settings.format)))
    throw new BadRequestException('Choose mp3 or wav');
  const references = inputs.map(() => 'image');
  // Seedance checks how many frames a mode takes while it estimates.
  const estimate = estimateMediaCost(model, job.prompt, settings, references);
  const ceiling = roomFor(model, job.prompt, settings, references, estimate);
  if (!Number.isFinite(ceiling) || ceiling <= 0)
    throw new ServiceUnavailableException(`${model.displayName} is unavailable`);
  const highest = listPrice(ceiling);
  if (highest > job.maxCostUsd)
    throw new BadRequestException(
      `This could cost up to $${highest.toFixed(2)}, above maxCostUsd`,
    );
  return {
    job,
    inputs,
    model,
    settings,
    ceiling,
    capability: capabilities[model.kind],
    price: listPrice,
  };
}

/** Room for frame rounding, reference tokens and size-based image tiers. */
function roomFor(
  model: MediaModelDescriptor,
  prompt: string,
  settings: Record<string, unknown>,
  references: string[],
  estimate: number,
) {
  const cents = (value: number) => Math.ceil(value * 100 - 1e-9) / 100;
  if (model.kind === 'video') return cents(estimate * 1.15);
  if (model.kind !== 'image') return cents(estimate * 1.1);
  if (model.provider === 'openai')
    return cents(estimate * 1.5 + references.length * 0.03);
  if (model.provider === 'byteplus')
    return Math.max(
      estimate,
      estimateMediaCost(model, prompt, { ...settings, imageSize: '4K' }, references),
    );
  return estimate;
}

export type MediaPlan = {
  job: { id: string; model: string; prompt: string; mask?: string };
  inputs: string[];
  model: MediaModelDescriptor;
  settings: Record<string, unknown>;
  /** The most this job may cost. */
  ceiling: number;
  capability: (typeof capabilities)[keyof typeof capabilities];
  /** The figure to report for an amount. */
  price: (usd: number) => number;
};
export function mediaPlan(body: unknown): MediaPlan {
  // Your own ID makes a retry safe. Without one, every request is a new job.
  if (body && typeof body === 'object' && !Array.isArray(body) && (body as { id?: unknown }).id === undefined)
    body = { ...body, id: randomUUID() };
  const name = (body as { model?: unknown } | null)?.model;
  const plan =
    typeof name === 'string' && Object.hasOwn(models, name)
      ? namedPlan(body)
      : catalogPlan(body);
  if (plan.model.kind !== 'video' || plan.model.provider !== 'byteplus') return plan;
  // Refuse a wrong set of frames now rather than after the job is accepted.
  seedanceReferenceRoles(plan.model, plan.settings, plan.inputs.map(() => 'image'));
  return plan;
}
