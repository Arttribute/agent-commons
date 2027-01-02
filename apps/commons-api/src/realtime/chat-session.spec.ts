import { of } from 'rxjs';
import { VOICE_CAMERA } from '~/agent/chat-actions';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { restoreSessionMessages } from '~/session/session-history';
import { voiceHistory } from './chat-session';
import { callRequest } from './call-request';
import { RealtimeService } from './realtime.service';

jest.mock('~/agent/agent.service', () => ({ AgentService: class {} }));

const principal = {
  principalType: 'user' as const,
  principalId: 'alice',
  projectId: 'commons-live:alice',
  authMethod: 'gateway' as const,
  scopes: ['agents:run', 'agents:read'],
};
const transport = { sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1', channel: 4 };
const progress = {
  seconds: 30,
  checksUsd: 0,
  strikes: 0,
  turns: [
    { who: 'user', text: 'Let’s use teal.', from: 100, to: 460 },
    { who: 'agent', text: 'Teal it is.', from: 880, to: 2000 },
    {
      who: 'agent',
      text: 'withheld',
      from: 2100,
      to: 2200,
      stopped: ['private'],
    },
  ],
};

describe('Commons voice messages in session history', () => {
  const fetchBefore = global.fetch;
  const apiKey = process.env.OPENAI_API_KEY;
  const provider = jest.fn();
  const usage = {
    authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'hold' }),
    settleCapability: jest.fn().mockResolvedValue(undefined),
    releaseCapability: jest.fn().mockResolvedValue(undefined),
  };
  let sql: PGlite;
  const runAgent = jest.fn();
  let service: RealtimeService;
  let follow: jest.SpyInstance;
  beforeAll(async () => {
    process.env.OPENAI_API_KEY = 'test';
    global.fetch = provider.mockImplementation(async () =>
      Response.json({
        session: { id: randomUUID() },
        transport: { sdp: 'answer' },
      }),
    );
    sql = new PGlite();
    await sql.exec(
      readFileSync('migrations/versioned/053_realtime_call.sql', 'utf8'),
    );
    await sql.exec(`create table session (
      session_id uuid primary key, agent_id text, title text, initiator text, initiator_type text,
      project_id uuid, history jsonb, updated_at timestamptz default now()
    ); create table project(project_id uuid primary key, owner_user_id text, deleted_at timestamptz);`);
    const client = drizzle(sql as any);
    // Match the rows returned by the production postgres-js driver.
    const adapter = (cx: Pick<typeof client, 'execute'>) => ({
      execute: async (q: any) => (await cx.execute(q)).rows,
    });
    const db = {
      ...adapter(client),
      transaction: (fn: any) => client.transaction((tx) => fn(adapter(tx))),
    };
    service = new RealtimeService(
      db as any,
      usage as any,
      {
        runAgent,
        getAgent: async () => ({ ownerUserId: 'alice', name: 'Iris' }),
      } as any,
    );
    follow = jest
      .spyOn(service as any, 'follow')
      .mockImplementation(() => undefined);
  }, 30000);
  afterAll(async () => {
    global.fetch = fetchBefore;
    if (apiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = apiKey;
    await sql.close();
  });

  async function start(chat: object) {
    await service.startForAgent(principal as any, 'iris', {
      ...transport,
      chat,
    });
    return follow.mock.calls.at(-1)![0];
  }
  const settle = (row: any, data = progress) =>
    (service as any).settle(row, data, 'left');
  const stored = async (id: string) =>
    (await sql.query<any>('select * from session where session_id=$1', [id]))
      .rows[0];

  it('waits for commit across replicas, preserves typed context and never duplicates turns', async () => {
    const sessionId = randomUUID();
    const original = [
      {
        role: 'human',
        content: 'Choose a color',
        metadata: { attachments: ['file'] },
      },
      { role: 'tool', content: 'private tool output' },
      { role: 'ai', content: 'Red or teal?' },
    ];
    await sql.query(
      "insert into session(session_id,agent_id,initiator,title,history) values ($1,'iris','alice','Design',$2)",
      [sessionId, JSON.stringify(original)],
    );
    const row = await start({ sessionId });
    const sent = JSON.parse(provider.mock.calls.at(-1)![1].body);
    expect(sent.session.input.map((v: any) => v.content[0].text)).toEqual([
      'Choose a color',
      'Red or teal?',
    ]);
    expect(sent.session).not.toHaveProperty('chat');
    jest
      .spyOn(service as any, 'once')
      .mockImplementationOnce(async () => undefined);
    const closing = service.end(principal as any, row.id);
    await new Promise((resolve) => setTimeout(resolve, 40));
    await settle(row);
    const receipt = await closing;
    expect(receipt).toMatchObject({
      chat: {
        sessionId,
        title: 'Design',
        messages: [
          { role: 'human', content: 'Let’s use teal.' },
          { role: 'ai', content: 'Teal it is.' },
        ],
      },
    });
    await settle(row);
    expect(await service.end(principal as any, row.id)).toEqual(receipt);
    const { history } = await stored(sessionId);
    expect(history.slice(0, 3)).toEqual(original);
    expect(restoreSessionMessages(history).map((m) => m.content)).toEqual([
      'Choose a color',
      'Red or teal?',
      'Let’s use teal.',
      'Teal it is.',
    ]);
    await sql.query(
      'update session set history=history||$1::jsonb where session_id=$2',
      [
        JSON.stringify([{ role: 'human', content: 'Now pick a font' }]),
        sessionId,
      ],
    );
    await start({ sessionId });
    const again = JSON.parse(provider.mock.calls.at(-1)![1].body);
    expect(again.session.input.map((v: any) => v.content[0].text)).toEqual([
      'Choose a color',
      'Red or teal?',
      'Let’s use teal.',
      'Teal it is.',
      'Now pick a font',
    ]);
  });

  it('binds real provider words to one paid run, preserves cards and verifies a spoken decision', async () => {
    const row = await start({ actions: true });
    const sessionId = row.config.chat.sessionId;
    const draftId = randomUUID();
    const item = randomUUID();
    const toolCalls = [
      {
        name: 'showInChat',
        status: 'success',
        result: {
          chatControl: {
            view: 'schedule',
            sessionId,
            agentId: 'iris',
            draft: { id: draftId },
          },
        },
      },
    ];
    const request = {
      task: 'task1',
      cameraFrame: 'data:image/jpeg;base64,/9j/' + 'A'.repeat(32000),
      uiContext: { activeLibraryItemId: item, timeZone: 'Africa/Nairobi' },
    };
    const watch = jest.fn();
    const screen = { image: 'only the live viewer' };
    const tell = jest
      .spyOn(service, 'tell')
      .mockResolvedValue({ id: row.id, accepted: true });
    runAgent.mockReturnValue(
      of({ type: 'toolProgress', stage: 'browser_check', toolName: 'testCodeProject', payload: { browserCheck: screen } },
      { type: 'toolProgress', toolName: 'other', payload: { browserCheck: { image: 'unrelated' } } }, {
        type: 'final',
        payload: {
          sessionId,
          content: 'Check the draft.',
          metadata: { toolCalls },
        },
      }),
    );
    const turns = [
      { who: 'user', from: 100, to: 800, text: 'Summarize this every day.' },
    ];
    await (service as any).publish(row.id, 'task1', turns);
    await expect(service.action(principal, row.id, {
      ...request, uiContext: { canvasViewer: { notes: 'x'.repeat(16001) } },
    })).rejects.toThrow('Invalid voice action');
    await expect(
      service.action(principal, row.id, { ...request, text: 'forged' }),
    ).rejects.toThrow();
    await expect(
      service.action({ ...principal, principalId: 'eve' }, row.id, request, watch),
    ).rejects.toThrow();
    expect(watch).not.toHaveBeenCalled();
    await Promise.all([
      service.action(principal, row.id, request, watch),
      service.action(principal, row.id, request, watch),
    ]);
    expect(watch.mock.calls).toEqual([[], [screen]]);
    const replay = await service.action(principal, row.id, request, watch);
    expect(JSON.stringify(replay)).not.toContain(screen.image);
    expect(JSON.stringify(replay)).not.toContain(request.cameraFrame);
    expect(runAgent.mock.calls[0][0][VOICE_CAMERA]).toBe(request.cameraFrame);
    expect(watch).toHaveBeenCalledTimes(2);
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(runAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId,
        agentId: 'iris',
        initiator: 'alice',
        messages: [{ role: 'user', content: turns[0].text }],
        uiContext: expect.objectContaining({
          activeLibraryItemId: item,
          chatActions: true,
        }),
      }),
    );
    expect(tell).toHaveBeenCalledWith(principal, row.id, {
      type: 'say',
      task: 'task1',
      text: 'Check the draft.',
    });
    turns.push(
      { who: 'agent', text: 'Check the draft.', from: 1010, to: 2100 },
      { who: 'user', text: 'Confirm schedule.', from: 3200, to: 4100 },
    );
    await (service as any).publish(row.id, 'task2', turns);
    await expect(
      service.action(principal, row.id, { task: 'task2', draftId }),
    ).resolves.toMatchObject({
      decision: { id: draftId, accept: true },
    });
    expect(runAgent).toHaveBeenCalledTimes(1);
    await settle(row, { ...progress, turns });
    const saved = await stored(sessionId);
    expect(saved.history).toHaveLength(3);
    expect(saved.history[1].metadata.toolCalls).toEqual(toolCalls);
    expect(saved.title).toBe(turns[0].text);
    await expect(service.action(principal, row.id, request)).rejects.toThrow();
    tell.mockRestore();
  });

  it('creates one project chat for speech, none for silence, and keeps messages after ephemeral cleanup', async () => {
    const projectId = randomUUID();
    await sql.query("insert into project values($1,'alice',null)", [projectId]);
    const silent = await start({});
    await settle(silent, { ...progress, turns: [] });
    expect(await stored(silent.config.chat.sessionId)).toBeUndefined();
    const row = await start({ projectId });
    await settle(row);
    await sql.exec("update realtime_call set turns='[]'");
    expect(await stored(row.config.chat.sessionId)).toMatchObject({
      agent_id: 'iris',
      initiator: 'alice',
      initiator_type: 'web',
      project_id: projectId,
      title: 'Let’s use teal.',
      history: [{ role: 'human' }, { role: 'ai' }],
    });
  });

  it('rejects foreign sessions, wrong agents and missing projects before reserving credits', async () => {
    const foreign = randomUUID(),
      other = randomUUID();
    await sql.query(
      "insert into session(session_id,agent_id,initiator) values ($1,'iris','eve'), ($2,'other','alice')",
      [foreign, other],
    );
    const before = usage.authorizeCapability.mock.calls.length;
    for (const target of [
      { sessionId: foreign },
      { sessionId: other },
      { projectId: randomUUID() },
      { sessionId: 'bad' },
      { create: true },
    ])
      await expect(start(target)).rejects.toThrow();
    expect(usage.authorizeCapability.mock.calls.length).toBe(before);
    expect(
      callRequest.safeParse({ ...transport, instructions: 'Hi', chat: {} })
        .success,
    ).toBe(false);
  });
});

it('bounds provider context and keeps spoken brackets literal', () => {
  const messages = Array(55).fill({ role: 'human', content: 'x'.repeat(5000) });
  const context = voiceHistory([
    ...messages,
    {
      role: 'ai',
      content: [
        { type: 'text', text: 'Hello' },
        { type: 'image_url', url: 'secret' },
      ],
    },
  ]);
  expect(context.at(-1)).toEqual({ role: 'assistant', text: 'Hello' });
  expect(context.reduce((n, m) => n + m.text.length, 0)).toBe(24000);
  expect(
    voiceHistory(Array(60).fill({ role: 'human', content: 'ok' })),
  ).toHaveLength(40);
  expect(
    voiceHistory([
      { role: 'ai', content: '[1]', metadata: { source: 'voice' } },
    ])[0].text,
  ).toBe('[1]');
});
