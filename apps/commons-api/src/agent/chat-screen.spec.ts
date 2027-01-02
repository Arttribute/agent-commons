import { randomUUID } from 'node:crypto';
import { acceptReceipt, parseCommand, workOnScreen } from './chat-screen';
import { actionRequest } from '~/realtime/voice-actions';

it('only opens known pages and validates detail ids, targets and directions', () => {
  for (const action of [
    { action: 'open', destination: 'https://example.org' },
    { action: 'open', destination: 'artifact', id: '../other' },
    { action: 'open', destination: 'agent' },
    { action: 'open', destination: 'app' },
    { action: 'open', destination: 'app', id: '../tools' },
    { action: 'click', target: '  ' },
    { action: 'click', target: 'a', script: 'test' },
    { action: 'scroll', value: 'elsewhere' },
  ]) expect(() => parseCommand(action)).toThrow();
  const valid = { action: 'open', destination: 'artifact', id: randomUUID() };
  expect(parseCommand(valid)).toEqual(valid);
});

it('refuses disabled or invalid custom app pages before sending any browser command', async () => {
  const send = jest.fn();
  const db = { execute: jest.fn() };
  const open = { action: 'open', destination: 'app', id: 'acacia' };
  for (const resolveApp of [undefined, async () => '../login', async () => { throw new Error('Disabled'); }]) {
    await expect(workOnScreen(db as any, open, {
      agentId: 'a', sessionId: randomUUID(), owner: 'u', verifyArtifact: jest.fn(), resolveApp, send,
    })).rejects.toThrow();
  }
  expect(send).not.toHaveBeenCalled();
  expect(db.execute).not.toHaveBeenCalled();
});

it('checks Library access before sending anything to a browser', async () => {
  const send = jest.fn();
  const db = { execute: jest.fn() } as any;
  await expect(workOnScreen(db, { action: 'open', destination: 'artifact', id: randomUUID() }, {
    owner: 'u', agentId: 'a', sessionId: randomUUID(), send,
    verifyArtifact: async () => { throw new Error('Unavailable'); },
  })).rejects.toThrow('Unavailable');
  expect(send).not.toHaveBeenCalled();
  expect(db.execute).not.toHaveBeenCalled();
});

it('does not turn a missing or expired receipt into success', async () => {
  const db = { execute: jest.fn().mockResolvedValue([]) } as any;
  const payload = { sessionId: randomUUID(), requestId: randomUUID(), receipt: { ok: true, message: 'Loaded' } };
  expect(await acceptReceipt(db, 'a', 'u', payload)).toEqual({ accepted: false });
  await expect(acceptReceipt(db, 'a', 'u', { ...payload, receipt: { ...payload.receipt, html: 'unexpected' } })).rejects.toThrow();
  jest.useFakeTimers();
  try {
    const timedOut = workOnScreen(db, { action: 'inspect' }, {
      owner: 'u', agentId: 'a', sessionId: randomUUID(), send: jest.fn(), verifyArtifact: jest.fn(),
    });
    await jest.advanceTimersByTimeAsync(28000);
    expect(await timedOut).toMatchObject({ ok: false });
  } finally { jest.useRealTimers(); }
});

it('limits camera data to small inline JPEGs on the live action only', () => {
  const body = { task: 'now', uiContext: { screenActions: true, cameraFrame: 'not stored' } };
  expect(actionRequest.parse(body).uiContext).toEqual({ screenActions: true });
  for (const cameraFrame of ['https://example.org', 'data:image/png;base64,AAAA', 'data:image/jpeg;base64,/9j/' + 'A'.repeat(240000)])
    expect(actionRequest.safeParse({ ...body, cameraFrame }).success).toBe(false);
  expect(actionRequest.safeParse({ ...body, cameraFrame: 'data:image/jpeg;base64,/9j/2Q==' }).success).toBe(true);
});
