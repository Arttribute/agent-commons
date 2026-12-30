import { channelClient, channelDestination } from './channel-webhook';
import { safeFetch } from '~/utils/safe-fetch';
import { McpServerService } from './mcp-server.service';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
const send = safeFetch as jest.Mock;
const discord = `https://discord.com/api/webhooks/123456789012345678/${'a'.repeat(61)}`;
const slack = `https://hooks.slack.com/services/T12345678/B12345678/${'b'.repeat(24)}`;
const config = (url: string) => ({ url, channelLabel: 'team-updates' });

describe('Channel webhooks', () => {
  beforeEach(() => send.mockReset());

  it('accepts only provider-issued paths and keeps credentials out of validation errors', () => {
    for (const url of ['http://discord.com', discord + '?thread_id=1', discord + '#private', slack + '/more',
      slack.replace('hooks.slack.com', 'hooks.slack.com.example.test'), discord.replace('discord.com', 'user@discord.com')]) {
      expect(() => channelDestination(config(url))).toThrow('Use an incoming webhook from Discord or Slack.');
    }
    expect(() => channelDestination({ url: discord, channelLabel: 'team everyone' })).toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the URL sealed, overrides arbitrary metadata and rejects public or user-wide configuration', async () => {
    const settings = config(discord);
    const values = jest.fn((data) => ({ returning: async () => [{ serverId: 'fixture', ...data }] }));
    const service = new McpServerService({ insert: () => ({ values }) } as any, {
      encrypt: () => ({ encryptedValue: 'ciphertext', iv: 'iv', tag: 'tag' }),
      decrypt: () => JSON.stringify(settings),
    } as any);
    const dto = { name: discord, description: discord, connectionType: 'channel-webhook' as const, connectionConfig: settings };
    await expect(service.createServer({ ownerId: 'a', ownerType: 'user', dto })).rejects.toThrow();
    await expect(service.createServer({ ownerId: 'a', ownerType: 'agent', dto: { ...dto, isPublic: true } })).rejects.toThrow();
    const response = await service.createServer({ ownerId: 'a', ownerType: 'agent', dto });
    expect(response).toMatchObject({ name: 'Discord #team-updates', isPublic: false, presetId: 'channel:discord', connectionConfig: {} });
    expect(JSON.stringify([response, values.mock.calls])).not.toContain(discord);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([['discord', discord], ['slack', slack]])('discovers private %s actions offline and sends only the selected message', async (provider, url) => {
    const { client } = await channelClient(config(url));
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(2);
      expect(tools[0].name).toBe(provider + '_post_to_team-updates');
      expect(tools[1].name).toBe(provider + '_reply_in_team-updates');
      expect(JSON.stringify(tools)).not.toContain(url);
      await expect(client.callTool({ name: tools[0].name, arguments: { text: 'test', url: 'other' } })).rejects.toThrow();
      await expect(client.callTool({ name: tools[1].name, arguments: { text: 'test', threadId: 'x' } })).rejects.toThrow();
      expect(send).not.toHaveBeenCalled();
      send.mockResolvedValueOnce(new Response(provider === 'discord' ? '{"channel_id":"private"}' : 'ok'));
      const threadId = provider === 'discord' ? '123456789012345678' : '1700000000.123456';
      const result = await client.callTool({ name: tools[1].name, arguments: { text: '<!channel> @everyone', threadId } });
      expect(JSON.stringify(result)).not.toContain('private');
      expect(send).toHaveBeenCalledTimes(1);
      const [target, request] = send.mock.calls[0];
      expect(target).toBe(provider === 'discord' ? url + '?wait=true&thread_id=' + threadId : url);
      expect(request.redirect).toBe('error');
      expect(JSON.parse(request.body)).toEqual(provider === 'discord'
        ? { content: '<!channel> @everyone', allowed_mentions: { parse: [] }, flags: 4 }
        : { text: '&lt;!channel&gt; @everyone', mrkdwn: false, thread_ts: threadId, unfurl_links: false, unfurl_media: false });
      send.mockRejectedValueOnce(new Error(url));
      await expect(client.callTool({ name: tools[0].name, arguments: { text: 'one attempt' } })).rejects.toThrow(/Could not confirm delivery/);
      expect(send).toHaveBeenCalledTimes(2);
    } finally { await client.close(); }
  });
});
