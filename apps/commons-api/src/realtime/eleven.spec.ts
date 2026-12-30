import { randomUUID } from 'node:crypto';
import { elevenVoices } from '~/audio/eleven-voices';
import { RealtimeService } from './realtime.service';

jest.mock('~/agent/agent.service', () => ({ AgentService: class {} }));

const user = {
  principalId: 'alice',
  projectId: 'commons-live:alice',
  principalType: 'user' as const,
  authMethod: 'gateway' as const,
  scopes: ['agents:run', 'agents:read'],
};
const project = {
  ...user,
  projectId: 'example',
  scopes: ['runtime:realtime', 'runtime:speech'],
};
const voice = 'abcDEFG1234';
const offer = { sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1', channel: 2 };
const request = {
  ...offer,
  instructions: 'Hello',
  voice: 'elevenlabs:' + voice,
};
const original = process.env;
const fetchBefore = global.fetch;
const provider = jest.fn();

beforeAll(() => {
  process.env = {
    ...original,
    OPENAI_API_KEY: 'test',
    ELEVENLABS_API_KEY: 'test',
    ELEVENLABS_TTS_COST_USD_PER_1K_CHARACTERS: '0.10',
  };
  global.fetch = provider.mockImplementation(async (url: string) => {
    if (url.includes('/v2/voices'))
      return Response.json({
        voices: [
          {
            voice_id: voice,
            name: 'Example',
            category: 'premade',
            samples: ['private'],
          },
          { voice_id: 'another', name: 'Do not expose', category: 'cloned' },
        ],
      });
    if (url.includes('/text-to-speech/'))
      return new Response(new Uint8Array([12, 34]), {
        headers: { 'content-type': 'audio/pcm' },
      });
    return Response.json({
      session: { id: randomUUID() },
      transport: { sdp: 'answer' },
    });
  });
});
afterAll(() => {
  process.env = original;
  global.fetch = fetchBefore;
});

function fixture() {
  let row: any;
  const usage = {
    authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'hold' }),
    settleCapability: jest.fn().mockResolvedValue(undefined),
    releaseCapability: jest.fn().mockResolvedValue(undefined),
  };
  const service = new RealtimeService(
    {
      execute: async () => (row ? [row] : []),
    } as any,
    usage as any,
    {
      getAgent: async () => ({
        ownerUserId: 'alice',
        name: 'Iris',
        ttsProvider: 'elevenlabs',
        ttsVoice: voice,
      }),
    } as any,
  );
  jest.spyOn(service as any, 'follow').mockImplementation((current) => {
    row = current;
  });
  return { service, usage, row: () => row };
}

it('lists premade voices only and plays exactly the selected voice with separate metering', async () => {
  const { service, usage, row } = fixture();
  expect(await elevenVoices('xam')).toEqual([
    { id: voice, name: 'Example', provider: 'elevenlabs' },
  ]);
  const ticket = await service.startForAgent(user, 'iris', {
    ...offer,
    chat: {},
  });
  expect(ticket.speech).toEqual({
    provider: 'elevenlabs',
    voice,
    format: 'pcm_24000',
  });
  expect(provider.mock.calls.at(-1)![1].body).not.toContain(voice);
  expect(row().config.elevenVoice).toEqual(voice);
  const signal = new AbortController().signal;
  await expect(
    service.speech({ ...user, principalId: 'bob' }, ticket.id, 'Hi', signal),
  ).rejects.toThrow('Call not found');
  const audio = await service.speech(user, ticket.id, 'Hi', signal);
  expect((await audio.getReader().read()).value).toEqual(
    new Uint8Array([12, 34]),
  );
  expect(provider.mock.calls.at(-1)![0]).toContain(
    '/' + voice + '/stream?output_format=pcm_24000',
  );
  expect(usage.authorizeCapability.mock.calls[0][0].capability).toBe(
    'realtime',
  );
  expect(usage.settleCapability.mock.calls[0][0]).toMatchObject({
    capability: 'text_to_speech',
    actualCostUsd: 0.0002,
    agentId: 'iris',
    reservationId: 'hold',
  });
  row().status = 'ended';
  await expect(service.speech(user, ticket.id, 'Hi', signal)).rejects.toThrow(
    'ended',
  );
  expect(usage.authorizeCapability).toHaveBeenCalledTimes(2);
});

it('requires the speech grant, disallows arbitrary voices and releases failed synthesis holds', async () => {
  const { service, usage } = fixture();
  await expect(
    service.start({ ...project, scopes: ['runtime:realtime'] }, request),
  ).rejects.toThrow('runtime:speech');
  await expect(
    service.start(project, { ...request, voice: 'elevenlabs:another' }),
  ).rejects.toThrow('available');
  expect(usage.authorizeCapability).not.toHaveBeenCalled();
  const ticket = await service.start(project, request);
  provider.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(
    service.speech(project, ticket.id, 'Hi', new AbortController().signal),
  ).rejects.toThrow('unavailable');
  expect(usage.releaseCapability).toHaveBeenCalledWith('hold');
  expect(usage.settleCapability).not.toHaveBeenCalled();
});
