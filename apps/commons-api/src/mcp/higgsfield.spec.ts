import { safeFetch } from '~/utils/safe-fetch';
import { estimateHiggsfield, higgsfieldConfig, higgsfieldTask, higgsfieldTools, runHiggsfield } from './higgsfield';
import { McpServerService } from './mcp-server.service';
import { McpToolDiscoveryService } from './mcp-tool-discovery.service';
import { ConnectorReviewService } from '~/tool/connector-review.service';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
jest.mock('~/oauth/managed-mcp.service', () => ({ ManagedMcpService: class {} }));
jest.mock('~/tool/tool.service', () => ({ ToolService: class {} }));
const http = safeFetch as jest.Mock;
const key = { keyId: 'testing-key-id', keySecret: 'private-testing-only' };
const account = higgsfieldConfig(key, 'owner');
const args = { prompt: 'Wind in the trees', aspectRatio: '16:9' };
const image = higgsfieldTask('agc_higgsfield_image', args);
const job = '2d69a097-fa86-43ce-b8fe-6b82842ac49a';
const review = 'd7733eff-f041-4b07-bb56-2442198caa8d';
const reply = (v: unknown) => http.mockResolvedValueOnce(Response.json(v));

describe('Higgsfield owner review', () => {
  beforeEach(() => http.mockReset());

  it('seals credentials, requires one agent owner, and stops working if ownership changes', async () => {
    const values = jest.fn(row => ({ returning: async () => [{ serverId: 'server', ...row }] }));
    const agent = { ownerUserId: 'owner' };
    const db = { insert: () => ({ values }), query: { agent: { findFirst: async () => agent } } };
    const service = new McpServerService(db as any, {
      encrypt: () => ({ encryptedValue: 'sealed' }), decrypt: () => JSON.stringify(account),
    } as any);
    const dto = { connectionType: 'higgsfield-api' as const, name: 'Alias', connectionConfig: key };
    const params = { ownerId: 'agent', ownerType: 'agent' as const, dto, callerId: 'owner' };
    await expect(service.createServer({ ...params, dto: { ...dto, isPublic: true } })).rejects.toThrow();
    await expect(service.createServer({ ...params, callerId: 'someone' })).rejects.toThrow();
    const server = await service.createServer(params);
    expect(server).toMatchObject({ name: 'Higgsfield', connectionConfig: {}, presetId: 'media:higgsfield' });
    expect(JSON.stringify([server, values.mock.calls])).not.toContain(key.keySecret);
    agent.ownerUserId = 'someone';
    await expect(service.higgsfieldAccount(values.mock.calls[0][0])).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });

  it('excludes custom endpoints, cost decisions, models and uploaded assets from the action schema', () => {
    expect(higgsfieldTools()).toHaveLength(3);
    for (const injection of [{ url: 'https://example.com' }, { keyId: 'a:b' }, { linkedBy: 'other' }]) {
      expect(() => higgsfieldConfig({ ...key, ...injection }, 'owner')).toThrow();
    }
    for (const addition of [{ approvedUsd: '0' }, { model: 'other' }, { image: 'https://example.org' }, { aspectRatio: '' }, { prompt: '\u202e1' }]) {
      expect(() => higgsfieldTask('agc_higgsfield_image', { ...args, ...addition })).toThrow();
    }
    expect(() => higgsfieldTask('agc_higgsfield_status', { requestId: '../jobs' })).toThrow();
  });

  it('never submits when the quote is missing, incorrect, unavailable or changed', async () => {
    await expect(runHiggsfield(account, image, review)).rejects.toThrow();
    await expect(runHiggsfield(account, image, review, 0.1)).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
    reply({ usd: '0.09' });
    await expect(runHiggsfield(account, image, review, '0.08')).rejects.toThrow();
    reply({ usd: '0x1' });
    await expect(estimateHiggsfield(account, image)).rejects.toThrow();
    http.mockRejectedValueOnce(new Error(key.keySecret));
    await expect(estimateHiggsfield(account, image)).rejects.toThrow(/No generation/);
    expect(http.mock.calls.every(([url]) => url === 'https://api.higgsfield.ai/estimate/meta/muse-image-2.0/text-to-image')).toBe(true);
  });

  it('pins the video resolution, duration, body and idempotency key', async () => {
    reply({ usd: '0.2' });
    reply({ request_id: job, cancel_url: 'private' });
    await expect(runHiggsfield(account, higgsfieldTask('agc_higgsfield_video', args), review, '0.2'))
      .resolves.toEqual({ requestId: job, estimatedUsd: '0.2' });
    const [url, req] = http.mock.calls[1];
    expect(url).toBe('https://api.higgsfield.ai/meta/muse-video-2.0/text-to-video');
    expect(req.redirect).toBe('error');
    expect(req.headers).toMatchObject({ Authorization: 'Key testing-key-id:private-testing-only',
      'Idempotency-Key': review, 'Hf-Expires-After': '3600' });
    expect(req.body).toEqual(http.mock.calls[0][1].body);
    expect(JSON.parse(req.body)).toEqual({ prompt: args.prompt, aspect_ratio: '16:9', duration: 4, resolution: '720p' });
  });

  it('limits a result to the requested job and one private link without fetching the asset', async () => {
    const status = higgsfieldTask('agc_higgsfield_status', { requestId: job });
    reply({ status: 'completed', request_id: job, images: [{ url: 'https://cdn.example.com/output.jpg' }], prompt: 'hidden' });
    await expect(runHiggsfield(account, status, review)).resolves.toEqual({
      requestId: job, status: 'completed', outputUrl: 'https://cdn.example.com/output.jpg',
    });
    reply({ status: 'completed', request_id: review });
    await expect(runHiggsfield(account, status, review)).rejects.toThrow();
    reply({ status: 'completed', request_id: job, video: { url: 'data:abc' } });
    await expect(runHiggsfield(account, status, review)).rejects.toThrow();
    expect(http.mock.calls.every(([url]) => url === 'https://api.higgsfield.ai/requests/' + job + '/status')).toBe(true);
  });

  it('requires a live owner review and an explicit estimate before approving once', async () => {
    const tool = { serverId: 's', mcpToolId: 't', toolName: 'agc_higgsfield_image',
      isActive: true, approvalMode: 'request', inputSchema: {}, description: 'Image' };
    const server = { serverId: 's', ownerId: 'agent', connectionType: 'higgsfield-api', status: 'connected', tools: [tool] };
    const store = { record: async () => server, higgsfieldAccount: async () => account };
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
    const row = { review_id: review, mcp_tool_id: 't', payload: {} };
    for (let i = 0; i < 4; i++) db.execute.mockResolvedValueOnce([row]);
    db.execute.mockResolvedValue([]);
    await expect(service.proposeHiggsfield('other', 'agent', 't', args)).rejects.toThrow();
    await expect(service.proposeMeeting('owner', 'agent', 't', args)).rejects.toThrow();
    await expect(service.proposeHiggsfield('owner', 'agent', 't', args)).resolves.toMatchObject({ requiresConfirmation: true });
    await expect(service.review('owner', review, 'preview')).resolves.toMatchObject({ generation: { model: 'Muse Image 2.0 · 1K' } });
    expect(http).not.toHaveBeenCalled();
    reply({ usd: '0.03' });
    await expect(service.review('owner', review, 'estimate')).resolves.toEqual({ usd: '0.03' });
    reply({ usd: '0.03' });
    reply({ request_id: job });
    await expect(service.review('owner', review, 'approve', undefined, '0.03')).resolves.toMatchObject({ status: 'completed' });
    await expect(service.review('owner', review, 'approve', undefined, '0.03')).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(3);
  });
});
