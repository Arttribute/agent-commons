import { BadRequestException } from '@nestjs/common';
import type { MediaModelDescriptor, MediaSettingField } from './media.types';

const PRICING_URL = 'https://docs.byteplus.com/en/docs/modelark/model-pricing';
const DURATION_DEFAULT = 5;
const RESOLUTION_DEFAULT = '720p';
const RATIO_DEFAULT = '16:9';
const FRAME_RATE = 24;

const BASIC_RESOLUTIONS = ['480p', RESOLUTION_DEFAULT];
const ALL_RESOLUTIONS = [...BASIC_RESOLUTIONS, '1080p', '4k'];
const RATIOS = [RATIO_DEFAULT, '9:16', '4:3', '3:4', '1:1', '21:9'];

type ReferenceKind = 'image' | 'video' | 'audio';
type ReferenceRole =
  | 'first_frame'
  | 'last_frame'
  | 'reference_image'
  | 'reference_video'
  | 'reference_audio';
type ReferenceLimits = Record<ReferenceKind, number>;
type SeedanceProfile = {
  id: string;
  name: string;
  description: string;
  tier: MediaModelDescriptor['tier'];
  resolutions: string[];
  seconds: [min: number, max: number];
  limits: ReferenceLimits;
  usd: number;
  variants?: Record<string, number>;
  audio?: boolean;
  fixedCamera?: boolean;
};

const SEEDANCE_2_0_LIMITS = { image: 9, video: 3, audio: 3 };
const FRAME_ONLY_LIMITS = { image: 2, video: 0, audio: 0 };

const profiles: SeedanceProfile[] = [
  {
    id: 'dreamina-seedance-2-5-260628',
    name: 'Seedance 2.5',
    tier: 'frontier',
    description:
      'Generate up to 30 seconds of video with synchronized audio and image, video, or audio references.',
    resolutions: ALL_RESOLUTIONS,
    seconds: [4, 30],
    limits: { image: 30, video: 10, audio: 10 },
    audio: true,
    usd: 10.7,
    variants: {
      video_input: 6.4,
      '1080p': 11.7,
      '1080p:video_input': 7,
      '4k': 4.7,
      '4k:video_input': 2.9,
    },
  },
  {
    id: 'dreamina-seedance-2-5-flash-261115',
    name: 'Seedance 2.5 Flash',
    tier: 'fast',
    description:
      'Generate 480p or 720p video with synchronized audio and image, video, or audio references.',
    resolutions: BASIC_RESOLUTIONS,
    seconds: [4, 30],
    limits: { image: 10, video: 5, audio: 5 },
    audio: true,
    usd: 7,
    variants: { video_input: 4.3 },
  },
  {
    id: 'dreamina-seedance-2-0-260128',
    name: 'Seedance 2.0',
    tier: 'frontier',
    description:
      'Multimodal video with images, video, audio, and synchronized output.',
    resolutions: ALL_RESOLUTIONS,
    seconds: [4, 15],
    limits: SEEDANCE_2_0_LIMITS,
    audio: true,
    usd: 7,
    variants: {
      video_input: 4.3,
      '1080p': 7.7,
      '1080p:video_input': 4.7,
      '4k': 4,
      '4k:video_input': 2.4,
    },
  },
  {
    id: 'dreamina-seedance-2-0-fast-260128',
    name: 'Seedance 2.0 Fast',
    tier: 'fast',
    description: 'Faster multimodal video generation.',
    resolutions: BASIC_RESOLUTIONS,
    seconds: [4, 15],
    limits: SEEDANCE_2_0_LIMITS,
    audio: true,
    usd: 5.6,
    variants: { video_input: 3.3 },
  },
  {
    id: 'dreamina-seedance-2-0-mini-260615',
    name: 'Seedance 2.0 Mini',
    tier: 'fast',
    description: 'Cost-efficient multimodal video generation.',
    resolutions: BASIC_RESOLUTIONS,
    seconds: [4, 15],
    limits: SEEDANCE_2_0_LIMITS,
    audio: true,
    usd: 3.5,
    variants: { video_input: 2.1 },
  },
  {
    id: 'seedance-1-5-pro-251215',
    name: 'Seedance 1.5 Pro',
    tier: 'standard',
    description: 'Video generation with optional synchronized audio.',
    resolutions: ALL_RESOLUTIONS.slice(0, 3),
    seconds: [4, 12],
    limits: FRAME_ONLY_LIMITS,
    audio: true,
    usd: 2.4,
  },
  {
    id: 'seedance-1-0-pro-250528',
    name: 'Seedance 1.0 Pro',
    tier: 'standard',
    description: 'Professional silent video generation.',
    resolutions: ALL_RESOLUTIONS.slice(0, 3),
    seconds: [2, 12],
    limits: FRAME_ONLY_LIMITS,
    fixedCamera: true,
    usd: 2.5,
  },
  {
    id: 'seedance-1-0-pro-fast-251015',
    name: 'Seedance 1.0 Pro Fast',
    tier: 'fast',
    description: 'Fast, economical silent video generation.',
    resolutions: ALL_RESOLUTIONS.slice(0, 3),
    seconds: [2, 12],
    limits: { ...FRAME_ONLY_LIMITS, image: 1 },
    fixedCamera: true,
    usd: 1,
  },
];

const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
const isSeedance25 = (modelId: string) =>
  modelId.startsWith('dreamina-seedance-2-5-');

function seedanceSettings(profile: SeedanceProfile): MediaSettingField[] {
  const [min, max] = profile.seconds;
  return [
    {
      key: 'aspectRatio',
      label: 'Aspect ratio',
      type: 'select',
      default: RATIO_DEFAULT,
      options: [
        ...RATIOS.map((value) => ({ label: value, value })),
        { label: 'Adaptive', value: 'adaptive' },
      ],
      ...(isSeedance25(profile.id)
        ? {
            help: 'First and last frame inputs use the first image’s aspect ratio.',
          }
        : {}),
    },
    {
      key: 'durationSeconds',
      label: 'Duration',
      type: 'select',
      default: String(DURATION_DEFAULT),
      options: Array.from({ length: max - min + 1 }, (_, index) => ({
        label: `${index + min} seconds`,
        value: String(index + min),
      })),
    },
    {
      key: 'resolution',
      label: 'Resolution',
      type: 'select',
      default: RESOLUTION_DEFAULT,
      options: profile.resolutions.map((value) => ({
        label: value === '4k' ? '4K' : value,
        value,
      })),
      ...(profile.resolutions.includes('4k')
        ? { help: 'High-resolution HEVC playback depends on your browser.' }
        : {}),
    },
    ...(profile.limits.video
      ? [
          {
            key: 'referenceMode',
            label: 'Reference mode',
            type: 'select' as const,
            default: 'auto',
            options: [
              { label: 'Automatic', value: 'auto' },
              { label: 'First and last frames', value: 'first_last' },
              { label: 'Media references', value: 'reference' },
            ],
            help: 'Automatic uses one image as a first frame. For first and last frames, select two images in order.',
          },
        ]
      : []),
    ...(profile.audio
      ? [
          {
            key: 'generateAudio',
            label: 'Generate audio',
            type: 'boolean' as const,
            default: true,
          },
        ]
      : []),
    ...(profile.fixedCamera
      ? [
          {
            key: 'cameraFixed',
            label: 'Fixed camera',
            type: 'boolean' as const,
            default: false,
          },
        ]
      : []),
  ];
}

export const SEEDANCE_MODELS: MediaModelDescriptor[] = profiles.map(
  (profile) => ({
    modelKey: `byteplus:video:${profile.id}`,
    provider: 'byteplus',
    modelId: profile.id,
    displayName: profile.name,
    description: profile.description,
    tier: profile.tier,
    kind: 'video',
    async: true,
    operations: ['generate', 'transform'],
    inputKinds: (['image', 'video', 'audio'] as const).filter(
      (kind) => profile.limits[kind] > 0,
    ),
    maxInputs:
      profile.limits.image + profile.limits.video + profile.limits.audio,
    settings: seedanceSettings(profile),
    pricing: {
      unit: 'million_video_tokens',
      usd: profile.usd,
      variants: profile.variants,
      note: 'Per million video tokens. Rate varies by model, resolution, and video input. Final charge uses provider completion tokens.',
      sourceUrl: PRICING_URL,
      settlement: 'provider_usage',
    },
    badges: [
      'usage reconciled',
      ...(profile.limits.video ? ['multimodal'] : []),
    ],
  }),
);

export function isSeedanceModel(model: MediaModelDescriptor) {
  return model.provider === 'byteplus' && profilesById.has(model.modelId);
}

export function seedanceReferenceRoles(
  model: MediaModelDescriptor,
  settings: Record<string, unknown>,
  inputKinds: readonly string[],
): ReferenceRole[] {
  const profile = profilesById.get(model.modelId)!;
  const mode = settings.referenceMode ?? 'auto';
  if (mode === 'first_last') {
    if (
      inputKinds.length === 2 &&
      inputKinds.every((kind) => kind === 'image')
    ) {
      return ['first_frame', 'last_frame'];
    }
    throw new BadRequestException(
      'First and last frames require exactly two images in order.',
    );
  }
  if (!inputKinds.length) {
    if (mode === 'reference')
      throw new BadRequestException('Add at least one media reference.');
    return [];
  }
  const counts: ReferenceLimits = { image: 0, video: 0, audio: 0 };
  for (const kind of inputKinds) {
    if (kind !== 'image' && kind !== 'video' && kind !== 'audio') {
      throw new BadRequestException(
        `${model.displayName} cannot use ${kind} references.`,
      );
    }
    if (++counts[kind] > profile.limits[kind]) {
      throw new BadRequestException(
        `${model.displayName} accepts at most ${profile.limits[kind]} ${kind} reference(s).`,
      );
    }
  }
  if (mode !== 'reference' && inputKinds.length === 1 && counts.image)
    return ['first_frame'];
  if (!profile.limits.video) return ['first_frame', 'last_frame'];
  if (
    counts.audio &&
    !counts.image &&
    !counts.video &&
    !isSeedance25(model.modelId)
  ) {
    throw new BadRequestException(
      'Seedance 2.0 requires an image or video alongside audio references.',
    );
  }
  return inputKinds.map(
    (kind) => `reference_${kind as ReferenceKind}` as ReferenceRole,
  );
}

export function seedanceVideoParameters(
  model: MediaModelDescriptor,
  settings: Record<string, unknown>,
  roles: ReferenceRole[],
) {
  const profile = profilesById.get(model.modelId)!;
  const modern = isSeedance25(model.modelId);
  return {
    resolution: settings.resolution ?? RESOLUTION_DEFAULT,
    duration: Number(settings.durationSeconds ?? DURATION_DEFAULT),
    ratio:
      modern && roles.includes('first_frame')
        ? 'adaptive'
        : (settings.aspectRatio ?? RATIO_DEFAULT),
    ...(profile.audio
      ? {
          generate_audio:
            settings.generateAudio === undefined ||
            settings.generateAudio === true,
        }
      : {}),
    ...(profile.fixedCamera && !roles.length && settings.cameraFixed === true
      ? { camera_fixed: true }
      : {}),
    ...(modern ? { output_format: 'mp4' } : {}),
    ...(modern && roles.some((role) => role.startsWith('reference_'))
      ? { omni_reference_task_type: 'reference' }
      : {}),
  };
}

// ModelArk publishes slightly different pixel counts for each aspect ratio.
// Portrait ratios have the same pixel count as their landscape counterparts.
const pixelsByResolution: Record<string, Record<string, number>> = {
  '480p': {
    '16:9': 854 * 480,
    '4:3': 752 * 560,
    '1:1': 640 * 640,
    '21:9': 992 * 432,
  },
  '720p': {
    '16:9': 1280 * 720,
    '4:3': 1112 * 834,
    '1:1': 960 * 960,
    '21:9': 1470 * 630,
  },
  '1080p': {
    '16:9': 1920 * 1080,
    '4:3': 1664 * 1248,
    '1:1': 1440 * 1440,
    '21:9': 2206 * 946,
  },
  '4k': {
    '16:9': 3840 * 2160,
    '4:3': 3326 * 2494,
    '1:1': 2880 * 2880,
    '21:9': 4398 * 1886,
  },
};

export function estimateSeedanceTokens(
  model: MediaModelDescriptor,
  settings: Record<string, unknown>,
  inputKinds: string[],
) {
  const profile = profilesById.get(model.modelId)!;
  const roles = seedanceReferenceRoles(model, settings, inputKinds);
  const { resolution, duration, ratio } = seedanceVideoParameters(
    model,
    settings,
    roles,
  );
  const pixels =
    pixelsByResolution[String(resolution)] ??
    pixelsByResolution[RESOLUTION_DEFAULT];
  const imagePixels =
    resolution === '480p' &&
    !isSeedance25(model.modelId) &&
    profile.limits.video
      ? { ...pixels, '16:9': 864 * 496 }
      : pixels;
  const landscapeRatio =
    ratio === '9:16' ? '16:9' : ratio === '3:4' ? '4:3' : String(ratio);
  const outputPixels =
    imagePixels[landscapeRatio] ?? Math.max(...Object.values(imagePixels));
  // Library files may lack duration metadata. Reserve for the maximum total
  // allowed reference video length and settle using ModelArk's reported usage.
  const inputSeconds = inputKinds.includes('video') ? profile.seconds[1] : 0;
  return ((inputSeconds + duration) * outputPixels * FRAME_RATE) / 1024;
}
