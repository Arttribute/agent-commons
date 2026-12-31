import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { EncryptionService } from '~/modules/encryption';
import { safeFetch } from '~/utils/safe-fetch';
import { beginRecall, downloadRecallValue, provisionRecall, readSetup } from './recall-setup';
import { McpServerService } from './mcp-server.service';

jest.mock('~/utils/safe-fetch', () => ({ safeFetch: jest.fn() }));
const mockCall = jest.fn();
const mockClose = jest.fn().mockResolvedValue(undefined);
jest.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: class { connect = async () => {}; callTool = mockCall; close = mockClose; },
}));
jest.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({ StreamableHTTPClientTransport: class {} }));
const http = safeFetch as jest.Mock;
const origin = 'https://us-west-2.recall.ai';
const agent = randomUUID();
const user = 'owner';
const secret = 'whsec_' + randomBytes(32).toString('base64');

describe('Recall workspace authorization', () => {
  jest.setTimeout(30000);
  const env = process.env.APP_ENV;
  const key = process.env.TOOL_KEY_ENCRYPTION_MASTER;
  let encryption: EncryptionService;
  beforeAll(() => {
    process.env.TOOL_KEY_ENCRYPTION_MASTER = randomBytes(32).toString('hex');
    process.env.APP_ENV = 'staging';
    encryption = new EncryptionService();
  });
  beforeEach(() => { http.mockReset(); mockCall.mockReset(); });
  afterAll(() => {
    if (key === undefined) delete process.env.TOOL_KEY_ENCRYPTION_MASTER; else process.env.TOOL_KEY_ENCRYPTION_MASTER = key;
    if (env === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = env;
  });

  const start = () => {
    const { ticket, authorizationUrl } = beginRecall(encryption, user, agent, 'us-west-2');
    const url = new URL(authorizationUrl);
    return { url, body: { ticket, state: url.searchParams.get('state'), code: 'synthetic' } };
  };

  it('binds PKCE and the encrypted ticket to region, owner, target, callback and expiry', () => {
    const { url, body } = start();
    expect(url.origin).toBe(origin);
    expect(url.searchParams.get('scope')).toBe('mcp.dev.api_keys.create mcp.dev.credentials.read');
    expect(url.searchParams.get('redirect_uri')).toBe('https://staging.agentcommons.io/api/meetings/recall');
    const session = readSetup(encryption, user, agent, body);
    expect(url.searchParams.get('code_challenge')).toBe(createHash('sha256').update(session.verifier).digest('base64url'));
    expect(body.ticket).not.toContain(session.verifier);
    expect(() => beginRecall(encryption, user, agent, 'constructor')).toThrow();
    expect(() => readSetup(encryption, 'someone', agent, body)).toThrow();
    expect(() => readSetup(encryption, user, 'other-agent', body)).toThrow();
    expect(() => readSetup(encryption, user, agent, { ...body, state: start().body.state })).toThrow();
    expect(() => readSetup(encryption, user, agent, { ...body, ticket: 'fake' })).toThrow();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(session.until + 1);
    try { expect(() => readSetup(encryption, user, agent, body)).toThrow(); } finally { clock.mockRestore(); }
  });

  it('rejects foreign downloads and never retries a write or surfaces provider secrets', async () => {
    for (const file of [origin + '.invalid/key', 'https://bad@us-west-2.recall.ai/key', 'http://us-west-2.recall.ai/key']) {
      await expect(downloadRecallValue(origin, file, 'secret')).rejects.toThrow();
    }
    expect(http).not.toHaveBeenCalled();
    const setup = readSetup(encryption, user, agent, start().body);
    http.mockResolvedValueOnce(Response.json({ access_token: 'token' })).mockResolvedValueOnce(Response.json({ webhook_verification_secret: secret }));
    mockCall.mockResolvedValueOnce({ structuredContent: { download_url: origin + '/secret' } })
      .mockRejectedValueOnce(new Error('synthetic confidential failure'));
    await expect(provisionRecall(setup)).rejects.toThrow(/^Recall setup was not confirmed/);
    expect(mockCall).toHaveBeenCalledTimes(2);
    expect(mockClose).toHaveBeenCalled();
  });

  it('takes the secret before creating the key and discards auxiliary credentials', async () => {
    const setup = readSetup(encryption, user, agent, start().body);
    http.mockResolvedValueOnce(Response.json({ access_token: 'synthetic', refresh_token: 'discard' }))
      .mockResolvedValueOnce(Response.json({ webhook_verification_secret: secret }))
      .mockResolvedValueOnce(Response.json({ api_key: 'synthetic-key', request_signing_secret: 'discard' }));
    mockCall.mockResolvedValueOnce({ content: [{ type: 'text', text: JSON.stringify({ download_url: origin + '/secret' }) }] })
      .mockResolvedValueOnce({ structuredContent: { download_url: origin + '/api-key' } });
    await expect(provisionRecall(setup)).resolves.toEqual({ provider: 'recall', region: 'us-west-2', apiKey: 'synthetic-key', verificationSecret: secret });
    expect(mockCall.mock.calls.map(([v]) => v.name)).toEqual(['get_webhook_verification_secret', 'create_api_key']);
    expect(http.mock.calls.every(([, options]) => options.redirect === 'error')).toBe(true);
    expect(http.mock.calls[1][1].headers.Authorization).toBeUndefined();
  });

  it('rechecks both owners, disallows chained links and invalidates a disconnected source', async () => {
    const pg = new PGlite();
    try {
      await pg.exec(`create table agent(agent_id text primary key, name text, owner_user_id text, owner text);
        create table mcp_server(server_id uuid primary key,owner_id text,owner_type text,status text,
          connection_type text,is_public boolean,connection_config jsonb);
        insert into agent values ('source','Olive','owner',null), ('chain','Test','owner',null);`);
      const id = randomUUID();
      const seal = (body: object) => ({ sealed: encryption.encrypt(JSON.stringify(body)) });
      const ref = { provider: 'recall', sourceServerId: id, linkedBy: user };
      const credentials = { provider: 'recall', region: 'us-west-2', apiKey: 'synthetic-only', linkedBy: user, verificationSecret: secret };
      await pg.query(`insert into mcp_server values ($1,'source','agent','connected','meeting-api',false,$2),
        ($3,'chain','agent','connected','meeting-api',false,$4)`, [id, JSON.stringify(seal(credentials)), randomUUID(), JSON.stringify(seal(ref))]);
      const sql = drizzle(pg);
      const current = { ownerUserId: user, name: 'Cedar' };
      const service = new McpServerService({ select: sql.select.bind(sql), query: { agent: { findFirst: async () => current } } } as any, encryption);
      const target = { ownerId: agent, ownerType: 'agent', isPublic: false, connectionType: 'meeting-api', connectionConfig: seal(ref) } as any;
      await expect(service.meetingConnections(user, agent)).resolves.toEqual([
        { sourceServerId: id, agentName: 'Olive', region: 'us-west-2', spokenControls: true }]);
      await expect(service.meetingConnections('other', agent)).resolves.toEqual([]);
      await expect(service.meetingConnections(user, 'source')).resolves.toEqual([]);
      await expect(service.createServer({ ownerType: 'agent', ownerId: agent, callerId: user, dto: {
        name: 'mixed', connectionType: 'meeting-api', isPublic: false,
        connectionConfig: { provider: 'recall', sourceServerId: id, apiKey: 'unexpected' },
      } })).rejects.toThrow(/Choose one/);
      await expect(service.meetingAccount(target)).resolves.toMatchObject({ agentId: agent, botName: 'AI transcription - Cedar', apiKey: credentials.apiKey });
      current.ownerUserId = 'other';
      await expect(service.meetingAccount(target)).rejects.toThrow();
      current.ownerUserId = user;
      await pg.exec("update agent set owner_user_id='other' where agent_id='source'");
      await expect(service.meetingAccount(target)).rejects.toThrow();
      await pg.exec("update agent set owner_user_id='owner';update mcp_server set status='disconnected'");
      await expect(service.meetingAccount(target)).rejects.toThrow();
    } finally { await pg.close(); }
  });
});
