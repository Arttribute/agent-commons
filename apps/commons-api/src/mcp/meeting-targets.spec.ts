import { meetingTargets } from './meeting-targets';
import { meetingAction, meetingTools, type MeetingConnection } from './meeting-tools';
import { providerJson } from './provider-json';

jest.mock('./provider-json', () => ({ providerJson: jest.fn() }));
const request = providerJson as jest.Mock;
const config: MeetingConnection = { provider: 'recall', region: 'us-west-2', apiKey: 'test', linkedBy: 'owner', botName: 'AI test' };
const live = { id: 'private-bot', metadata: { agent_commons: 'own', ac_mode: 'chat' },
  meeting_url: 'https://us02web.zoom.us/j/12345678910?pwd=private',
  join_at: new Date(Date.now() - 30_000).toISOString(), status_changes: [{ code: 'in_call_recording' }] };
const scheduled = { ...live, id: 'later', status_changes: [], join_at: new Date(Date.now() + 1_000_000).toISOString() };
const past = { ...live, id: 'recording', status_changes: [{ code: 'done' }], recordings: [{}] };
const foreign = { ...live, id: 'foreign', metadata: { agent_commons: 'other' } };
const load = (op: string, id = 'review') => meetingTargets(config, 'own', id, op);

describe('find an agent’s eligible meeting', () => {
  beforeEach(() => {
    request.mockReset().mockResolvedValue({ results: [live, scheduled, past, foreign] });
  });
  it('separates live calls, cancellations and transcripts and filters unrelated bots', async () => {
    for (const [op, id] of [['present', live.id], ['stop', live.id], ['chat', live.id], ['leave', live.id],
      ['cancel', scheduled.id], ['transcript', past.id]]) {
      const { targets } = await load(op);
      expect(targets.map(t => t.id)).toEqual([id]);
      expect(targets[0]).toMatchObject({ suffix: '8910', platform: 'Zoom' });
      expect(JSON.stringify(targets)).not.toContain('pwd=');
    }
    expect(request.mock.calls.every(([url]) => url.startsWith('https://us-west-2.recall.ai/api/v1/bot/?metadata__agent_commons=own'))).toBe(true);
  });
  it('binds keys to review and action, never follows external next links and handles multiple sessions', async () => {
    request.mockResolvedValueOnce({ results: [live], next: 'https://example.invalid' })
      .mockResolvedValueOnce({ results: [{ ...live, id: 'second' }] });
    const first = await load('present');
    expect(first.targets).toHaveLength(2);
    expect(first.targets[0].key).not.toEqual(first.targets[1].key);
    expect(first.targets[0].key).not.toEqual((await load('present', 'next')).targets[0].key);
    expect(first.targets[0].key).not.toEqual((await load('stop')).targets[0].key);
    expect(request.mock.calls[1][0]).toContain('us-west-2.recall.ai/api/v1/bot/');
    expect(request.mock.calls[1][0]).toContain('page=2');
  });
  it('leaves selection in owner review and requires a concrete target before execution', () => {
    expect(meetingTools('recall').find(t => t.name === 'agc_recall_present')?.inputSchema.required).toEqual([]);
    expect(meetingAction('recall', 'agc_recall_present', {}, true)).toBe('present');
    expect(() => meetingAction('recall', 'agc_recall_present', {})).toThrow();
    expect(() => meetingAction('recall', 'agc_recall_present', { meetingId: '../' }, true)).toThrow();
    expect(() => meetingAction('otter', 'agc_otter_transcript', {}, true)).toThrow();
  });
});
