import { safeFetch } from '~/utils/safe-fetch';
import { getMediaModel } from '../media-model.registry';
import { BytePlusMediaProvider } from './byteplus-media.provider';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));

const API = 'https://ark.ap-southeast.bytepluses.com/api/v3';
const TASKS = `${API}/contents/generations/tasks`;
const OUTPUT_URL = 'https://media.example.com/generated.mp4';
const VIDEO_BYTES = Buffer.from('video bytes');
const FULL = getMediaModel('byteplus', 'dreamina-seedance-2-5-260628');
const FLASH = getMediaModel('byteplus', 'dreamina-seedance-2-5-flash-261115');
const fetchMock = jest.mocked(safeFetch);

function taskResult(fields: Record<string, unknown> = {}) {
  fetchMock
    .mockResolvedValueOnce(Response.json({ id: 'task-1' }))
    .mockResolvedValueOnce(
      Response.json({
        status: 'succeeded',
        content: { video_url: OUTPUT_URL },
        framespersecond: 24,
        generate_audio: false,
        usage: { completion_tokens: 100_000, total_tokens: 100_000 },
        ...fields,
      }),
    )
    .mockResolvedValueOnce(new Response(VIDEO_BYTES));
}

function submittedBody() {
  return JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
}

function reference(
  kind: 'image' | 'video' | 'audio',
  name: string,
  mimeType: string,
) {
  return {
    kind,
    name,
    mimeType,
    itemId: name,
    url: `https://library.example.com/${name}?signed=1`,
  };
}

describe('BytePlus media generation', () => {
  const provider = new BytePlusMediaProvider();

  beforeEach(() => {
    fetchMock.mockReset();
    jest.replaceProperty(process, 'env', {
      ...process.env,
      ARK_API_KEY: '',
      BYTEPLUS_ARK_API_KEY: 'test-key',
      BYTEPLUS_ARK_API_BASE_URL: API,
      BYTEPLUS_MEDIA_PRICE_USD_JSON: '',
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('requests Seedream 5.5 at UHD with PNG transparency and settles at the returned dimensions', async () => {
    const model = getMediaModel('byteplus', 'dola-seedream-5-5-261028');
    const image = reference('image', 'reference.png', 'image/png');
    const bytes = Buffer.from('returned image bytes');
    fetchMock.mockResolvedValueOnce(
      Response.json({
        data: [
          {
            b64_json: bytes.toString('base64'),
            size: '2048x2048',
            output_format: 'png',
            background: 'transparent',
          },
        ],
      }),
    );

    const output = await provider.generate({
      model,
      prompt: 'A single flower.',
      operation: 'transform',
      inputs: [image],
      settings: {
        imageSize: '4K',
        aspectRatio: '1:1',
        background: 'transparent',
      },
    });

    expect(submittedBody()).toMatchObject({
      model: model.modelId,
      prompt: 'A single flower.',
      size: '3840x2160',
      image: [image.url],
      output_format: 'png',
      background: 'transparent',
      response_format: 'b64_json',
    });
    expect(output.buffer).toEqual(bytes);
    expect(output.mimeType).toBe('image/png');
    expect(output.billing?.actualCostUsd).toBeCloseTo(0.043);
    expect(output.billing?.source).toBe('provider_usage');
  });

  it.each([
    ['dola-seedream-5-0-flash-260915', 'png', 0.018],
    ['seedream-4-5-251128', undefined, 0.04],
  ])(
    'uses the supported format and aspect ratio for %s',
    async (modelId, format, cost) => {
      const model = getMediaModel('byteplus', modelId);
      fetchMock.mockResolvedValueOnce(
        Response.json({ data: [{ b64_json: 'YWJj' }] }),
      );
      const output = await provider.generate({
        model,
        prompt: 'A single flower.',
        operation: 'generate',
        inputs: [],
        settings: { imageSize: '2K', aspectRatio: '16:9' },
      });

      expect(submittedBody()).toMatchObject({
        model: modelId,
        prompt: 'A single flower.\nUse a 16:9 aspect ratio.',
        size: '2K',
      });
      expect(submittedBody().output_format).toBe(format);
      expect(output.mimeType).toBe(format ? 'image/png' : 'image/jpeg');
      expect(output.billing?.actualCostUsd).toBeCloseTo(cost);
    },
  );

  it('submits text and explicit Flash settings, then downloads and bills for the result', async () => {
    taskResult();
    const onProgress = jest.fn();
    const output = await provider.generate({
      model: FLASH,
      operation: 'generate',
      prompt: 'A paper boat drifts along a stream.',
      settings: {
        resolution: '480p',
        durationSeconds: '8',
        aspectRatio: '9:16',
        generateAudio: false,
      },
      inputs: [],
      onProgress,
    });

    expect(fetchMock.mock.calls[0][0]).toBe(TASKS);
    expect(submittedBody()).toEqual({
      model: FLASH.modelId,
      content: [{ type: 'text', text: 'A paper boat drifts along a stream.' }],
      resolution: '480p',
      duration: 8,
      ratio: '9:16',
      generate_audio: false,
      output_format: 'mp4',
    });
    expect(fetchMock.mock.calls[1][0]).toBe(`${TASKS}/task-1`);
    expect(fetchMock.mock.calls[2][0]).toBe(OUTPUT_URL);
    expect(onProgress.mock.calls).toEqual([
      [8, 'task-1'],
      [95, 'task-1'],
    ]);
    expect(output.buffer).toEqual(VIDEO_BYTES);
    expect(output).toMatchObject({
      providerOperationId: 'task-1',
      mimeType: 'video/mp4',
      metadata: { fps: 24, audio: false },
    });
    expect(output.billing?.actualCostUsd).toBeCloseTo(0.7);
    expect(output.billing).toMatchObject({
      quantity: 100_000,
      source: 'provider_usage',
    });
  });

  it('preserves the selected frame order and uses the required adaptive ratio for Seedance 2.5', async () => {
    taskResult();
    const first = reference('image', 'first.png', 'image/png');
    const last = reference('image', 'last.jpg', 'image/jpeg');
    await provider.generate({
      model: FULL,
      operation: 'transform',
      prompt: 'Reveal the second frame.',
      settings: { referenceMode: 'first_last', aspectRatio: '9:16' },
      inputs: [first, last],
    });

    expect(submittedBody()).toMatchObject({
      ratio: 'adaptive',
      content: [
        { type: 'text' },
        {
          type: 'image_url',
          role: 'first_frame',
          image_url: { url: first.url },
        },
        { type: 'image_url', role: 'last_frame', image_url: { url: last.url } },
      ],
    });
  });

  it('sends signed multimodal references and settles at the resolution-specific video input rate', async () => {
    taskResult({ resolution: '4k' });
    const image = reference('image', 'subject.png', 'image/png');
    const video = reference('video', 'motion.mp4', 'video/mp4');
    const audio = reference('audio', 'sound.wav', 'audio/wav');
    const output = await provider.generate({
      model: FULL,
      operation: 'transform',
      prompt: 'Use the subject, motion and sound references.',
      settings: { resolution: '4k' },
      inputs: [image, video, audio],
    });
    expect(submittedBody()).toMatchObject({
      omni_reference_task_type: 'reference',
      content: [
        { type: 'text' },
        {
          type: 'image_url',
          role: 'reference_image',
          image_url: { url: image.url },
        },
        {
          type: 'video_url',
          role: 'reference_video',
          video_url: { url: video.url },
        },
        {
          type: 'audio_url',
          role: 'reference_audio',
          audio_url: { url: audio.url },
        },
      ],
    });
    expect(output.billing?.actualCostUsd).toBeCloseTo(0.29);
  });

  it('stops polling an expired provider task', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: 'task-1' }))
      .mockResolvedValueOnce(Response.json({ status: 'expired' }));
    const onProgress = jest.fn();
    await expect(
      provider.generate({
        model: FLASH,
        operation: 'generate',
        prompt: 'A paper boat.',
        inputs: [],
        settings: {},
        onProgress,
      }),
    ).rejects.toThrow('Seedance generation expired.');
    expect(onProgress).toHaveBeenCalledWith(8, 'task-1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('avoids using the full authorization as a charge if a reference job lacks usage', async () => {
    taskResult({ usage: null });
    await expect(
      provider.generate({
        model: FULL,
        operation: 'transform',
        prompt: 'Make a new clip.',
        settings: {},
        inputs: [reference('video', 'motion.mp4', 'video/mp4')],
      }),
    ).rejects.toThrow(
      'ModelArk returned no usage for this video reference job.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
