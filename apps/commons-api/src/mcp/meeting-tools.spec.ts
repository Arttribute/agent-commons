import sharp from 'sharp';
import { MeetingDurationService } from './meeting-duration.service';
import { meetingPreferences, scheduledTime } from './meeting-preferences';
import { cameraImage, meetingAvatar } from './meeting-camera';
import { safeFetch } from '~/utils/safe-fetch';
import { meetingAction, meetingConfig, meetingInvite, meetingTools, type MeetingProvider } from './meeting-tools';
import { runMeeting } from './meeting-client';
import { McpServerService } from './mcp-server.service';
import { McpToolDiscoveryService } from './mcp-tool-discovery.service';
import { ConnectorReviewService } from '~/tool/connector-review.service';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
jest.mock('~/oauth/managed-mcp.service', () => ({ ManagedMcpService: class {} }));
jest.mock('~/tool/tool.service', () => ({ ToolService: class {} }));
const http = safeFetch as jest.Mock;
const key = 'test-only-api-key';
const config = (provider: MeetingProvider) => meetingConfig({ provider, apiKey: key,
  ...(provider === 'recall' && { region: 'eu-central-1' }) }, 'owner', 'Demo');
const call = (provider: MeetingProvider, action: string, args = {}, invite?: unknown) =>
  runMeeting(config(provider), 'server', `agc_${provider}_${action}`, args, invite);
const reply = (v: unknown) => http.mockResolvedValueOnce(Response.json(v));
const invite = { url: 'https://meet.google.com/abc-defg-hij', consent: true };

describe('Private meeting connectors', () => {
  beforeEach(() => http.mockReset());

  it('presents only an approved JPEG to the correct active bot and stops on a separate request', async () => {
    const bot = { id: 'bot', status_changes: [{ code: 'in_call_recording' }], metadata: { agent_commons: 'server' } };
    const args = { meetingId: 'bot' };
    const jpeg = (await sharp({ create: { width: 480, height: 270, channels: 3, background: '#dd9944' } })
      .withMetadata({ orientation: 1 }).jpeg().toBuffer()).toString('base64');
    const frame = { jpeg, shareConsent: true };
    expect(() => meetingAction('recall', 'agc_recall_present', { ...args, ...frame })).toThrow();
    expect(() => meetingAction('fireflies', 'agc_recall_present', args)).toThrow();
    for (const data of [{ ...frame, shareConsent: false }, { ...frame, url: invite.url }, { ...frame, jpeg: '/9j/AA==' }, {}]) {
      reply(bot);
      await expect(call('recall', 'present', args, data)).rejects.toThrow();
    }
    for (const invalid of [{ metadata: {} }, { id: 'someone' }, { status_changes: [] }]) {
      reply({ ...bot, ...invalid });
      await expect(call('recall', 'present', args, frame)).rejects.toThrow();
    }
    expect(http.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true);
    reply(bot);
    reply({});
    await call('recall', 'present', args, frame);
    const [url, req] = http.mock.calls.at(-1)!;
    expect(url).toBe('https://eu-central-1.recall.ai/api/v1/bot/bot/output_screenshare/');
    expect(req.method).toBe('POST');
    const { kind, b64_data } = JSON.parse(req.body);
    expect(kind).toBe('jpeg');
    const info = await sharp(Buffer.from(b64_data, 'base64')).metadata();
    expect(info).toMatchObject({ width: 1600, height: 900 });
    expect(info.exif).toBeUndefined();
    reply(bot);
    reply({});
    await call('recall', 'stop', args);
    expect(http.mock.calls.at(-1)![1].method).toBe('DELETE');
  });

  it('shares only explicit call notes with a voice invitation', async () => {
    const voice = { ...invite, botName: config('recall').botName, mode: 'voice',
      role: 'questions', voice: 'cedar', liveConsent: true, briefing: 'Revenue grew ten percent.' };
    await expect(call('recall', 'join', {}, { ...voice, briefing: invite.url })).rejects.toThrow();
    await expect(call('recall', 'join', {}, { ...invite, briefing: voice.briefing })).rejects.toThrow();
    reply({ id: 'bot' });
    await call('recall', 'join', {}, voice);
    const settings = JSON.parse(http.mock.calls[0][1].body);
    expect(settings.output_media.audio.config.session.instructions).toContain(voice.briefing);
    expect(JSON.stringify(settings.metadata)).not.toContain(voice.briefing);
    expect(settings.output_media.audio.config.session.instructions).not.toContain('immediate follow-up');
    reply({ id: 'bot' });
    await call('recall', 'join', {}, { ...voice, followUps: true });
    expect(JSON.parse(http.mock.calls[1][1].body).output_media.audio.config.session.instructions).toContain('immediate follow-up');
    await expect(call('recall', 'join', {}, { ...invite, followUps: true })).rejects.toThrow();
  });

  it('only remembers exact settings, never credentials, time or consent', () => {
    const prefs = { mode: 'listen', background: '#1b1a19', showAvatar: true, inviteOnCreate: true, role: 'recap', voice: 'cedar' };
    expect(meetingPreferences(prefs)).toEqual(prefs);
    expect(meetingPreferences({ ...prefs, motion: true })).toMatchObject({ motion: true });
    expect(meetingPreferences({ ...prefs, motion: true, showAvatar: false })).not.toHaveProperty('motion');
    for (const params of [invite, { motion: 'yes' }, { liveConsent: true }, { apiKey: key }, { background: 'url(x)' }, { joinAt: 'now' }, { mode: 'act' }]) {
      expect(() => meetingPreferences({ ...prefs, ...params })).toThrow();
    }
  });

  it('binds the limit to the server plan or an explicit principal grant', async () => {
    const execute = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{}]);
    const getPlan = jest.fn().mockResolvedValue({ key: 'free' });
    const duration = new MeetingDurationService({ execute } as any, { getPlan } as any, {} as any);
    await expect(duration.limit('free')).resolves.toBe(15);
    await expect(duration.limit('tester')).resolves.toBeNull();
    getPlan.mockResolvedValue({ key: 'plus' });
    await expect(duration.limit('paid')).resolves.toBeNull();
    expect(execute).toHaveBeenCalledTimes(2);
    for (const extended of [false, true]) {
      reply({ data: { addToLiveMeeting: { success: true } } });
      await runMeeting(config('fireflies'), 's', 'agc_fireflies_join', {}, invite, extended);
      expect(JSON.parse(http.mock.calls.at(-1)![1].body).variables.duration).toBe(extended ? 60 : 15);
      reply({ id: 'bot' });
      await runMeeting(config('recall'), 's', 'agc_recall_join', {}, invite, extended);
      expect(JSON.parse(http.mock.calls.at(-1)![1].body).automatic_leave?.in_call_recording_timeout).toBe(extended ? undefined : 900);
    }
    await expect(call('recall', 'join', {}, { ...invite, extended: true })).rejects.toThrow();
  });

  it('requests a leave at the backup deadline for the correct bot only', async () => {
    const db = { execute: jest.fn().mockResolvedValueOnce([{ server_id: 'server', bot_id: 'one' }])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([{ server_id: 'server', bot_id: 'other' }]) };
    const store = { record: jest.fn(), meetingAccount: async () => config('recall') };
    const duration = new MeetingDurationService(db as any, {} as any, store as any);
    reply({ id: 'one', metadata: { agent_commons: 'server' } });
    reply({});
    await duration.sweep();
    expect(http.mock.calls[1][0]).toMatch(/one\/leave_call\/$/);
    reply({ id: 'other', metadata: { agent_commons: 'another' } });
    await duration.sweep();
    expect(http).toHaveBeenCalledTimes(3);
    expect(db.execute).toHaveBeenCalledTimes(3);
  });

  it('accepts an exact future time only in private approval and cancels only the matching scheduled bot', async () => {
    const joinAt = new Date(Date.now() + 3600_000).toISOString();
    for (const time of ['tomorrow', Date.now(), joinAt.slice(0, -1), new Date().toISOString()]) {
      expect(scheduledTime(time)).toBeUndefined();
      await expect(call('recall', 'join', {}, { ...invite, joinAt: time })).rejects.toThrow();
    }
    expect(() => meetingAction('recall', 'agc_recall_join', { joinAt })).toThrow();
    reply({ id: 'bot' });
    await expect(call('recall', 'join', {}, { ...invite, joinAt })).resolves.toMatchObject({ joinAt, botId: 'bot' });
    expect(JSON.parse(http.mock.calls[0][1].body)).toMatchObject({ join_at: joinAt, automatic_leave: { in_call_recording_timeout: 900 } });
    const bot = { id: 'bot', join_at: joinAt, metadata: { agent_commons: 'server' } };
    for (const invalid of [{ metadata: {} }, { recordings: [{}] }, { join_at: 'invalid' }, { status_changes: [{ code: 'done' }] }]) {
      reply({ ...bot, ...invalid });
      await expect(call('recall', 'cancel', { meetingId: 'bot' })).rejects.toThrow();
    }
    reply(bot);
    reply({});
    await call('recall', 'cancel', { meetingId: 'bot' });
    expect(http.mock.calls.at(-1)![1].method).toBe('DELETE');
  });

  it('binds the encrypted account to its original human owner and agent', async () => {
    const values = jest.fn(row => ({ returning: async () => [{ serverId: 'server', ...row }] }));
    const agent = { name: 'Demo', ownerUserId: 'owner' };
    const db = { insert: () => ({ values }), query: { agent: { findFirst: async () => agent } } };
    const service = new McpServerService(db as any, {
      encrypt: () => ({ encryptedValue: 'sealed' }), decrypt: () => JSON.stringify(config('otter')),
    } as any);
    const dto = { connectionType: 'meeting-api' as const, name: 'Alias',
      connectionConfig: { provider: 'otter', apiKey: key } };
    const params = { ownerId: 'agent', ownerType: 'agent' as const, dto, callerId: 'owner' };
    await expect(service.createServer({ ...params, dto: { ...dto, isPublic: true } })).rejects.toThrow();
    await expect(service.createServer({ ...params, callerId: 'another' })).rejects.toThrow();
    await expect(service.createServer({ ...params, ownerType: 'user' })).rejects.toThrow();
    const saved = await service.createServer(params);
    expect(saved).toMatchObject({ presetId: 'meeting:otter', name: 'Otter', connectionConfig: {} });
    expect(JSON.stringify([saved, values.mock.calls])).not.toContain(key);
    agent.ownerUserId = 'another';
    await expect(service.meetingAccount(values.mock.calls[0][0])).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });

  it('never accepts a custom host, region, headers, meeting link or consent from the model', () => {
    for (const provider of ['constructor', 'unknown']) {
      expect(() => meetingConfig({ provider, apiKey: key }, 'owner')).toThrow();
    }
    expect(() => meetingConfig({ provider: 'recall', apiKey: key, region: 'example.net' }, 'owner')).toThrow();
    expect(() => meetingConfig({ provider: 'fireflies', apiKey: key, url: 'https://example.org' }, 'owner')).toThrow();
    expect(() => meetingConfig({ provider: 'tldv', apiKey: key + '\r\n' }, 'owner')).toThrow();
    expect(() => meetingAction('recall', 'agc_recall_join', invite)).toThrow();
    expect(() => meetingAction('otter', 'agc_otter_transcript', { meetingId: '../foo' })).toThrow();
    expect(() => meetingAction('otter', 'agc_recall_join', {})).toThrow();
    expect(meetingTools('tldv')).toHaveLength(2);
    expect(http).not.toHaveBeenCalled();
  });

  it.each([invite.url, 'https://us02web.zoom.us/j/12345678901?pwd=Example',
    'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7B%7D',
    'https://teams.microsoft.com/meet/1234567890123?p=Demo'])('accepts direct links after consent for %s', url => {
    expect(meetingInvite({ url, consent: true })).toEqual(url);
    expect(() => meetingInvite({ url, consent: false })).toThrow();
  });

  it('rejects indirect links, unexpected domains and missing permission before making a call', async () => {
    for (const url of ['https://example.org/', 'https://zoom.us.example.org/j/123456789',
      'http://meet.google.com/abc-defg-hij', 'https://person@zoom.us/j/123456789',
      invite.url + '?next=https://example.org', 'https://teams.microsoft.com/chat/123']) {
      await expect(call('fireflies', 'join', {}, { url, consent: true })).rejects.toThrow();
    }
    await expect(call('recall', 'join')).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });

  it('asks for a visible bot, a notice and time-limited transcription, without returning the link', async () => {
    reply({ id: 'bot-id', meeting_url: invite.url });
    const receipt = await call('recall', 'join', {}, invite);
    expect(receipt).toMatchObject({ botId: 'bot-id' });
    expect(JSON.stringify(receipt)).not.toContain(invite.url);
    const [url, opts] = http.mock.calls[0];
    expect(url).toBe('https://eu-central-1.recall.ai/api/v1/bot/');
    expect(opts.headers.Authorization).toBe('Token ' + key);
    expect(opts.redirect).toBe('error');
    expect(JSON.parse(opts.body)).toMatchObject({ bot_name: 'AI transcription - Demo', meeting_url: invite.url,
      chat: { on_bot_join: { send_to: 'everyone' } }, recording_config: {
        video_mixed_mp4: null, retention: { hours: 24 }, transcript: { provider: { recallai_streaming: {} } },
      } });
  });

  it('keeps older invites quiet and requires explicit owner approval for every escalation', async () => {
    const enabled = { ...invite, botName: 'AI transcription - Demo', mode: 'voice',
      role: 'questions', voice: 'marin', liveConsent: true };
    for (const data of [{ ...enabled, botName: 'Other' }, { ...enabled, voice: 'clone' },
      { ...enabled, role: '__proto__' }, { ...enabled, liveConsent: false }, { ...enabled, instructions: 'Talk' },
      { ...enabled, avatar: 'https://example.org/agent.png' }, { ...enabled, mode: 'chat' },
      { ...enabled, mode: 'listen' }, { ...enabled, consent: false }]) {
      await expect(call('recall', 'join', {}, data)).rejects.toThrow();
    }
    await expect(call('fireflies', 'join', {}, enabled)).rejects.toThrow();
    expect(() => meetingAction('recall', 'agc_recall_join', { mode: 'voice', liveConsent: true })).toThrow();
    expect(http).not.toHaveBeenCalled();
    reply({ id: 'bot' });
    await call('recall', 'join', {}, invite);
    const settings = JSON.parse(http.mock.calls[0][1].body);
    expect(settings.metadata.ac_mode).toBe('listen');
    expect(settings.output_media).toBeUndefined();
    expect(settings.automatic_video_output).toBeUndefined();
  });

  it('uses only the reviewed character and colors on a remote camera, with or without voice', async () => {
    const previous = process.env.APP_ENV;
    try {
      process.env.APP_ENV = 'production';
      const account = { ...config('recall'), avatar: 'default', agentId: 'private-seed' };
      const inputs = { ...invite, botName: account.botName, avatar: 'default', motion: true, background: '#242424' };
      const send = (fields: object) => runMeeting(account, 'server', 'agc_recall_join', {}, { ...inputs, ...fields }, true);
      for (const invalid of [{ avatar: undefined }, { motion: 1 }, { avatar: 'https://example.org' }, { camera: 'x' }]) {
        await expect(send(invalid)).rejects.toThrow();
      }
      const picture = 'https://gateway.pinata.cloud/ipfs/' + 'a'.repeat(48);
      await expect(runMeeting({ ...account, avatar: picture }, 'server', 'agc_recall_join', {},
        { ...inputs, avatar: picture })).rejects.toThrow();
      expect(http).not.toHaveBeenCalled();
      reply({ id: 'bot' });
      await send({});
      const body = JSON.parse(http.mock.calls[0][1].body);
      expect(body.automatic_video_output).toBeUndefined();
      expect(body.output_media.audio).toBeUndefined();
      expect(body.variant.google_meet).toBe('web_4_core');
      expect(body.automatic_leave.in_call_recording_timeout).toBe(3600);
      const camera = body.output_media.camera;
      expect(camera.kind).toBe('webpage');
      const url = new URL(camera.config.url);
      expect(url.href.split('#')[0]).toBe('https://api.agentcommons.io/v1/meeting-events/camera');
      expect(url.href).not.toMatch(/private-seed|abc-defg|api-key/);
      const params = new URLSearchParams(url.hash.slice(1));
      expect(params.get('name')).toBe('Demo');
      expect(params.get('look')).toMatch(/^[/]agent-face[/]/);
      expect(params.get('background')).toBe(inputs.background);
      process.env.APP_ENV = 'staging';
      reply({ id: 'bot' });
      await send({ mode: 'voice', role: 'questions', liveConsent: true, voice: 'marin' });
      const both = JSON.parse(http.mock.calls[1][1].body).output_media;
      expect(both.audio.kind).toBe('openai');
      expect(new URL(both.camera.config.url).hostname).toMatch(/[.]ecs[.]eu-west-1[.]on[.]aws$/);
    } finally {
      if (previous === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = previous;
    }
  });

  it('renders only the approved agent image and isolates the per-call voice from agent tools and prompts', async () => {
    const source = '/agent-face/sweet.png#v1-plain-sweet-ff96c4-2b7bff-none-none-0-clay-steady';
    const avatar = meetingAvatar(source);
    expect(avatar).toBe(source);
    for (const source of ['/agent-face/../../config', 'https://example.org/b.png', '//example.org', '/agent-face/a.png?query']) {
      expect(meetingAvatar(source)).toBeUndefined();
    }
    reply({ id: 'bot' });
    const account = { ...config('recall'), avatar };
    await runMeeting(account, 'server', 'agc_recall_join', {}, {
      ...invite, botName: account.botName, avatar, mode: 'voice', voice: 'cedar', role: 'recap', liveConsent: true,
    });
    expect(http).toHaveBeenCalledTimes(1);
    const body = JSON.parse(http.mock.calls[0][1].body);
    expect(JSON.stringify(body)).not.toContain(source);
    expect(body.metadata.ac_mode).toBe('voice');
    expect(body.automatic_leave.in_call_recording_timeout).toBe(900);
    const session = body.output_media.audio.config.session;
    expect(session.audio.output.voice).toBe('cedar');
    expect(session.instructions).toMatch(/decisions/);
    expect(session.tools.map((t: any) => t.name)).toEqual(['wait_for_user']);
    expect(JSON.stringify(session)).not.toContain(key);
    expect(JSON.stringify(session)).not.toContain(invite.url);
    expect(body.chat.on_bot_join.message).toMatch(/OpenAI/);
    const frame = body.automatic_video_output.in_call_recording;
    expect(frame).toEqual(body.automatic_video_output.in_call_not_recording);
    expect(frame.kind).toBe('jpeg');
    const jpeg = Buffer.from(frame.b64_data, 'base64');
    expect(jpeg.length).toBeLessThan(1_300_000);
    expect(await sharp(jpeg).metadata()).toMatchObject({ format: 'jpeg', width: 1280, height: 720 });
  });

  it('rejects stale, redirected, invalid or oversized avatars without inviting a bot', async () => {
    const account = { ...config('recall'), avatar: 'https://' + (process.env.GATEWAY_URL ?? 'gateway.pinata.cloud') + '/ipfs/' + 'a'.repeat(48) };
    const attempt = (avatar: string) => runMeeting(account, 'server', 'agc_recall_join', {},
      { ...invite, botName: account.botName, avatar });
    await expect(attempt('/agent-face/cool.png')).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
    for (const res of [new Response('invalid'), new Response(null, { status: 302 }),
      new Response('', { headers: { 'Content-Length': '5000000' } })]) {
      http.mockResolvedValueOnce(res);
      await expect(attempt(account.avatar)).rejects.toThrow();
    }
    expect(http).toHaveBeenCalledTimes(3);
    expect(http.mock.calls[0][0]).toBe(account.avatar);
    expect(http.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
    expect(JSON.stringify(http.mock.calls[0][1])).not.toContain(key);
  });

  it('uses the saved look, defaults to dark and accepts explicit light and custom colors', async () => {
    const src = '/agent-face/sweet.png#v1-plain-sweet-ff96c4-2b7bff-none-none-0-clay-steady';
    const image = async (avatar: string, background?: string, accent?: string) => {
      const frame = await cameraImage(avatar, 'agent', 'Demo', background, accent);
      return sharp(Buffer.from(frame.b64_data, 'base64')).raw().toBuffer();
    };
    const dark = await image(src);
    const light = await image(src, '#ffffff');
    const custom = await image(src, '#330099', '#55fe33');
    expect(Math.max(...dark.subarray(0, 3))).toBeLessThan(35);
    expect(Math.min(...light.subarray(0, 3))).toBeGreaterThan(249);
    expect(custom[2]).toBeGreaterThan(140);
    const sample = (230 * 1280 + 640) * 3;
    const other = await image(src.replace('ff96c4', '82dce2'));
    expect(dark[sample]).toBeGreaterThan(other[sample] + 40);
    const account = { ...config('recall'), avatar: src };
    for (const colors of [{ background: '#ffffff" />' }, { accent: 'blue' }, { background: '#ff00ff', avatar: undefined }]) {
      await expect(runMeeting(account, 'server', 'agc_recall_join', {},
        { ...invite, botName: account.botName, avatar: src, ...colors })).rejects.toThrow();
    }
    expect(http).not.toHaveBeenCalled();
  });

  it('requires a live bot with chat enabled on this connection and posts exactly once to everyone', async () => {
    const bot = { id: 'b', status_changes: [{ code: 'in_call_recording' }], metadata: { agent_commons: 'server', ac_mode: 'chat' } };
    const args = { meetingId: 'b', text: 'Five minutes left.' };
    for (const data of [{ ...args, to: 'host' }, { meetingId: 'b' }, { ...args, text: invite.url },
      { ...args, text: 'x\u202ex' }, { ...args, text: '<a>' }, { ...args, text: 'x'.repeat(361) }]) {
      await expect(call('recall', 'chat', data)).rejects.toThrow();
    }
    expect(http).not.toHaveBeenCalled();
    for (const other of [{ ...bot, metadata: { agent_commons: 'server' } },
      { ...bot, metadata: { ...bot.metadata, ac_mode: 'listen' } },
      { ...bot, metadata: { ...bot.metadata, agent_commons: 'other' } },
      { ...bot, status_changes: [{ code: 'call_ended' }] }]) {
      reply(other);
      await expect(call('recall', 'chat', args)).rejects.toThrow();
    }
    reply(bot);
    http.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await call('recall', 'chat', args);
    const posts = http.mock.calls.filter(([, opts]) => opts.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0][0]).toBe('https://eu-central-1.recall.ai/api/v1/bot/b/send_chat_message/');
    expect(JSON.parse(posts[0][1].body)).toEqual({ to: 'everyone', message: args.text });
  });

  it('only reports a Fireflies request when accepted and does not auto-retry failures', async () => {
    reply({ errors: [{ message: key + invite.url }] });
    await expect(call('fireflies', 'join', {}, invite)).rejects.toThrow(/^Check the provider/);
    expect(http).toHaveBeenCalledTimes(1);
    reply({ data: { addToLiveMeeting: { success: true } } });
    await expect(call('fireflies', 'join', {}, invite)).resolves.toMatchObject({ message: expect.stringMatching(/request/) });
    expect(JSON.parse(http.mock.calls[1][1].body).variables).toEqual({ url: invite.url, duration: 15 });
  });

  it.each([
    ['otter', { data: { relationships: { transcript: { content: 'Sample' } } } }, 'api.otter.ai'],
    ['granola', { transcript: [{ text: 'Sample' }] }, 'public-api.granola.ai'],
    ['tldv', { data: [{ text: 'Sample' }] }, 'pasta.tldv.io'],
    ['fireflies', { data: { transcript: { sentences: [{ text: 'Sample' }] } } }, 'api.fireflies.ai'],
  ] as const)('reads a bounded private excerpt from %s', async (provider, data, host) => {
    reply({ ...data, email: 'private@example.org', url: invite.url });
    expect(await call(provider, 'transcript', { meetingId: 'Id', offset: 2 })).toEqual({ transcript: 'mple' });
    expect(new URL(http.mock.calls[0][0]).hostname).toBe(host);
    expect(http.mock.calls[0][1].headers).toMatchObject(provider === 'tldv'
      ? { 'x-api-key': key } : { Authorization: 'Bearer ' + key });
  });

  it('filters list results and refuses to read or remove a bot from a different connection', async () => {
    const bot = { id: 'b', metadata: { agent_commons: 'other' } };
    reply({ results: [bot, { ...bot, id: 'own', metadata: { agent_commons: 'server' }, meeting_url: invite.url }] });
    const result = await call('recall', 'recent');
    expect(result).toMatchObject({ meetings: [{ id: 'own' }] });
    expect(JSON.stringify(result)).not.toContain(invite.url);
    for (const op of ['transcript', 'leave']) {
      reply(bot);
      await expect(call('recall', op, { meetingId: 'b' })).rejects.toThrow();
    }
    expect(http).toHaveBeenCalledTimes(3);
  });

  it('never forwards the Recall token or a signed download URL to the result', async () => {
    const url = 'https://s3.amazonaws.com/test?signature=private';
    reply({ id: 'a', metadata: { agent_commons: 'server' },
      recordings: [{ media_shortcuts: { transcript: { data: { download_url: url } } } }] });
    reply([{ participant: { name: 'A' }, words: [{ text: 'Demo' }] }]);
    expect(await call('recall', 'transcript', { meetingId: 'a' })).toEqual({ transcript: 'A: Demo' });
    expect(http.mock.calls[1][1].headers.Authorization).toBeUndefined();
  });

  it('refuses automatic execution and consumes only the owner’s explicitly approved invitation', async () => {
    const tool = { serverId: 's', mcpToolId: 't', toolName: 'agc_fireflies_join',
      isActive: true, approvalMode: 'request', inputSchema: {}, description: 'Invite' };
    const server = { serverId: 's', ownerId: 'agent', connectionType: 'meeting-api', status: 'connected', tools: [tool] };
    const store = { record: async () => server, meetingAccount: async () => config('fireflies') };
    const db = { execute: jest.fn(), query: {
      agent: { findFirst: async () => ({ ownerUserId: 'owner' }) },
      mcpTool: { findFirst: async () => tool },
      mcpServer: { findFirst: async () => server, findMany: async () => [server] },
    } };
    const discovery = new McpToolDiscoveryService(db as any, store as any, {} as any, {} as any, {} as any, { limit: async () => 15 } as any, { allowed: async () => true, cloud: async () => undefined, forget: async () => {} } as any);
    jest.spyOn(discovery as any, 'incrementUsage').mockResolvedValue(undefined);
    await expect(discovery.setApproval('t', 'automatic')).rejects.toThrow();
    let stored = '';
    const service = new ConnectorReviewService(db as any, {
      encrypt: (s: string) => { stored = s; return {}; }, decrypt: () => stored,
    } as any, {} as any, {} as any, {} as any, discovery);
    const row = { review_id: 'pending', mcp_tool_id: 't', payload: {} };
    db.execute.mockResolvedValueOnce([row]).mockResolvedValueOnce([row]).mockResolvedValueOnce([row]).mockResolvedValue([]);
    await expect(service.proposeMeeting('other', 'agent', 't', {})).rejects.toThrow();
    await expect(service.proposeMeeting('owner', 'agent', 't', {})).resolves.toMatchObject({ requiresConfirmation: true });
    await expect(service.review('owner', 'pending', 'preview')).resolves.toMatchObject({ meeting: { provider: 'fireflies' } });
    expect(http).not.toHaveBeenCalled();
    reply({ data: { addToLiveMeeting: { success: true } } });
    await expect(service.review('owner', 'pending', 'approve', invite)).resolves.toMatchObject({ status: 'completed' });
    expect(stored).not.toContain(invite.url);
    await expect(service.review('owner', 'pending', 'approve', invite)).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(1);
  });
});
