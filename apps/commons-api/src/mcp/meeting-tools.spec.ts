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

  it('only reports a Fireflies request when accepted and does not auto-retry failures', async () => {
    reply({ errors: [{ message: key + invite.url }] });
    await expect(call('fireflies', 'join', {}, invite)).rejects.toThrow(/^Check the provider/);
    expect(http).toHaveBeenCalledTimes(1);
    reply({ data: { addToLiveMeeting: { success: true } } });
    await expect(call('fireflies', 'join', {}, invite)).resolves.toMatchObject({ message: expect.stringMatching(/request/) });
    expect(JSON.parse(http.mock.calls[1][1].body).variables).toEqual({ url: invite.url });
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
    const discovery = new McpToolDiscoveryService(db as any, store as any, {} as any, {} as any, {} as any);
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
