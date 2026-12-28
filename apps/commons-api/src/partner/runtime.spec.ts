import {
  probabilities,
  decisionUsage,
  decisionCost,
  fastSpeechCost,
  requireProject,
  RuntimeController,
} from './runtime.controller';
import { PassThrough } from 'node:stream';
import * as reading from './read-aloud';
const principal = {
  principalId: 'owner',
  projectId: 'p',
  workspaceId: 'w',
  authMethod: 'gateway',
  scopes: ['runtime:decisions'],
};
describe('project runtime', () => {
  it('settles short Decisions requests using provider counts, including cache hits and writes', () => {
    const u = decisionUsage({
      usage: {
        input_tokens: 1000,
        input_tokens_details: { cached_tokens: 500, cache_write_tokens: 200 },
      },
    });
    expect(decisionCost(u, 0.1)).toBeCloseTo(0.00006, 10);
    expect(() => decisionUsage({})).toThrow();
    expect(() =>
      decisionUsage({
        usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 2 } },
      }),
    ).toThrow();
  });
  it('does not bill the reservation ceiling or retain prompts', async () => {
    const before = process.env.OPENAI_API_KEY;
    const usage = {
      authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'r' }),
      settleCapability: jest.fn(),
      releaseCapability: jest.fn(),
    };
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            usage: { input_tokens: 50 },
            answers: [{ name: 'risk', probability: 0.1 }],
          }),
        ),
      )
      .mockResolvedValueOnce(new Response('{}'));
    try {
      process.env.OPENAI_API_KEY = 'test';
      const svc = new RuntimeController(usage as any);
      const req = { principal } as any,
        res = { setHeader: jest.fn() } as any;
      const body = {
        input: 'private text',
        questions: [{ name: 'risk', instructions: 'classify' }],
      };
      await svc.decide(req, body, res);
      expect(usage.settleCapability.mock.calls[0][0].actualCostUsd).toBeCloseTo(
        0.000005,
        10,
      );
      expect(JSON.stringify(usage.settleCapability.mock.calls)).not.toContain(
        body.input,
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'x-commons-runtime-units',
        '50',
      );
      await expect(svc.decide(req, body, res)).rejects.toThrow(
        'Runtime unavailable',
      );
      expect(usage.releaseCapability).toHaveBeenCalledWith('r');
      expect(usage.settleCapability).toHaveBeenCalledTimes(1);
    } finally {
      fetchMock.mockRestore();
      if (before === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = before;
    }
  });
  it('streams a fast voice and charges for its length', async () => {
    const before = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'test';
    const usage = {
      authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'r' }),
      settleCapability: jest.fn(),
      releaseCapability: jest.fn(),
    };
    const reader = jest
      .spyOn(reading, 'readAsSpoken')
      .mockResolvedValue(new PassThrough().end(Buffer.alloc(4800)) as PassThrough);
    try {
      const svc = new RuntimeController(usage as any);
      const req = {
        principal: { ...principal, scopes: ['runtime:speech'] },
      } as any;
      const res = { setHeader: jest.fn(), once: jest.fn() } as any;
      const text = 'Hello there!';
      const file = await svc.speak(
        req,
        { text, voice: 'fast-marin', style: 'Warm.', format: 'pcm' },
        res,
      );
      expect(file.options.type).toBe('audio/pcm');
      expect(reader.mock.calls[0][0]).toMatchObject({ text, voice: 'marin', style: 'Warm.' });
      expect(usage.settleCapability.mock.calls[0][0].actualCostUsd).toBeCloseTo(
        fastSpeechCost(text.length),
        10,
      );
      expect(JSON.stringify(usage.settleCapability.mock.calls)).not.toContain(
        text,
      );
      expect(fastSpeechCost(600)).toBeLessThan(0.02);
      for (const body of [
        { text, voice: 'premium-marin', style: 'Warm.' },
        { text, voice: 'fast-marin', format: 'exe' },
        { text, voice: 'studio-marin', format: 'mp3' },
        { text: 'a'.repeat(601), voice: 'premium-marin' },
        { text: 'a'.repeat(1201), voice: 'fast-marin' },
      ])
        await expect(svc.speak(req, body, res)).rejects.toThrow('voice alias');
      await expect(
        svc.speak(req, { text, voice: 'fast-nobody' }, res),
      ).rejects.toThrow('unavailable for this project');
    } finally {
      reader.mockRestore();
      if (before === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = before;
    }
  });
  it('streams a premium voice and settles what it really used', async () => {
    const before = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'test';
    const usage = {
      authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'r' }),
      settleCapability: jest.fn(),
      releaseCapability: jest.fn(),
    };
    let finish: (usage: unknown, bytes: number) => void = () => {};
    const reader = jest.spyOn(reading, 'readAsSpoken').mockImplementation(async (input) => {
      finish = input.onUsage!;
      return new PassThrough().end(Buffer.alloc(4800)) as PassThrough;
    });
    try {
      const svc = new RuntimeController(usage as any);
      const req = { principal: { ...principal, scopes: ['runtime:speech'] } } as any;
      const res = { setHeader: jest.fn(), once: jest.fn() } as any;
      const file = await svc.speak(req, { text: 'Hello there!', voice: 'premium-marin', format: 'pcm' }, res);
      expect(file.options.type).toBe('audio/pcm');
      expect(reader.mock.calls[0][0]).toMatchObject({ voice: 'marin', model: 'gpt-realtime-2.1', exact: true });
      // The sound is on its way before the bill is known.
      expect(usage.settleCapability).not.toHaveBeenCalled();
      finish({ input_tokens: 100, output_tokens: 40, output_token_details: { audio_tokens: 30 } }, 72_000);
      await new Promise(setImmediate);
      expect(usage.settleCapability).toHaveBeenCalledTimes(1);
      expect(usage.settleCapability.mock.calls[0][0].actualCostUsd).toBeCloseTo(0.00256, 8);

      reader.mockRejectedValueOnce(new Error('busy'));
      await expect(svc.speak(req, { text: 'Hello there!', voice: 'premium-marin', format: 'mp3' }, res)).rejects.toThrow('Runtime unavailable');
      expect(usage.releaseCapability).toHaveBeenCalledWith('r');
      expect(usage.settleCapability).toHaveBeenCalledTimes(1);
    } finally {
      reader.mockRestore();
      if (before === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = before;
    }
  });
  it('requires the exact signed project scope', () => {
    expect(
      requireProject({ principal } as any, 'runtime:decisions').projectId,
    ).toBe('p');
    for (const change of [
      { authMethod: 'identity_token' },
      { projectId: null },
      { scopes: ['agents:run'] },
    ])
      expect(() =>
        requireProject(
          { principal: { ...principal, ...change } } as any,
          'runtime:decisions',
        ),
      ).toThrow();
  });
  it('rejects missing, duplicate or invalid model scores', () => {
    const a = { name: 'safety', probability: 0.01 };
    expect(probabilities({ answers: [a] }, ['safety'])).toEqual({
      safety: 0.01,
    });
    for (const answers of [
      [a, a],
      [{ ...a, probability: 2 }],
      [],
      [{ ...a, name: 'wrong' }],
    ])
      expect(() => probabilities({ answers }, ['safety'])).toThrow();
  });
  it('rejects duplicate predicates and user-supplied models before billing', async () => {
    const svc = new RuntimeController({} as any);
    const q = { name: 'a', instructions: 'classify' };
    for (const body of [
      { questions: [q, q], input: 'hi' },
      { questions: [q], input: 'hi', model: 'xx' },
    ])
      await expect(
        svc.decide({ principal } as any, body, {} as any),
      ).rejects.toThrow('Supply text');
  });
});
