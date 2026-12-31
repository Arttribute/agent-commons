import { randomBytes } from 'node:crypto';
import { EncryptionService } from '~/modules/encryption';
import { safeFetch } from '~/utils/safe-fetch';
import { exchangeGrant, isSignedProvider, revokeGrant, signedProviders, startSignIn, verifySignIn, type SignedProvider } from './provider-sign-in';
import { allowedRead, callPrivateAction, listPrivateActions } from './provider-actions';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
jest.mock('@modelcontextprotocol/sdk/client/index.js', () => ({ Client: jest.fn() }));
jest.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({ StreamableHTTPClientTransport: jest.fn() }));
const http = safeFetch as jest.Mock;
const site = 'https://staging.agentcommons.io';
const original = process.env.APP_ORIGIN;
const key = process.env.TOOL_KEY_ENCRYPTION_MASTER;
const grant = { provider: 'linear' as const, linkedBy: 'owner', agent: 'agent', access: 'test-access', refresh: 'test-refresh', expires: Date.now() + 360_000 };

describe('agent-scoped provider sign-in', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.APP_ORIGIN = site;
    process.env.TOOL_KEY_ENCRYPTION_MASTER = randomBytes(32).toString('hex');
  });
  afterEach(() => {
    if (original === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = original;
    if (key === undefined) delete process.env.TOOL_KEY_ENCRYPTION_MASTER; else process.env.TOOL_KEY_ENCRYPTION_MASTER = key;
    jest.restoreAllMocks();
  });

  it.each(Object.keys(signedProviders) as SignedProvider[])('binds %s to one site, owner, agent, verifier and provider', provider => {
    const crypto = new EncryptionService();
    const { authorizationUrl, ticket } = startSignIn(crypto, 'owner', 'agent', provider);
    const q = new URL(authorizationUrl).searchParams;
    expect(q.get('redirect_uri')).toBe(site + '/api/connections/' + provider + '/callback');
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('resource')).toBe(signedProviders[provider].resource);
    expect(q.get('scope')).not.toContain('write');
    if (provider === 'otter' || provider === 'tldv') {
      expect(q.get('client_id')).toMatch(/^[\w.-]{6,155}$/);
    } else {
      expect(q.get('client_id')).toBe(q.get('redirect_uri')?.replace(/callback$/, 'client'));
    }
    expect(q.has('code_verifier')).toBe(false);
    const body = { state: q.get('state'), ticket, code: 'dummy' };
    const check = (owner = 'owner', agent = 'agent', key = provider, patch = {}) =>
      verifySignIn(crypto, owner, agent, key, { ...body, ...patch });
    expect(check().code_verifier).toHaveLength(64);
    expect(() => check('other')).toThrow();
    expect(() => check(undefined, 'other')).toThrow();
    expect(() => check(undefined, undefined, provider === 'linear' ? 'otter' : 'linear')).toThrow();
    expect(() => check(undefined, undefined, undefined, { state: 'x'.repeat(43) })).toThrow();
    expect(() => check(undefined, undefined, undefined, { ticket: ticket.slice(0, -8) })).toThrow();
    process.env.APP_ORIGIN = 'https://www.agentcommons.io';
    expect(() => check()).toThrow();
    const prod = new URL(startSignIn(crypto, 'owner', 'agent', provider).authorizationUrl);
    expect(prod.searchParams.get('client_id')).not.toEqual(q.get('client_id'));
    process.env.APP_ORIGIN = site;
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 610_000);
    expect(() => check()).toThrow();
  });

  it('only allows recognized read actions', () => {
    expect(isSignedProvider('__proto__')).toBe(false);
    expect(isSignedProvider('constructor')).toBe(false);
    for (const provider of Object.keys(signedProviders) as SignedProvider[]) {
      for (const forbidden of ['generate_image','create_issue','delete_note','http','read_secret','list_api_keys','get_integration_token','publish','request_access','email','invite_bot']) {
        expect(allowedRead(provider, forbidden)).toBe(false);
      }
    }
    expect(allowedRead('granola','get_meeting_transcript')).toBe(true);
    expect(allowedRead('otter','fetch')).toBe(true);
    expect(allowedRead('tldv','list_meetings')).toBe(true);
    expect(allowedRead('fireflies','get_transcripts')).toBe(true);
    expect(allowedRead('higgsfield','list_models')).toBe(true);
    expect(allowedRead('linear','get_issue')).toBe(true);
  });

  it('rotates a refresh token, rejects excess access and never leaks token errors', async () => {
    http.mockResolvedValueOnce(Response.json({ access_token: 'fresh', refresh_token: 'rotated', scope: 'read', expires_in: 1800 }));
    const fresh = await exchangeGrant('linear', 'owner', 'agent', { grant_type: 'refresh_token', refresh_token: grant.refresh });
    expect(fresh.refresh).toBe('rotated');
    expect(http).toHaveBeenCalledWith('https://mcp.linear.app/token', expect.objectContaining({ redirect: 'error', method: 'POST' }));
    http.mockResolvedValueOnce(Response.json({ access_token: grant.access, scope: 'read write' }));
    await expect(exchangeGrant('linear', 'owner', 'agent', {})).rejects.toThrow(/reconnect/);
    http.mockRejectedValueOnce(new Error(grant.access));
    await expect(revokeGrant(fresh)).resolves.toBeUndefined();
  });

  it('rechecks names and schemas at approval and returns text only to review', async () => {
    const schema = { type: 'object', properties: { id: { type: 'string' } } };
    const listTools = jest.fn().mockResolvedValue({ tools: [
      { name: 'get_issue', inputSchema: schema, description: 'unsafe' },
      { name: 'list_projects', inputSchema: schema, annotations: { readOnlyHint: false } },
      { name: 'delete_issue', inputSchema: schema, annotations: { readOnlyHint: true } },
    ] });
    const callTool = jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'synthetic' }, { type: 'image', data: 'private' }], _meta: 'private' });
    const close = jest.fn().mockResolvedValue(null);
    (Client as jest.Mock).mockImplementation(() => ({ connect: jest.fn(), listTools, callTool, close }));
    const tools = await listPrivateActions(grant);
    expect(tools.map(t => t.name)).toEqual(['ac_private_linear_get_issue']);
    expect(tools[0].description).not.toContain('unsafe');
    await expect(callPrivateAction(grant, tools[0].name, {}, { id: 'sample' })).rejects.toThrow();
    await expect(callPrivateAction(grant, tools[0].name, schema, { url: 'no' })).rejects.toThrow();
    expect(callTool).not.toHaveBeenCalled();
    expect(await callPrivateAction(grant, tools[0].name, schema, { id: 'sample' })).toEqual({ content: [{ type: 'text', text: 'synthetic' }] });
    callTool.mockResolvedValueOnce({ content: [{ type: 'text', text: grant.access }] });
    await expect(callPrivateAction(grant, tools[0].name, schema, { id: 'sample' })).rejects.toThrow();
    expect(close).toHaveBeenCalledTimes(5);
  });
});
