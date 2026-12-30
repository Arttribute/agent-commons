import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { safeFetch } from '~/utils/safe-fetch';
import { ToolInvocationService } from './tool-invocation.service';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));

const migration = readFileSync(resolve(__dirname, '../../migrations/versioned/061_slack_canva_actions.sql'), 'utf8');
const specs = [...migration.matchAll(/'(\{[\s\S]*?\})'::jsonb/g)].map(([, json]) => JSON.parse(json));
const [list, post, search, create] = specs.filter((spec) => spec.authType === 'oauth2');
const send = safeFetch as jest.Mock;
const service = new ToolInvocationService({ injectOAuthToken: async ({ httpRequest }: { httpRequest: unknown }) => httpRequest } as any);
const respond = (data: unknown) => send.mockResolvedValueOnce({ ok: true, json: async () => data });

describe('Slack and Canva platform actions', () => {
  beforeEach(() => send.mockReset());

  it('keeps Slack bot permissions separate and excludes topic, membership and other fields', async () => {
    expect(list.oauthScopes).toEqual(['channels:read']);
    expect(post.oauthScopes).toEqual(['chat:write']);
    respond({ ok: true, channels: [{ id: 'C12345678', name: 'demo', topic: 'private', members: ['example'] }] });
    expect(await service.invokeDynamicTool(list, {})).toEqual({ channels: [{ id: 'C12345678', name: 'demo' }] });
    expect(new URL(send.mock.calls[0][0]).searchParams.get('types')).toBe('public_channel');
  });

  it('requires server approval and treats a Slack rejection inside a successful HTTP response as a failure', async () => {
    const args = { channel: 'C12345678', text: '<!channel> & notes', confirmed: true, blocks: [{}] };
    await expect(service.invokeDynamicTool(post, args)).rejects.toThrow(/confirmation/);
    await expect(service.invokeDynamicTool(post, { ...args, channel: 'U12345678' }, { approved: true })).rejects.toThrow(/channel/);
    expect(send).not.toHaveBeenCalled();
    respond({ ok: false, error: 'opaque details' });
    await expect(service.invokeDynamicTool(post, args, { approved: true })).rejects.toThrow(/Slack rejected/);
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
      channel: args.channel, text: '&lt;!channel&gt; &amp; notes', parse: 'none', mrkdwn: false, unfurl_links: false, unfurl_media: false,
    });
  });

  it('requires a search query and returns only IDs and titles from owned Canva designs', async () => {
    await expect(service.invokeDynamicTool(search, {})).rejects.toThrow(/search term/);
    respond({ items: [{ id: 'one', title: 'example', urls: { edit_url: 'private' } }], continuation: 'private' });
    expect(await service.invokeDynamicTool(search, { query: 'A & B' })).toEqual({ designs: [{ id: 'one', title: 'example' }] });
    const url = new URL(send.mock.calls[0][0]);
    expect(url.searchParams.get('query')).toBe('A & B');
    expect(url.searchParams.get('ownership')).toBe('owned');
  });

  it('creates an approved blank design only and strips edit links', async () => {
    const args = { title: 'Test', preset: 'presentation', asset_id: 'private', confirmed: true };
    await expect(service.invokeDynamicTool(create, args)).rejects.toThrow(/confirmation/);
    await expect(service.invokeDynamicTool(create, { ...args, preset: 'unknown' }, { approved: true })).rejects.toThrow(/preset/);
    respond({ design: { id: 'one', title: 'Test', thumbnail: 'private' } });
    expect(await service.invokeDynamicTool(create, args, { approved: true })).toEqual({ design: { id: 'one', title: 'Test' } });
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
      type: 'type_and_asset', design_type: { type: 'preset', name: 'presentation' }, title: 'Test',
    });
  });
});
