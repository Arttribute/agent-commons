import { scheduleDecision, pendingRequest, withAnswers } from './voice-actions';
import { agentCall } from './agent-call';
import { showInChat } from '../agent/chat-actions';
import { randomUUID } from 'node:crypto';

const id = randomUUID();
const turn = {
  who: 'user' as const,
  from: 2010,
  to: 2700,
  text: 'Confirm schedule!',
};
const tool = {
  name: 'showInChat',
  status: 'success',
  result: { chatControl: { view: 'schedule', draft: { id } } },
};
const draft = {
  task: '1',
  at: 500,
  after: 1200,
  text: 'Ready to schedule?',
  toolCalls: [tool],
};

it('only delegates signed in chats that have interactive controls', () => {
  const agent = { name: 'Agent', ownerUserId: 'owner' };
  const body = {
    sdp: 'v=0 a sample request for the offer',
    channel: 1,
    chat: { actions: true },
  };
  expect(agentCall('owner', agent, body).handoff?.to).toBe('app');
  expect(
    agentCall('owner', agent, { ...body, chat: {} }).handoff,
  ).toBeUndefined();
  expect(
    agentCall('owner', { ...agent, runtimeType: 'custom' }, body).handoff,
  ).toBeUndefined();
});

it('never acts on stopped speech, guesses, stale drafts or ambiguous confirmations', () => {
  expect(() =>
    pendingRequest('1', [{ ...turn, stopped: ['policy'] }]),
  ).toThrow();
  expect(scheduleDecision(turn, draft, id, 900)).toEqual({ id, accept: true });
  expect(
    scheduleDecision({ ...turn, text: 'Cancel schedule.' }, draft, id, 900),
  ).toEqual({ id, accept: false });
  for (const text of [
    'Yes',
    'Could you confirm schedule?',
    'confirm schedule but wait',
    'They said confirm schedule',
  ]) {
    expect(scheduleDecision({ ...turn, text }, draft, id, 900)).toBeUndefined();
  }
  expect(
    scheduleDecision({ ...turn, who: 'agent' }, draft, id, 900),
  ).toBeUndefined();
  expect(
    scheduleDecision({ ...turn, from: 1 }, draft, id, 900),
  ).toBeUndefined();
  expect(scheduleDecision(turn, draft, id, 62000)).toBeUndefined();
  expect(scheduleDecision(turn, draft, 'other', 900)).toBeUndefined();
  expect(
    scheduleDecision(turn, { ...draft, toolCalls: [tool, tool] }, id, 900),
  ).toBeUndefined();
  expect(withAnswers([{ ...turn, from: 0 }], [draft])[1].answer).toEqual(draft);
});

it('prepares editable schedules, never an executable or model-supplied destination', async () => {
  const run = {
    agentId: 'iris',
    sessionId: 'chat',
    owner: 'alice',
    db: {} as any,
    locate: async () => null,
  };
  const task = {
    view: 'schedule',
    title: 'Summary',
    description: 'Summarize Gmail',
    cadence: 'daily',
    time: '08:10',
    url: 'https://unknown.test',
    agentId: 'other',
  };
  const result = await showInChat(task, run);
  expect(result).toMatchObject({
    chatControl: {
      agentId: 'iris',
      sessionId: 'chat',
      draft: { time: '08:10' },
    },
  });
  expect(JSON.stringify(result)).not.toContain('unknown.test');
  await expect(showInChat({ ...task, time: '25:10' }, run)).rejects.toThrow();
  await expect(
    showInChat({ ...task, cadence: 'weekly' }, run),
  ).rejects.toThrow();
  await expect(
    showInChat({ view: 'connect', connector: 'unknown' }, run),
  ).rejects.toThrow();
});

it('anchors an exact quote only to the authorized viewed revision', async () => {
  const item = randomUUID(),
    projectId = randomUUID(),
    revisionId = randomUUID();
  const createAnnotation = jest
    .fn()
    .mockResolvedValue({ annotationId: 'note' });
  const run = {
    agentId: 'iris',
    sessionId: 'chat',
    owner: 'alice',
    db: {} as any,
    ui: {
      resourceType: 'canvas' as const,
      resourceId: projectId,
      canvasRevisionId: revisionId,
      activeLibraryItemId: item,
    },
    canvas: {
      getProjectForAgent: async () => ({ project: { activeItemId: item } }),
      createAnnotation,
    } as any,
    locate: async () => ({ start: 21, end: 35 }),
  };
  const input = { view: 'highlight', quote: 'Planning notes' };
  await expect(
    showInChat(input, { ...run, locate: async () => null }),
  ).rejects.toThrow();
  await expect(
    showInChat(input, { ...run, ui: { ...run.ui, activeLibraryItemId: id } }),
  ).rejects.toThrow();
  expect(createAnnotation).not.toHaveBeenCalled();
  await showInChat(input, run);
  expect(createAnnotation).toHaveBeenCalledWith(
    projectId,
    expect.objectContaining({ principalId: 'alice' }),
    expect.objectContaining({
      revisionId,
      metadata: {
        schemaVersion: 3,
        target: { type: 'text', quote: input.quote, start: 21, end: 35 },
      },
    }),
  );
});
