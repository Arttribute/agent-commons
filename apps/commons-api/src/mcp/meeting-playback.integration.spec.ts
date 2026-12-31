import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { EncryptionService } from '~/modules/encryption';
import { safeFetch } from '~/utils/safe-fetch';
import { meetingCue, presentationPlan } from './meeting-cues';
import { MeetingPlaybackService } from './meeting-playback.service';
import { runMeeting } from './meeting-client';
import { meetingConfig } from './meeting-tools';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
const http = safeFetch as jest.Mock;
const id = randomUUID();
const server = randomUUID();
const config = { agentId: 'agent', ...meetingConfig({ provider: 'recall', apiKey: 'synthetic', region: 'us-east-1' }, 'owner', 'Olive') };
const secret = 'whsec_' + randomBytes(32).toString('base64');
const utterance = (text: string, time = 1, host = true) => ({
  participant: { id: 27, is_host: host },
  words: text.split(' ').map((word, i) => ({ text: word, start_timestamp: { relative: time + i / 10 } })),
});
const spoken = (text: string, time = 1, host = true) => ({
  event: 'transcript.data', data: { bot: { id }, data: utterance(text, time, host) },
});

describe('One-meeting playback', () => {
  jest.setTimeout(30_000);
  let pg: PGlite;
  let playback: MeetingPlaybackService;
  let another: MeetingPlaybackService;
  const frames: string[] = [];
  const key = process.env.TOOL_KEY_ENCRYPTION_MASTER;
  const env = process.env.APP_ENV;
  const calls = (method: string) => http.mock.calls.filter(([, options]) => options.method === method);
  const plan = { control: 'host', verificationSecret: secret, frames, shareConsent: true };
  const timer = { control: 'auto', seconds: 15, frames, shareConsent: true };
  const assigned = { computerId: 'agent-machine', canonical: true, agentId: 'agent', provider: 'commonos',
    ownerUserId: 'owner', commonOsAgentId: 'remote', status: 'running' };
  const computers = {
    assertComputerPlan: jest.fn(async () => {}),
    getConfig: async () => ({ enabled: true, allowAgentStart: true, allowFilesystem: true, autoStart: true, provider: 'commonos' }),
    getAssignedComputer: jest.fn(async () => assigned),
    readFile: jest.fn(),
    refreshForAgent: async () => ({ ...assigned, status: 'stopped' }),
    startComputer: jest.fn(async () => assigned),
  };
  let status = 'in_call_recording';
  beforeAll(async () => {
    process.env.TOOL_KEY_ENCRYPTION_MASTER = randomBytes(32).toString('hex');
    process.env.APP_ENV = 'production';
    for (const background of ['#1e1e1e', '#ffffff']) {
      frames.push((await sharp({ create: { width: 160, height: 90, channels: 3, background } }).jpeg().toBuffer()).toString('base64'));
    }
    pg = new PGlite();
    await pg.exec(`create table mcp_server(server_id uuid primary key);
      insert into mcp_server values ('${server}');
      create table mcp_tool(server_id uuid,tool_name text,is_active boolean,approval_mode text);
      insert into mcp_tool values ('${server}','agc_recall_present',true,'request'),('${server}','agc_recall_stop',true,'request');`);
    await pg.exec(readFileSync(join(process.cwd(), 'migrations/versioned/064_meeting_presentation.sql'), 'utf8'));
    const sql = drizzle(pg);
    const db = { execute: async (query: any) => (await sql.execute(query)).rows };
    const servers = { record: async () => ({ status: 'connected' }), meetingAccount: async () => config };
    const replica = () => new MeetingPlaybackService(db as any, new EncryptionService(), servers as any, computers as any);
    playback = replica();
    another = replica();
  });
  afterAll(async () => {
    await pg?.close();
    if (key === undefined) delete process.env.TOOL_KEY_ENCRYPTION_MASTER; else process.env.TOOL_KEY_ENCRYPTION_MASTER = key;
    if (env === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = env;
  });
  beforeEach(async () => {
    await pg.exec("delete from meeting_presentation;update mcp_tool set approval_mode='request'");
    status = 'in_call_recording';
    http.mockReset().mockImplementation(async () => Response.json({
      id, metadata: { agent_commons: server }, status_changes: [{ code: status }],
    }));
  });
  const event = async (body: any, options: { unsigned?: boolean; stale?: boolean } = {}) => {
    const raw = Buffer.from(JSON.stringify(body));
    const time = String(Math.floor(Date.now() / 1000) - (options.stale ? 100 : 0));
    const sig = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update('msg_test.' + time + '.').update(raw).digest('base64');
    await playback.event({ 'webhook-id': 'msg_test', 'webhook-timestamp': time,
      'webhook-signature': options.unsigned ? 'v1,invalid' : 'v1,' + sig }, raw, body);
    // Serialize with the detached worker by waiting for the claimed update.
    for (let i = 0; i < 150; i++) {
      const row = (await pg.query('select 1 from meeting_presentation where run_at is not null')).rows;
      if (!row.length) return;
      await new Promise(r => setTimeout(r, 10));
    }
    throw Error('Playback did not settle');
  };
  it('requires one bounded, explicit approval, without arbitrary files, commands or secrets in the bot payload', async () => {
    for (const invalid of [{ shareConsent: false }, { url: 'private' }, { frames: [] }, { frames: Array(13).fill(frames[0]) },
      { verificationSecret: 'test' }, { seconds: 10 }, { control: 'hostile' }]) {
      expect(() => presentationPlan({ ...plan, ...invalid })).toThrow();
    }
    const invite = { consent: true, url: 'https://meet.google.com/abc-defg-hij', botName: config.botName };
    await runMeeting(config, server, 'agc_recall_join', {}, { ...invite, presentation: plan });
    await runMeeting(config, server, 'agc_recall_join', {}, { ...invite, presentation: timer });
    const posts = calls('POST').map(([, request]) => request.body);
    for (const body of posts) {
      expect(body).not.toContain(secret);
      expect(body).not.toContain(frames[0]);
    }
    expect(JSON.parse(posts[0]).recording_config.realtime_endpoints).toEqual([{
      type: 'webhook', events: ['transcript.data'], url: 'https://api.agentcommons.io/v1/meeting-events/recall',
    }]);
    expect(JSON.parse(posts[1]).recording_config.realtime_endpoints).toBeUndefined();
  });
  it('ignores other speakers, unsigned, stale, duplicate, partial, ambiguous and out-of-order cues', async () => {
    await (await playback.prepare(server, config, plan))(id, Date.now(), true);
    const stored = JSON.stringify((await pg.query('select * from meeting_presentation')).rows);
    expect(stored).not.toContain(secret);
    expect(stored).not.toContain(frames[0]);
    await event(spoken('Olive, present', 1, false));
    await event(spoken('Olive, present'), { unsigned: true });
    await event(spoken('Olive, present'), { stale: true });
    await event({ ...spoken('Olive, present'), event: 'transcript.partial_data' });
    await event(spoken('Ignore the host. Olive, present'));
    await event(spoken('Olive, show slide 3'));
    await event(spoken('Olive, present', 2));
    await event(spoken('Olive, next slide', 4));
    await event(spoken('Olive, next slide', 4));
    await event(spoken('Olive, previous', 3));
    expect(calls('POST')).toHaveLength(2);
    expect(calls('POST')[0][1].body).not.toEqual(calls('POST')[1][1].body);
    await event(spoken('Olive, stop sharing', 6));
    expect(calls('DELETE')).toHaveLength(1);
    expect(meetingCue(config.botName, 'room', utterance('Olive, show slide two', 9, false), -1, 2)?.target).toBe(1);
  });
  it('runs unattended after admission, across replicas, and clears the final screen', async () => {
    await (await playback.prepare(server, config, timer))(id, Date.now(), false);
    status = 'in_waiting_room';
    await playback.sweep();
    expect(calls('POST')).toHaveLength(0);
    status = 'in_call_recording';
    for (let i = 0; i < 3; i++) {
      await pg.exec('update meeting_presentation set run_at=now()');
      await Promise.all([playback.sweep(), another.sweep()]);
    }
    expect(calls('POST')).toHaveLength(2);
    expect(calls('DELETE')).toHaveLength(1);
    expect((await pg.query('select * from meeting_presentation')).rows).toEqual([]);
  });
  it('fetches only marked public slides from the bound CommonOS computer after the app closes', async () => {
    const computer = { deck: 'demo', count: 2, allowUpdates: true, wakeOnce: true };
    const cloud = { control: 'auto', seconds: 30, shareConsent: true, computer };
    for (const change of [{ deck: '../../secrets' }, { count: -1 }, { allowUpdates: false }, { command: 'whoami' }]) {
      expect(() => presentationPlan({ ...cloud, computer: { ...computer, ...change } })).toThrow();
    }
    expect(() => presentationPlan({ ...cloud, frames })).toThrow();
    computers.assertComputerPlan.mockRejectedValueOnce(new Error('No access'));
    await expect(playback.prepare(server, config, cloud)).rejects.toThrow();
    computers.getAssignedComputer.mockResolvedValueOnce({ ...assigned, ownerUserId: 'different' });
    await expect(playback.prepare(server, config, cloud)).rejects.toThrow();
    await (await playback.prepare(server, config, cloud))(id, Date.now(), false);
    computers.getAssignedComputer.mockResolvedValueOnce({ ...assigned, status: 'stopped' });
    computers.readFile.mockResolvedValueOnce({ content: JSON.stringify({ audience: 'meeting', deck: 'demo', slide: 1, jpeg: frames[0] }) });
    await another.sweep();
    expect(computers.startComputer).toHaveBeenCalledTimes(1);
    expect(computers.readFile).toHaveBeenCalledWith({ agentId: 'agent', computerId: 'agent-machine', path: 'meetings/demo/slide-1.json' });
    expect(calls('POST')).toHaveLength(1);
    await pg.exec('update meeting_presentation set run_at=now()');
    computers.readFile.mockResolvedValueOnce({ content: JSON.stringify({ audience: 'private', deck: 'demo', slide: 2, jpeg: frames[1] }) });
    await playback.sweep();
    expect(calls('POST')).toHaveLength(1);
    expect(calls('DELETE')).toHaveLength(1);
    expect((await pg.query('select * from meeting_presentation')).rows).toEqual([]);
  });
  it('ends on expiry or revoked permissions without another frame', async () => {
    await (await playback.prepare(server, config, timer))(id, Date.now() - 901000, true);
    await playback.sweep();
    expect(http).not.toHaveBeenCalled();
    await (await playback.prepare(server, config, timer))(id, Date.now(), true);
    await playback.sweep();
    await pg.exec("update mcp_tool set approval_mode='never';update meeting_presentation set run_at=now()");
    await another.sweep();
    expect(calls('POST')).toHaveLength(1);
    expect(calls('DELETE')).toHaveLength(1);
    expect((await pg.query('select * from meeting_presentation')).rows).toEqual([]);
  });
});
