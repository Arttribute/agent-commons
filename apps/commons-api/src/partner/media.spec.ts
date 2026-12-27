import { createHash } from 'node:crypto';
import { publishedRates } from '~/billing/rate-card';
import {
  firstGuess,
  jobProgress,
  mediaPlan,
  PartnerMediaController,
  UsualTimes,
} from './media.controller';
import {
  seedanceReferenceRoles,
  seedanceVideoParameters,
} from '../media/seedance';
import { validateSpeech } from './read-aloud';
const job = {
  id: 'abc12345-a0aa-4222-8bcc-000000000001',
  input: 'abc12345-a0aa-4222-8bcc-000000000002',
  model: 'seedance-flash',
  prompt: 'A very small ship',
  maxCostUsd: 0.55,
};
const principal = {
  principalId: 'owner',
  authMethod: 'gateway',
  projectId: 'p',
  workspaceId: 'w',
  scopes: ['runtime:media', 'storage:read', 'storage:write'],
};
const req = { principal } as any;
const png = Buffer.from(
  '89504e470d0a1a0a0000000d494844520000002000000020',
  'hex',
);
const hash = createHash('sha256').update(png).digest('hex');
function fixture() {
  const usage = {
    authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'hold' }),
    settleCapability: jest.fn().mockResolvedValue({}),
    releaseCapability: jest.fn().mockResolvedValue({}),
  };
  const ctl = new PartnerMediaController({} as any, usage as any);
  const receipts = new Map();
  Object.assign(ctl, {
    write: async (key: string, data: any) => {
      if (receipts.has(key))
        throw Object.assign(new Error(), { name: 'PreconditionFailed' });
      receipts.set(key, data);
    },
    read: async (key: string) => receipts.get(key),
  });
  const files = {
    source: jest.fn().mockResolvedValue({
      ContentType: 'image/png',
      ContentLength: png.length,
      Metadata: { sha256: hash },
      Body: { transformToByteArray: async () => png },
    }),
    keep: jest.fn().mockResolvedValue({
      data: {
        id: job.id,
        sha256: hash,
        bytes: png.length,
        mimeType: 'image/png',
      },
    }),
  };
  const provider = {
    isConfigured: () => true,
    generate: jest.fn().mockResolvedValue({
      buffer: png,
      mimeType: 'image/png',
      billing: { actualCostUsd: 0.018 },
    }),
  };
  Object.assign(ctl, { files, provider });
  return { usage, files, ctl, provider, receipts };
}
describe('scoped media jobs', () => {
  it('rejects unbounded generation and URLs', () => {
    for (const patch of [
      { prompt: '' },
      { id: job.input },
      { input: 'https://example.org' },
      { model: 'new' },
      { seconds: 300 },
      { maxCostUsd: 0.001 },
    ])
      expect(() => mediaPlan({ ...job, ...patch })).toThrow();
    for (const name of ['seedance-flash', 'seedance-fast']) {
      const { settings, model, ceiling } = mediaPlan({ ...job, model: name });
      const roles = seedanceReferenceRoles(model, settings, ['image']);
      expect(roles).toEqual(['first_frame']);
      expect(seedanceVideoParameters(model, settings, roles)).toMatchObject({
        duration: 4,
        generate_audio: false,
        resolution: '480p',
      });
      expect(ceiling).toBeLessThan(0.5);
    }
  });
  it.each(['seedream-flash', 'seedream-5.5'])(
    'renders a prompt with %s without fetching or inventing a reference',
    async (model) => {
      const { ctl, files, provider, usage, receipts } = fixture();
      const text = { id: job.id, model, prompt: job.prompt, maxCostUsd: 0.1 };
      expect(() => mediaPlan({ ...text, model: 'seedance-fast' })).toThrow();
      expect(() => mediaPlan({ ...text, model: 'seedance-flash' })).toThrow();
      expect(() => mediaPlan({ ...text, input: null })).toThrow();
      expect(() => mediaPlan({ ...text, maxCostUsd: 0.001 })).toThrow();
      await ctl.start(req, text);
      await new Promise((resolve) => setImmediate(resolve));
      expect((await ctl.start(req, text)).data.status).toBe('ready');
      expect(files.source).not.toHaveBeenCalled();
      expect(provider.generate).toHaveBeenCalledWith(
        expect.objectContaining({
          operation: 'generate',
          inputs: [],
          prompt: job.prompt,
        }),
      );
      expect(files.keep).toHaveBeenCalledTimes(1);
      expect(usage.authorizeCapability).toHaveBeenCalledTimes(1);
      expect(usage.settleCapability).toHaveBeenCalledTimes(1);
      expect(JSON.stringify([...receipts.values()])).not.toContain(job.prompt);
      await expect(
        ctl.start(req, { ...text, input: job.input }),
      ).rejects.toThrow('already used');
    },
  );
  it('bounds references, frames, sound and repaint masks', () => {
    const ref = (n: number) => 'abc12345-a0aa-4222-8bcc-00000000010' + n;
    const { input: _, ...open } = job;
    const still = { ...open, model: 'seedream-5.5', maxCostUsd: 1 };
    const edit = { ...open, model: 'gpt-image-sunburst', maxCostUsd: 1 };
    const clip = { ...open, maxCostUsd: 3 };
    expect(
      mediaPlan({
        ...still,
        inputs: [ref(1), ref(2), ref(3)],
        settings: { aspectRatio: '16:9', size: '2K' },
      }),
    ).toMatchObject({
      inputs: [ref(1), ref(2), ref(3)],
      settings: { aspectRatio: '16:9', imageSize: '2K' },
    });
    expect(
      mediaPlan({
        ...edit,
        inputs: [ref(1)],
        mask: ref(2),
        settings: { aspectRatio: '16:9' },
      }).settings.aspectRatio,
    ).toBe('3:2');
    const talking = mediaPlan({
      ...clip,
      inputs: [ref(1), ref(2)],
      settings: { seconds: 5, audio: true, frames: 'first_last' },
    });
    expect(
      seedanceReferenceRoles(talking.model, talking.settings, [
        'image',
        'image',
      ]),
    ).toEqual(['first_frame', 'last_frame']);
    expect(talking.settings).toMatchObject({
      durationSeconds: 5,
      generateAudio: true,
    });
    for (const bad of [
      { ...still, inputs: [ref(1), ref(1)] },
      { ...still, inputs: [job.id] },
      { ...still, inputs: Array.from({ length: 9 }, (_, i) => ref(i)) },
      { ...still, input: ref(1), inputs: [ref(2)] },
      { ...still, inputs: [ref(1)], mask: ref(2) },
      { ...still, settings: { seconds: 5 } },
      { ...edit, mask: ref(2) },
      { ...clip, inputs: [ref(1)], settings: { seconds: 60 } },
      { ...clip, inputs: [ref(1)], settings: { size: '2K' } },
      { ...clip, inputs: [ref(1)], settings: { frames: 'first_last' } },
      { ...clip, inputs: [ref(1)], settings: { url: 'x' } },
    ])
      expect(() => mediaPlan(bad)).toThrow();
  });
  it('sends every reference in order with its mask to the image editor', async () => {
    const { ctl, files, usage } = fixture();
    const generate = jest.fn().mockResolvedValue({
      buffer: png,
      mimeType: 'image/png',
      billing: { actualCostUsd: 0.05 },
    });
    Object.assign(ctl, { openai: { generate } });
    const before = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'test';
    try {
      const inputs = [job.input, 'abc12345-a0aa-4222-8bcc-000000000003'];
      await ctl.start(req, {
        id: job.id,
        model: 'gpt-image-flare',
        inputs,
        mask: 'abc12345-a0aa-4222-8bcc-000000000004',
        prompt: job.prompt,
        maxCostUsd: 1,
      });
      await new Promise((r) => setImmediate(r));
      expect(files.source).toHaveBeenCalledTimes(3);
      const call = generate.mock.calls[0][0];
      expect(call.inputs.map((i: any) => i.itemId)).toEqual(inputs);
      expect(call.mask).toEqual(png);
      expect(usage.settleCapability).toHaveBeenCalledTimes(1);
    } finally {
      if (before === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = before;
    }
  });
  it('checks each scope before reading any image', async () => {
    const { ctl, files } = fixture();
    for (const scope of principal.scopes)
      await expect(
        ctl.start(
          {
            principal: {
              ...principal,
              scopes: principal.scopes.filter((x) => x !== scope),
            },
          } as any,
          job,
        ),
      ).rejects.toThrow('scoped');
    expect(files.source).not.toHaveBeenCalled();
  });
  it('coordinates retries, captures one result and isolates workspaces', async () => {
    const { ctl, provider, usage, receipts } = fixture(),
      body = { ...job, model: 'seedream-flash' };
    await ctl.start(req, body);
    await new Promise((r) => setImmediate(r));
    const { data } = await ctl.start(req, body);
    expect(data.status).toEqual('ready');
    expect(provider.generate).toHaveBeenCalledTimes(1);
    expect(provider.generate.mock.calls[0][0].inputs[0].buffer).toEqual(png);
    expect(usage.settleCapability).toHaveBeenCalledTimes(1);
    expect(usage.settleCapability.mock.calls[0][0].actualCostUsd).toBe(0.018);
    expect(JSON.stringify([...receipts.values()])).not.toContain(job.prompt);
    await expect(
      ctl.start(req, { ...body, prompt: 'new prompt' }),
    ).rejects.toThrow('already used');
    await expect(
      ctl.status(
        { principal: { ...principal, workspaceId: 'other' } } as any,
        job.id,
      ),
    ).rejects.toThrow();
  });
  it('fails closed on provider errors and releases the reservation', async () => {
    const { ctl, provider, usage, files } = fixture();
    provider.generate.mockRejectedValueOnce(
      new Error('private provider error'),
    );
    await ctl.start(req, job);
    await new Promise((r) => setImmediate(r));
    expect((await ctl.status(req, job.id)).data.status).toEqual('failed');
    expect(usage.releaseCapability).toHaveBeenCalledWith('hold');
    expect(files.keep).not.toHaveBeenCalled();
  });
  it('requires an exact readback and meters provider audio', () => {
    const usage = {
      input_tokens: 100,
      output_tokens: 75,
      output_token_details: { audio_tokens: 60 },
    };
    const pcm = Buffer.alloc(9600);
    const pro = validateSpeech(
      'Hello',
      'Hello.',
      usage,
      pcm,
      'gpt-realtime-2.1',
    );
    expect(pro.cost).toBeCloseTo((100 * 4 + 15 * 24 + 60 * 64) / 1e6, 10);
    expect(() =>
      validateSpeech(
        'Hello',
        'Hello',
        { ...usage, input_token_details: { cached_tokens: 101 } },
        pcm,
      ),
    ).toThrow();
    expect(() =>
      validateSpeech(
        'Hello',
        'Hello',
        { ...usage, output_tokens: 5000 },
        pcm,
        'gpt-realtime-2.1',
      ),
    ).toThrow();
    expect(
      validateSpeech('Hi, there!', 'Hi there.', usage, pcm).audio.toString(
        'ascii',
        0,
        4,
      ),
    ).toBe('RIFF');
    expect(() => validateSpeech('Try it', 'Try it now', usage, pcm)).toThrow();
    expect(() => validateSpeech('Try it', 'Try it', {}, pcm)).toThrow();
  });
});

describe('any catalog model', () => {
  const names = ['OPENAI_API_KEY', 'GOOGLE_API_KEY', 'KLING_ACCESS_KEY', 'KLING_SECRET_KEY'] as const;
  const before = names.map((name) => process.env[name]);
  beforeAll(() => names.forEach((name) => (process.env[name] = 'test')));
  afterAll(() =>
    names.forEach((name, i) => {
      if (before[i] === undefined) delete process.env[name];
      else process.env[name] = before[i];
    }),
  );
  const ref = (n: number) => 'abc12345-a0aa-4222-8bcc-00000000020' + n;
  const base = { id: job.id, prompt: 'Waves', maxCostUsd: 20 };
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200)]);

  it('checks settings and references against the model itself', () => {
    expect(mediaPlan({ ...base, model: 'kling-v3', settings: { seconds: 10, audio: true, resolution: '720p' } })).toMatchObject({
      settings: { durationSeconds: 10, nativeAudio: true, resolution: '720p', aspectRatio: '16:9' },
      capability: 'video_generation',
      // 10 seconds at $0.126, with room for rounding.
      ceiling: 1.45,
    });
    expect(mediaPlan({ ...base, model: 'gemini-3.1-flash-image', inputs: [ref(1)], settings: { imageSize: '4K' } }).ceiling).toBeCloseTo(0.067 * 2.25);
    expect(mediaPlan({ ...base, model: 'lyria-3-clip-preview' }).capability).toBe('music_generation');
    for (const [bad, reason] of [
      [{ model: 'nope' }, 'no media model'],
      [{ model: 'kling-v3', settings: { seconds: 7 } }, 'durationSeconds'],
      [{ model: 'kling-v3', settings: { fps: 60 } }, 'fps'],
      [{ model: 'kling-v3', inputs: [ref(1), ref(2), ref(3)] }, 'up to 2 images'],
      [{ model: 'gpt-realtime-2.1-mini', input: ref(1) }, 'does not take images'],
      [{ model: 'gpt-realtime-2.1-mini', settings: { format: 'opus' } }, 'mp3 or wav'],
      [{ model: 'gpt-realtime-2.1-mini', settings: { instructions: 'Softly' } }, 'instructions'],
      [{ model: 'gemini-3-pro-image', inputs: [ref(1)], mask: ref(2) }, 'mask'],
      [{ model: 'gemini-omni-1.2-flash', maxCostUsd: 1, settings: { durationSeconds: 10, resolution: '4k' } }, 'above maxCostUsd'],
    ] as const)
      expect(() => mediaPlan({ ...base, ...bad })).toThrow(reason);
  });

  it('still takes jobs that name a stopped model', () => {
    expect(mediaPlan({ ...base, model: 'gpt-4o-mini-tts', settings: { voice: 'onyx', instructions: 'Softly' } })).toMatchObject({
      model: { modelId: 'gpt-realtime-2.1-mini' }, settings: { voice: 'cedar', style: 'Softly', format: 'mp3' },
    });
    expect(mediaPlan({ ...base, model: 'sora-2', settings: { seconds: 8 } })).toMatchObject({
      model: { modelId: 'gemini-omni-1.2-flash' }, settings: { durationSeconds: 8 },
    });
  });

  it('charges the catalog price when a provider reports none, and stores audio as audio', async () => {
    const { ctl, usage, files } = fixture();
    const generate = jest.fn().mockResolvedValue({ buffer: mp3, mimeType: 'audio/mpeg' });
    Object.assign(ctl, { google: { generate } });
    await ctl.start(req, { ...base, model: 'lyria-3-clip-preview' });
    await new Promise((r) => setImmediate(r));
    expect((await ctl.status(req, job.id)).data.status).toBe('ready');
    expect(files.keep.mock.calls[0][2]).toMatchObject({ mimetype: 'audio/mpeg' });
    expect(usage.settleCapability.mock.calls[0][0]).toMatchObject({ capability: 'music_generation', actualCostUsd: 0.04 });
    // The job itself reports the published price.
    const rate = publishedRates().media.find((item) => item.modelId === 'lyria-3-clip-preview')!;
    expect((await ctl.status(req, job.id)).data.actualCostUsd).toBe(rate.price);
  });

  it('says why a job failed without repeating the provider', async () => {
    for (const [message, code] of [
      ['Rejected by safety system for account acct_123', 'declined'],
      ['quota of org-123 is used up', 'provider_error'],
    ]) {
      const { ctl, usage } = fixture();
      Object.assign(ctl, { kling: { generate: jest.fn().mockRejectedValue(new Error(message)) } });
      await ctl.start(req, { ...base, model: 'kling-v3' });
      await new Promise((r) => setImmediate(r));
      const { data } = await ctl.status(req, job.id);
      expect(data).toMatchObject({ status: 'failed', error: { code } });
      expect(JSON.stringify(data)).not.toMatch(/acct_|org-/);
      expect(usage.settleCapability).not.toHaveBeenCalled();
    }
  });
});

describe('media progress', () => {
  it('moves forward, slows after the usual time and never finishes by itself', () => {
    const at = (ms: number) => jobProgress(1000, 20_000, 1000 + ms).fraction;
    expect(at(0)).toBe(0);
    expect(at(10_000)).toBeCloseTo(0.425);
    const steps = [0, 5, 10, 20, 30, 60, 600].map((s) => at(s * 1000));
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    expect(at(3_600_000)).toBeLessThan(0.99);
    expect(jobProgress(1000, 20_000, 0).fraction).toBe(0);
  });
  it('learns the usual time from finished jobs', () => {
    const times = new UsualTimes();
    times.add('a', 5000);
    times.add('a', 90_000);
    expect(times.of('a', 12_000)).toBe(12_000);
    times.add('a', 7000);
    expect(times.of('a', 12_000)).toBe(7000);
    expect(times.of('b', 12_000)).toBe(12_000);
    const video = mediaPlan({ ...job, settings: { seconds: 8 }, maxCostUsd: 5 });
    expect(firstGuess(video)).toBeGreaterThan(firstGuess(mediaPlan(job)));
  });
  it('reports progress while working and not after', async () => {
    const { ctl } = fixture();
    const started = await ctl.start(req, job);
    expect(started.data.progress).toMatchObject({
      estimated: true,
      expectedMs: expect.any(Number),
    });
    await new Promise((done) => setTimeout(done, 20));
    expect((await ctl.status(req, job.id)).data).not.toHaveProperty('progress');
  });
});
