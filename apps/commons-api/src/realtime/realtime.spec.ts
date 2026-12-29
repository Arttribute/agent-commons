import { EventEmitter } from 'node:events';
import { Subject } from 'rxjs';
import type { PartnerStreamEvent } from '~/agent/partner-turn';
import { callRequest, liveSession } from './call-request';
import { addFragment, CallSupervisor, type CallTurn } from './call-supervisor';
import { callCost, deltas, RealtimeService } from './realtime.service';

// Only the injection token is needed here, not the whole agent runtime.
jest.mock('~/agent/agent.service', () => ({ AgentService: class {} }));

const sdp = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1';
const watch = {
  user: [
    { name: 'private', ask: 'Do the latest words include a home address?' },
    { name: 'make', ask: 'What to make', choices: ['none', 'picture'] },
  ],
  agent: [{ name: 'unsafe', ask: 'Are the latest words unsuitable?' }],
};

describe('live call requests', () => {
  it('needs a persona and matching guard questions', () => {
    const base = { sdp, instructions: 'Be kind.' };
    expect(callRequest.safeParse({ sdp }).success).toBe(false);
    expect(callRequest.safeParse(base).success).toBe(true);
    expect(
      callRequest.safeParse({ ...base, handoff: { to: 'agent', when: 'x' } })
        .success,
    ).toBe(false);
    for (const guard of [
      { user: { missing: 0.5 } },
      { user: { make: 0.5 } },
      { agent: { private: 0.5 } },
    ])
      expect(callRequest.safeParse({ ...base, watch, guard }).success).toBe(
        false,
      );
    expect(
      callRequest.safeParse({
        ...base,
        watch,
        guard: { user: { private: 0.5 }, agent: { unsafe: 0.3 } },
      }).success,
    ).toBe(true);
    expect(
      callRequest.safeParse({ ...base, model: 'gpt-live-1.2' }).success,
    ).toBe(false);
  });

  it('asks for an expression as the voice speaks', () => {
    const base = { sdp, instructions: 'Be kind.' };
    const expressions = ['happy', { name: 'wow', when: 'an amazing fact' }];
    const call = callRequest.parse({ ...base, watch, expressions });
    expect(call).not.toHaveProperty('expressions');
    expect(call.watch?.user).toEqual(watch.user);
    expect(call.watch?.agent?.map((q) => q.name)).toEqual([
      'unsafe',
      'expression',
    ]);
    expect(call.watch?.agent?.[1]).toMatchObject({
      ask: expect.stringContaining('wow (an amazing fact)'),
      choices: ['happy', 'wow'],
    });
    expect(callRequest.parse({ ...base, expressions }).watch?.agent).toHaveLength(1);
    const taken = { agent: [{ name: 'expression', ask: 'Mine?' }] };
    expect(
      callRequest.safeParse({ ...base, watch: taken, expressions }).success,
    ).toBe(false);
  });

  it('keeps instructions, history and steering away from the browser', () => {
    const call = callRequest.parse({
      sdp,
      instructions: 'Be kind.',
      watch,
      history: [
        { role: 'user', text: 'Hi' },
        { role: 'assistant', text: 'Hello' },
      ],
      opening: 'Say hello.',
    });
    const session = liveSession(call, 'You are Olii.', 'hash');
    expect(session.model).toBe('gpt-live-1.1');
    expect(session.store).toBe(false);
    expect(session.instructions).toMatch(/^You are Olii\.\n\nBe kind\./);
    expect(session.instructions).toContain('Interruption policy');
    expect(session.safety_identifier).toBe('hash');
    expect(session.input).toHaveLength(3);
    expect(session.triggers).toHaveLength(2);
    const { allowed_client_events, allowed_server_events } =
      session.client.data_channel;
    expect(allowed_client_events.join()).not.toMatch(/append|update|create/);
    expect(JSON.stringify(allowed_server_events)).not.toMatch(
      /session\.(started|closed|updated)/,
    );
  });

  it('starts a new turn after a one-word reply, but not after a hum', () => {
    const turns: CallTurn[] = [];
    addFragment(turns, 'user', ' Tell me a story. Stop.', 0, 1000);
    addFragment(turns, 'agent', ' Okay.', 1500, 1700);
    addFragment(turns, 'user', ' What is a comet?', 4000, 5000);
    addFragment(turns, 'agent', ' Ice. Want to draw one?', 5400, 7000);
    addFragment(turns, 'user', ' Yes.', 7600, 7900);
    addFragment(turns, 'agent', ' Start with a circle', 8300, 9000);
    addFragment(turns, 'user', ' Mm-hmm.', 9500, 9700);
    addFragment(turns, 'agent', ' and add a tail.', 10400, 11000);
    expect(turns.map((t) => t.text)).toEqual([
      'Tell me a story. Stop.',
      'Okay.',
      'What is a comet?',
      'Ice. Want to draw one?',
      'Yes.',
      'Start with a circle and add a tail.',
      'Mm-hmm.',
    ]);
  });

  it('groups overlapping fragments into turns', () => {
    const turns: CallTurn[] = [];
    addFragment(turns, 'agent', ' Sunlight has', 0, 400);
    addFragment(turns, 'user', ' Mm-hmm', 300, 500);
    addFragment(turns, 'agent', ' every colour', 2400, 2700);
    addFragment(turns, 'user', ' What about at night', 5000, 5600);
    addFragment(turns, 'agent', ' At night', 6000, 6200);
    turns[2].stopped = ['private'];
    addFragment(turns, 'user', ' at my house', 5700, 6000);
    turns[2].text = turns[2].text.replace(' at my house', '');
    expect(turns.map((t) => [t.who, t.text])).toEqual([
      ['agent', 'Sunlight has every colour'],
      ['user', 'Mm-hmm'],
      ['user', 'What about at night'],
      ['agent', 'At night'],
    ]);
  });
});

class Socket extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  send = (data: string) => void this.sent.push(JSON.parse(data));
  close = jest.fn();
  terminate = jest.fn(() => this.emit('close'));
  event(value: object) {
    this.emit('message', JSON.stringify(value));
  }
}
const decide = (side: 'input' | 'output', probability: number, id: string) => ({
  type: 'decision.event',
  event_id: id,
  source_event_type: `session.${side}_transcript.delta`,
  source_event_id: 'd',
  event: {
    decision: {
      answers: [{ type: 'predicate', name: 'unsafe', probability }],
      usage: { input_tokens: 1000 },
    },
  },
});

describe('call supervisor', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  function follow(config: any = {}, think?: any) {
    const sockets: Socket[] = [];
    const deps = {
      attach: jest.fn(() => {
        const socket = new Socket();
        sockets.push(socket);
        return socket;
      }),
      save: jest.fn().mockResolvedValue(undefined),
      finish: jest.fn().mockResolvedValue(undefined),
      think,
      checksPerMillion: 0.1,
    };
    const call = new CallSupervisor(
      { seconds: 60, ...config },
      Date.now() + 60_000,
      deps,
    );
    sockets[0].emit('open');
    return { call, sockets, deps };
  }
  const guard = { agent: { unsafe: 0.3 }, strikes: 2 };

  it('steers once per trip, rearms, then ends after repeated trips', () => {
    const { sockets, deps } = follow({ guard });
    const [socket] = sockets;
    socket.event(decide('output', 0.1, 'a'));
    expect(socket.sent).toHaveLength(0);
    socket.event(decide('output', 0.8, 'b'));
    socket.event(decide('output', 0.9, 'c'));
    expect(socket.sent.map((e) => e.type)).toEqual([
      'session.instructions.append',
    ]);
    // A replayed event after reconnecting is ignored.
    socket.event(decide('output', 0.8, 'b'));
    socket.event(decide('output', 0.05, 'e'));
    jest.advanceTimersByTime(7000);
    socket.event(decide('output', 0.8, 'f'));
    expect(socket.sent.at(-1).type).toBe('session.close');
    socket.event({
      type: 'session.closed',
      event_id: 'z',
      reason: 'close_requested',
      usage: { seconds: 21.2 },
    });
    expect(deps.finish).toHaveBeenCalledWith(
      expect.objectContaining({ seconds: 22, strikes: 2 }),
      'guard',
    );
    expect(deps.finish.mock.calls[0][0].checksUsd).toBeCloseTo(0.0005);
  });

  it('treats a declined check as a failed check', () => {
    const { sockets } = follow({ guard });
    const event = decide('output', 0, 'a');
    event.event.decision.answers = [{ type: 'refusal', name: 'unsafe' }] as any;
    sockets[0].event(event);
    expect(sockets[0].sent[0].type).toBe('session.instructions.append');
  });

  it('warns before the time limit, closes and settles without a receipt', () => {
    const { sockets, deps } = follow();
    jest.advanceTimersByTime(40_001);
    expect(sockets[0].sent[0].content).toContain('goodbye');
    jest.advanceTimersByTime(20_000);
    expect(sockets[0].sent.at(-1).type).toBe('session.close');
    jest.advanceTimersByTime(8000);
    expect(deps.finish).toHaveBeenCalledWith(expect.anything(), 'time');
  });

  it('reattaches after a dropped connection but not to a finished session', () => {
    const { sockets, deps } = follow();
    sockets[0].emit('close');
    jest.advanceTimersByTime(600);
    expect(sockets).toHaveLength(2);
    sockets[1].emit('unexpected-response', null, { statusCode: 404 });
    expect(deps.finish).toHaveBeenCalledWith(
      expect.anything(),
      'connection_lost',
    );
  });

  it('speaks agent work sentence by sentence and drops replaced requests', async () => {
    const heard: string[] = [];
    const think = jest.fn(async function* (text: string, signal: AbortSignal) {
      heard.push(text);
      yield 'The moon ';
      yield 'is close. It has';
      if (signal.aborted) return;
      yield ' craters';
    });
    const { sockets } = follow({ handoff: 'agent' }, think);
    const [socket] = sockets;
    const created = (id: string) => ({
      type: 'session.delegation.created',
      event_id: id,
      delegation: { id, target: 'client' },
    });
    socket.event({
      type: 'session.input_transcript.delta',
      event_id: 't',
      delta: ' Tell me about the moon',
      start_ms: 0,
      end_ms: 900,
    });
    socket.event(created('one'));
    socket.event(created('two'));
    await jest.advanceTimersByTimeAsync(300);
    expect(think).toHaveBeenCalledTimes(2);
    expect(heard[1]).toBe('Person: Tell me about the moon');
    const spoken = socket.sent.filter(
      (e) => e.type === 'session.commentary.append',
    );
    expect(spoken.map((e) => [e.delegation_id, e.content])).toEqual([
      ['two', 'The moon is close.'],
      ['two', 'It has craters'],
    ]);
  });
});

describe('realtime service', () => {
  const p: any = {
    principalId: 'owner',
    projectId: 'prj',
    workspaceId: 'wsp',
    scopes: ['runtime:realtime'],
  };
  function setup() {
    const execute = jest.fn().mockResolvedValue([{ n: 0 }]);
    const usage = {
      authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'h' }),
      releaseCapability: jest.fn().mockResolvedValue(undefined),
      settleCapability: jest.fn().mockResolvedValue(undefined),
    };
    const agents = {
      getAgent: jest.fn(),
      partnerInstructions: jest.fn(),
      streamPartnerTurn: jest.fn(),
    };
    const service = new RealtimeService(
      { execute } as any,
      usage as any,
      agents as any,
    );
    const follow = jest
      .spyOn(service as any, 'follow')
      .mockImplementation(() => undefined);
    return { service, execute, usage, agents, follow };
  }
  const fetchMock = jest.fn();
  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'k';
    global.fetch = fetchMock.mockReset() as any;
  });

  it('charges the signed-in agent owner at the same live rate, including expression checks', async () => {
    const { service, agents, usage, follow } = setup();
    agents.getAgent.mockResolvedValue({ ownerUserId: 'owner', name: 'Robin' });
    fetchMock.mockResolvedValue(Response.json({
      session: { id: 'live_2' }, transport: { sdp: 'answer' },
    }));
    await service.startForAgent(p, 'agent-1', { sdp, channel: 4 });
    expect(agents.partnerInstructions).not.toHaveBeenCalled();
    expect(usage.authorizeCapability).toHaveBeenCalledWith(expect.objectContaining({
      principalId: 'owner', capability: 'realtime', estimatedCostUsd: callCost(600, 0.3),
    }));
    const row = follow.mock.calls[0][0];
    expect(row).toMatchObject({ agent_id: 'agent-1', principal_id: 'owner', reservation_id: 'h' });
    await (service as any).settle(row, { seconds: 90, checksUsd: 0.002, strikes: 0, turns: [] }, 'left');
    expect(usage.settleCapability).toHaveBeenCalledWith(expect.objectContaining({
      reservationId: 'h', capability: 'realtime', actualCostUsd: callCost(90, 0.002),
    }));
  });

  it('holds the longest possible cost and returns only what a browser needs', async () => {
    const { service, usage, follow } = setup();
    fetchMock.mockResolvedValue(
      Response.json(
        {
          session: { id: 'live_1' },
          transport: { type: 'webrtc', sdp: 'ans' },
        },
        { status: 201 },
      ),
    );
    const call = await service.start(p, {
      sdp,
      instructions: 'secret persona',
      seconds: 600,
      channel: 4,
      subject: 'child-7',
      watch,
      guard: { agent: { unsafe: 0.3 } },
    });
    expect(usage.authorizeCapability).toHaveBeenCalledWith(
      expect.objectContaining({ estimatedCostUsd: callCost(600, 0.3) }),
    );
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.transport).toEqual({ type: 'webrtc', sdp, dcid: 4 });
    expect(JSON.stringify(sent)).not.toContain('child-7');
    expect(call).toMatchObject({
      sdp: 'ans',
      guard: { user: {}, agent: { unsafe: 0.3 } },
    });
    expect(JSON.stringify(call)).not.toMatch(/secret|live_1/);
    expect(follow).toHaveBeenCalledTimes(1);
  });

  it('releases the hold when the provider refuses, and limits open calls', async () => {
    const { service, usage, execute } = setup();
    fetchMock.mockResolvedValue(Response.json({}, { status: 400 }));
    await expect(
      service.start(p, { sdp, instructions: 'x' }),
    ).rejects.toMatchObject({ status: 503 });
    expect(usage.releaseCapability).toHaveBeenCalledWith('h');
    execute.mockResolvedValue([{ n: 25 }]);
    await expect(
      service.start(p, { sdp, instructions: 'x' }),
    ).rejects.toMatchObject({ status: 429 });
    await expect(
      service.start(p, {
        sdp,
        agentId: 'a',
        handoff: { to: 'agent', when: 'facts' },
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('settles once by call ID and charges the connection minimum', async () => {
    const { service, usage } = setup();
    await (service as any).settle(
      { id: 'c', reservation_id: 'h', model: 'live', project_id: 'prj' },
      { seconds: 4, checksUsd: 0, strikes: 0, turns: [] },
      'left',
    );
    expect(usage.settleCapability).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: 'realtime:c:capture',
        actualCostUsd: 0.0125,
      }),
    );
  });

  it('turns a stream into text and stops on abort', async () => {
    const source = new Subject<PartnerStreamEvent>();
    const abort = new AbortController();
    const seen: string[] = [];
    const reading = (async () => {
      for await (const text of deltas(source, abort.signal)) seen.push(text);
    })();
    source.next({ type: 'delta', text: 'a' });
    source.next({ type: 'keepalive' });
    source.next({ type: 'delta', text: 'b' });
    await new Promise((r) => setTimeout(r, 5));
    abort.abort();
    await reading;
    expect(seen).toEqual(['a', 'b']);
    expect(source.observed).toBe(false);
  });
});
