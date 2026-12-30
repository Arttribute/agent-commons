import { agentCall, callOwner } from './agent-call';
import { callRequest } from './call-request';

const service = {
  principalId: 'commons',
  principalType: 'service' as const,
  scopes: ['agents:run', 'agents:read'],
};
const transport = { sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1', channel: 4 };
const agent = {
  name: 'Nova',
  ownerUserId: 'user1',
  owner: 'past',
  instructions: 'Speak Swahili',
  ttsVoice: 'cedar',
};

it('uses the effective owner and keeps personal calls outside project scopes', () => {
  const p = callOwner(service, 'user1');
  expect(p.principalId).toBe('user1');
  expect(p.projectId).not.toBe(callOwner(service, 'user2').projectId);
  expect(() => callOwner(undefined, 'user1')).toThrow();
  expect(() =>
    callOwner({ ...service, principalType: 'user' }, 'user1'),
  ).toThrow();
  expect(() => callOwner({ ...service, scopes: [] }, 'user1')).toThrow();
  expect(() => callOwner(service, 'commons')).toThrow();
  expect(() =>
    callOwner({ ...service, projectId: 'project' }, 'user1'),
  ).toThrow();
  expect(() =>
    callOwner({ ...service, scopes: ['agents:read'] }, 'user1'),
  ).toThrow();
  expect(() => agentCall('past', agent, transport)).toThrow();
});

it('gives Commons Copilot a relaxed male default and respects saved preferences', () => {
  const copilot = { ...agent, isDefault: true, isSystemManaged: true };
  const auto = agentCall('user1', { ...copilot, ttsVoice: null }, transport);
  expect(auto.voice).toBe('meridian');
  expect(auto.instructions).toContain('relaxed');
  expect(agentCall('user1', copilot, transport).voice).toBe('cedar');
  expect(
    agentCall('user1', { ...agent, ttsVoice: null }, transport).voice,
  ).toBe('marin');
  const external = agentCall(
    'user1',
    { ...agent, ttsProvider: 'elevenlabs', ttsVoice: 'V01ceId' },
    transport,
  );
  expect(callRequest.parse(external).voice).toBe('elevenlabs:V01ceId');
  expect(() =>
    callRequest.parse({ ...external, voice: 'elevenlabs:../path' }),
  ).toThrow();
  expect(() =>
    agentCall('user1', agent, { ...transport, voice: 'coral' }),
  ).toThrow();
});

it('uses stored persona, real time voice and bounded recent text only', () => {
  const history = [{ role: 'user', text: 'hello' }];
  const parsed = callRequest.parse(
    agentCall('user1', agent, { ...transport, history }),
  );
  expect(parsed.instructions).toContain('Speak Swahili');
  expect(parsed.voice).toBe('cedar');
  expect(parsed.history).toEqual(history);
  expect(parsed.watch?.agent?.[0].name).toBe('expression');
  expect(parsed.handoff).toBeUndefined();
  expect(
    agentCall('user1', { ...agent, isSystemManaged: true }, transport)
      .instructions,
  ).not.toContain('Speak Swahili');
  for (const item of [
    { instructions: 'override' },
    { agentId: 'other' },
    { seconds: 3600 },
    { history: Array(11).fill(history[0]) },
  ])
    expect(() =>
      agentCall('user1', agent, { ...transport, ...item }),
    ).toThrow();
});
