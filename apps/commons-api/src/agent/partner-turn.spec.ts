import { lastValueFrom, take, toArray } from 'rxjs';
import { isolatedPartner, partnerStream, partnerTurn, restrictedPartner } from './partner-turn';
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
    finalizeAgentRun: jest.fn().mockResolvedValue(undefined),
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
  it('runs whole agents for a key that may also read them', () => {
    expect(isolatedPartner(principal)).toBe(true);
    const full = { ...principal, scopes: ['runtime:chat', 'agents:run', 'agents:read'] };
    expect(isolatedPartner(full)).toBe(false);
    // It is still held to the routes of a runtime key.
    expect(restrictedPartner(full)).toBe(true);
    expect(isolatedPartner({ ...principal, scopes: ['agents:run'] })).toBe(false);
  });
  it('uses the platform default if the agent has no saved model', async () => {
    const f = fixture({ modelId: null, modelProvider: null });
    await partnerTurn(principal, body, f);
    expect(f.models.resolveRunModel).toHaveBeenCalledWith(model);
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
  it('lets the model place expressions and keeps them out of the answer', async () => {
    const f = fixture({}, { content: '[[wow]] A star! [[curious]]Which one?' });
    const result = await partnerTurn(
      principal,
      { ...body, expressions: ['wow', { name: 'curious', when: 'a question' }] },
      f,
    );
    const [system] = f.invoke.mock.calls[0][0];
    expect(system.content).toMatch(/^One question\.\n\nExpressions: /);
    expect(system.content).toContain('curious (a question)');
    expect(result.content).toBe('A star! Which one?');
    expect(result.expressions).toEqual([
      { name: 'wow', at: 0 },
      { name: 'curious', at: 8 },
    ]);
    // Without the option nothing changes, not even text that looks like a mark.
    const plain = await partnerTurn(
      principal,
      body,
      fixture({}, { content: 'See [[wow]].' }),
    );
    expect(plain.content).toBe('See [[wow]].');
    expect(plain).not.toHaveProperty('expressions');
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
  it('looks an agent up again when it has just moved here with its project', async () => {
    const f = fixture();
    const agent = await f.getAgent();
    f.getAgent.mockReset();
    f.getAgent.mockResolvedValueOnce({ ...agent, ownerUserId: 'before', workspaceId: 'before' });
    f.getAgent.mockResolvedValueOnce(agent);
    expect((await partnerTurn(principal, body, f)).content).toBeTruthy();
    expect(f.getAgent).toHaveBeenLastCalledWith({ agentId: body.agentId, fresh: true });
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

describe('streamed partner turns', () => {
  const chunk = (content: any, extra: any = {}): any => ({
    content,
    ...extra,
    concat(next: any) {
      return chunk([this.content, next.content].flat(), {
        usage_metadata: next.usage_metadata ?? this.usage_metadata,
        response_metadata: next.response_metadata ?? this.response_metadata,
      });
    },
  });
  function streaming(chunks: any[], agentOverrides = {}) {
    const f = fixture(agentOverrides);
    const stream = jest.fn().mockImplementation(async (_, { signal }) =>
      (async function* () {
        for (const c of chunks) {
          if (signal.aborted) throw new Error('aborted');
          yield c;
          await new Promise((r) => setImmediate(r));
        }
      })(),
    );
    f.models.build.mockReturnValue({ stream });
    return { ...f, stream };
  }
  const image = 'data:image/png;base64,iVBORw0KGgo=';
  const ask = {
    agentId: 'tutor',
    messages: [{ role: 'user', content: 'Plan a storybook.' }],
  };

  it('streams text only, then a metered receipt', async () => {
    const f = streaming([
      chunk([{ type: 'reasoning', text: 'private' }]),
      chunk([{ type: 'text', text: 'Once ' }]),
      chunk('upon', {
        usage_metadata: {
          input_tokens: 30,
          output_tokens: 2,
          total_tokens: 32,
        },
        response_metadata: { finish_reason: 'stop' },
      }),
    ]);
    const events = await lastValueFrom(
      (await partnerStream(principal, { ...ask, images: [image] }, f)).pipe(
        toArray(),
      ),
    );
    expect(events.map((e) => e.type)).toEqual(['delta', 'delta', 'done']);
    expect(events.at(-1)).toMatchObject({
      content: 'Once upon',
      usage: { inputTokens: 30, outputTokens: 2 },
      metadata: { execution: 'isolated-text', complete: true, model },
    });
    expect(f.stream.mock.calls[0][0][1].content[1]).toEqual({
      type: 'image_url',
      image_url: { url: image },
    });
    expect(f.usage.record).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.usage.record.mock.calls)).not.toMatch(
      /storybook|Once/,
    );
    expect(f.usage.finalizeAgentRun).toHaveBeenCalledWith('hold');
  });
  it('stops the model and meters the part that was produced', async () => {
    const f = streaming([chunk('One. '), chunk('Two. '), chunk('Three.')]);
    const source = await partnerStream(principal, ask, f);
    await lastValueFrom(source.pipe(take(1)));
    await new Promise((r) => setTimeout(r, 20));
    expect(f.stream.mock.calls[0][1].signal.aborted).toBe(true);
    expect(f.usage.record).toHaveBeenCalledTimes(1);
    expect(f.usage.record.mock.calls[0][0].outputTokens).toBeLessThan(4);
    expect(f.usage.finalizeAgentRun).toHaveBeenCalledTimes(1);
  });
  it('refuses remote images, other roles and tools before a hold', async () => {
    const f = streaming([]);
    for (const patch of [
      { images: ['https://example.org/a.png'] },
      { images: Array(5).fill(image) },
      { maxOutputTokens: 64_000 },
      { messages: [{ role: 'system', content: 'Hi' }] },
      { cliTools: [] },
      { sessionId: 'x' },
    ])
      await expect(
        partnerStream(principal, { ...ask, ...patch }, f),
      ).rejects.toThrow('Supply one text');
    await expect(
      partnerStream({ ...principal, scopes: ['runtime:media'] }, ask, f),
    ).rejects.toThrow('scoped');
    expect(f.usage.authorizeAgentRun).not.toHaveBeenCalled();
  });
  it('releases the hold when credits run out before the stream opens', async () => {
    const f = streaming([]);
    f.usage.authorizeModelCall.mockRejectedValue(new Error('credits'));
    await expect(partnerStream(principal, ask, f)).rejects.toThrow('credits');
    expect(f.usage.finalizeAgentRun).toHaveBeenCalledWith('hold');
    expect(f.stream).not.toHaveBeenCalled();
  });
});
