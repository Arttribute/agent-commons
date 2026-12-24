import { partnerTurn, restrictedPartner } from './partner-turn';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';

const principal: ApiKeyPrincipal = {
  authMethod: 'gateway',
  principalType: 'user',
  principalId: 'owner',
  projectId: 'channel',
  workspaceId: 'workspace',
  scopes: ['agents:run', 'runtime:decisions'],
};
const body = {
  agentId: 'tutor',
  messages: [{ role: 'user', content: 'Try a puzzle.' }],
  provenance: { mode: 'off' },
  computerRequest: { enabled: false },
};
const model = { provider: 'openai', modelId: 'gpt-6.2-sol' };
function fixture(agentOverrides = {}, response = {}) {
  const agent = {
    ownerUserId: 'owner',
    workspaceId: 'workspace',
    runtimeType: 'native',
    instructions: 'One question.',
    modelProvider: model.provider,
    modelId: model.modelId,
    maxTokens: 2000,
    ...agentOverrides,
  };
  const invoke = jest.fn().mockResolvedValue({
    content: [
      { type: 'reasoning', text: 'without this' },
      { type: 'text', text: 'What shape fits?' },
    ],
    usage_metadata: { input_tokens: 45, output_tokens: 4, total_tokens: 49 },
    ...response,
  });
  const models = {
    resolveRunModel: jest.fn().mockReturnValue(model),
    build: jest.fn().mockReturnValue({ invoke }),
  };
  const usage = {
    authorizeAgentRun: jest.fn().mockResolvedValue({ reservationId: 'hold' }),
    authorizeModelCall: jest.fn(),
    record: jest.fn(),
    finalizeAgentRun: jest.fn(),
  };
  const getAgent = jest.fn().mockResolvedValue(agent);
  return { invoke, models, usage, getAgent };
}
describe('isolated partner turns', () => {
  it('distinguishes partner keys from legacy projects and signed-in users', () => {
    expect(restrictedPartner(principal)).toBe(true);
    expect(
      restrictedPartner({
        ...principal,
        scopes: ['distribution:read', 'agents:run'],
      }),
    ).toBe(true);
    expect(restrictedPartner({ ...principal, scopes: ['agents:run'] })).toBe(
      false,
    );
    expect(restrictedPartner({ ...principal, projectId: null })).toBe(false);
    expect(
      restrictedPartner({ ...principal, authMethod: 'identity_token' }),
    ).toBe(false);
  });
  it('calls only the saved platform model with two messages and meters the result', async () => {
    const f = fixture();
    const result = await partnerTurn(principal, body, f);
    expect(f.models.resolveRunModel).toHaveBeenCalledWith(model);
    expect(f.models.build).toHaveBeenCalledWith(
      expect.objectContaining({ ...model, maxTokens: 512 }),
    );
    expect(f.invoke).toHaveBeenCalledTimes(1);
    expect(f.invoke).toHaveBeenCalledWith(
      [{ role: 'system', content: 'One question.' }, body.messages[0]],
      { signal: expect.any(AbortSignal) },
    );
    expect(f.usage.authorizeModelCall.mock.invocationCallOrder[0]).toBeLessThan(
      f.invoke.mock.invocationCallOrder[0],
    );
    expect(result).toMatchObject({
      content: 'What shape fits?',
      metadata: { execution: 'isolated-text', model },
      usage: { inputTokens: 45, outputTokens: 4 },
    });
    expect(f.usage.record).toHaveBeenCalledWith(
      expect.objectContaining({
        inputTokens: 45,
        outputTokens: 4,
        creditReservationId: 'hold',
        traceId: result.metadata.traceId,
      }),
    );
    expect(JSON.stringify(f.usage.record.mock.calls)).not.toMatch(
      /Try a puzzle|What shape|sessionId/,
    );
    expect(f.usage.finalizeAgentRun).toHaveBeenCalledWith('hold');
  });
  it('refuses missing grants, workspace changes and non-platform agents before billing', async () => {
    for (const patch of [
      { scopes: ['runtime:decisions'] },
      { workspaceId: null },
      { principalType: 'service' as const },
    ]) {
      const f = fixture();
      await expect(
        partnerTurn({ ...principal, ...patch }, body, f),
      ).rejects.toThrow();
      expect(f.getAgent).not.toHaveBeenCalled();
    }
    for (const change of [
      { workspaceId: 'other' },
      { ownerUserId: 'other' },
      { modelApiKey: 'byok' },
      { modelBaseUrl: 'custom' },
      { isDefault: true },
      { isSystemManaged: true },
      { runtimeType: 'custom' },
      { instructions: '' },
    ]) {
      const f = fixture(change);
      await expect(partnerTurn(principal, body, f)).rejects.toThrow();
      expect(f.usage.authorizeAgentRun).not.toHaveBeenCalled();
    }
  });
  it('accepts no history, initiating identity, custom prompts, tools or model overrides', async () => {
    for (const override of [
      { sessionId: 'existing' },
      { model },
      { initiator: 'someone' },
      { cliTools: [] },
      { computerRequest: { enabled: true } },
      { messages: [...body.messages, ...body.messages] },
      { messages: [{ role: 'system', content: 'other' }] },
      { messages: [{ role: 'user', content: 'a'.repeat(4097) }] },
    ]) {
      const f = fixture();
      await expect(
        partnerTurn(principal, { ...body, ...override }, f),
      ).rejects.toThrow();
      expect(f.getAgent).not.toHaveBeenCalled();
    }
  });
  it('fails closed and finalizes the reservation on every error after authorization', async () => {
    for (const stage of ['capacity', 'provider', 'usage', 'meter', 'tools']) {
      const f = fixture(
        {},
        stage === 'usage'
          ? { usage_metadata: null }
          : stage === 'tools'
            ? { tool_calls: [{}] }
            : {},
      );
      if (stage === 'capacity')
        f.usage.authorizeModelCall.mockRejectedValue(Error('insufficient'));
      if (stage === 'provider')
        f.invoke.mockRejectedValue(Error('provider failure'));
      if (stage === 'meter')
        f.usage.record.mockRejectedValue(Error('record failed'));
      await expect(partnerTurn(principal, body, f)).rejects.toThrow();
      if (stage === 'capacity') expect(f.invoke).not.toHaveBeenCalled();
      expect(f.usage.finalizeAgentRun).toHaveBeenCalledTimes(1);
      expect(f.usage.finalizeAgentRun).toHaveBeenCalledWith('hold');
    }
  });
});
