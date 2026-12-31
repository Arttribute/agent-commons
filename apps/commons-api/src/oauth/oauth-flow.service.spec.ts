import { Client } from '@modelcontextprotocol/sdk/client/index.js';
jest.mock('@modelcontextprotocol/sdk/client/index.js', () => ({ Client: jest.fn() }));
jest.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({ StreamableHTTPClientTransport: jest.fn() }));
import { OAuthFlowService } from './oauth-flow.service';

describe('OAuthFlowService X OAuth', () => {
  const provider = {
    providerId: 'provider-x',
    providerKey: 'x',
    displayName: 'X (Twitter)',
    isActive: true,
    authUrl: 'https://x.com/i/oauth2/authorize',
    tokenUrl: 'https://api.x.com/2/oauth2/token',
    userInfoUrl: 'https://api.x.com/2/users/me',
    clientId: 'x-client',
    scopes: {
      default: ['tweet.read', 'users.read', 'offline.access'],
      publish: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
    },
    authorizationParams: {},
    tokenParams: {},
  };
  const providerService = {
    getProvider: jest.fn().mockResolvedValue(provider),
    getProviderById: jest.fn().mockResolvedValue(provider),
    getDecryptedClientSecret: jest.fn().mockResolvedValue('x-secret'),
  };
  const connectionService = {
    createConnection: jest
      .fn()
      .mockResolvedValue({ connectionId: 'connection-x' }),
  };
  const stateService = {
    generateCodeVerifier: jest.fn().mockReturnValue('verifier'),
    generateCodeChallenge: jest.fn().mockResolvedValue('challenge'),
    createState: jest.fn().mockResolvedValue({ stateId: 'state-x' }),
    consumeState: jest.fn().mockResolvedValue({
      ownerId: 'user-1',
      providerId: 'provider-x',
      socialAgentId: 'agent-1',
      redirectUri: 'https://staging.agentcommons.io/api/oauth/callback/x',
      requestedScopes: [
        'tweet.read',
        'tweet.write',
        'users.read',
        'offline.access',
      ],
      codeVerifier: 'verifier',
    }),
  };
  const originalFetch = global.fetch;
  let service: OAuthFlowService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OAuthFlowService(
      providerService as any,
      connectionService as any,
      stateService as any,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('reserves write consent for a dedicated agent profile', async () => {
    await expect(service.initiateFlow({
      userId: 'user-1', providerKey: 'x', requestedScopes: ['tweet.write'],
      redirectUri: 'https://staging.agentcommons.io/api/oauth/callback/x',
    })).rejects.toThrow();
    expect(stateService.createState).not.toHaveBeenCalled();
  });

  it('creates an X authorization URL with PKCE and offline access', async () => {
    const result = await service.initiateFlow({
      userId: 'user-1',
      providerKey: 'x',
      socialAgentId: 'agent-1',
      requestedScopes: [
        'tweet.read',
        'tweet.write',
        'users.read',
        'offline.access',
      ],
      redirectUri: 'https://staging.agentcommons.io/api/oauth/callback/x',
    });

    const url = new URL(result.authorizationUrl);
    expect(url.origin + url.pathname).toBe('https://x.com/i/oauth2/authorize');
    expect(url.searchParams.get('scope')).toBe(
      'tweet.read tweet.write users.read offline.access',
    );
    expect(url.searchParams.get('code_challenge')).toBe('challenge');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('exchanges the code with confidential-client Basic auth and stores the X identity', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    global.fetch = jest.fn(async (url: any, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (String(url).includes('/oauth2/token')) {
        return {
          ok: true,
          json: async () => ({
            access_token: 'access',
            refresh_token: 'refresh',
            expires_in: 7200,
            scope: 'tweet.read tweet.write users.read offline.access',
          }),
        } as any;
      }
      return {
        ok: true,
        json: async () => ({
          data: { id: '42', name: 'Agent Commons', username: 'agentcommons' },
        }),
      } as any;
    }) as any;

    await service.handleCallback({
      code: 'authorization-code',
      state: 'state-x',
      redirectUri: 'https://ignored.example/callback',
    });

    const tokenRequest = requests[0];
    expect(
      (tokenRequest.init?.headers as Record<string, string>).Authorization,
    ).toBe(`Basic ${Buffer.from('x-client:x-secret').toString('base64')}`);
    const body = new URLSearchParams(String(tokenRequest.init?.body));
    expect(body.get('code_verifier')).toBe('verifier');
    expect(body.has('client_id')).toBe(false);
    expect(body.has('client_secret')).toBe(false);
    expect(connectionService.createConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerType: 'agent', ownerId: 'agent-1', providerMetadata: { socialOwner: 'user-1' },
        providerUserId: '42',
        providerUserName: 'agentcommons',
        refreshToken: 'refresh',
      }),
    );
  });
});

describe('OAuthFlowService GitHub OAuth', () => {
  const provider = {
    providerId: 'provider-github',
    providerKey: 'github',
    displayName: 'GitHub',
    isActive: true,
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    revokeUrl: 'https://api.github.com/applications/{client_id}/token',
    userInfoUrl: 'https://api.github.com/user',
    clientId: 'github-client',
    scopes: { default: ['read:user', 'user:email'] },
    authorizationParams: {},
    tokenParams: {},
  };
  const providerService = {
    getProvider: jest.fn().mockResolvedValue(provider),
    getProviderById: jest.fn().mockResolvedValue(provider),
    getDecryptedClientSecret: jest.fn().mockResolvedValue('github-secret'),
  };
  const connectionService = {
    createConnection: jest
      .fn()
      .mockResolvedValue({ connectionId: 'connection-github' }),
    getConnection: jest.fn().mockResolvedValue({
      connectionId: 'connection-github',
      providerId: 'provider-github',
      status: 'active',
    }),
    getDecryptedTokens: jest.fn().mockResolvedValue({
      accessToken: 'github-access',
    }),
    deleteConnection: jest.fn().mockResolvedValue(undefined),
  };
  const stateService = {
    consumeState: jest.fn().mockResolvedValue({
      ownerId: 'user-1',
      providerId: 'provider-github',
      redirectUri: 'https://staging.agentcommons.io/api/oauth/callback/github',
      requestedScopes: ['read:user', 'user:email', 'repo'],
    }),
  };
  const originalFetch = global.fetch;
  let service: OAuthFlowService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OAuthFlowService(
      providerService as any,
      connectionService as any,
      stateService as any,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('stores a GitHub OAuth App identity without fetching private email or inventing a refresh token', async () => {
    global.fetch = jest.fn(async (url: any) => {
      if (String(url).includes('/login/oauth/access_token')) {
        return {
          ok: true,
          json: async () => ({
            access_token: 'github-access',
            scope: 'read:user,user:email,repo',
            token_type: 'bearer',
          }),
        } as any;
      }
      if (String(url).endsWith('/user/emails')) {
        return {
          ok: true,
          json: async () => [
            {
              email: 'octocat@github.test',
              primary: true,
              verified: true,
            },
          ],
        } as any;
      }
      return {
        ok: true,
        json: async () => ({ id: 1, login: 'octocat', email: null }),
      } as any;
    }) as any;

    await service.handleCallback({
      code: 'authorization-code',
      state: 'state-github',
      redirectUri: 'https://ignored.example/callback',
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(connectionService.createConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        accessToken: 'github-access',
        refreshToken: undefined,
        providerUserId: '1',
        providerUserName: 'octocat',
        providerUserEmail: null,
      }),
    );
  });

  it('rejects a callback route that does not match the provider in state before exchanging the code', async () => {
    global.fetch = jest.fn() as any;

    await expect(
      service.handleCallback({
        code: 'authorization-code',
        state: 'state-github',
        redirectUri: 'https://ignored.example/callback',
        expectedProviderKey: 'slack',
      }),
    ).rejects.toThrow('OAuth callback provider does not match state');

    expect(global.fetch).not.toHaveBeenCalled();
    expect(connectionService.createConnection).not.toHaveBeenCalled();
  });

  it('revokes a GitHub token through the OAuth application endpoint before deleting locally', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 204 })) as any;

    await service.revokeToken('connection-github');

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.github.com/applications/github-client/token',
      expect.objectContaining({
        method: 'DELETE',
        headers: expect.objectContaining({
          Authorization: `Basic ${Buffer.from(
            'github-client:github-secret',
          ).toString('base64')}`,
        }),
        body: JSON.stringify({ access_token: 'github-access' }),
      }),
    );
    expect(connectionService.deleteConnection).toHaveBeenCalledWith(
      'connection-github',
    );
  });
});

describe('OAuthFlowService token recovery', () => {
  const provider = {
    providerId: 'provider-slack',
    providerKey: 'slack',
    clientId: 'slack-client',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    tokenParams: {},
  };
  const providerService = {
    getProviderById: jest.fn().mockResolvedValue(provider),
    getDecryptedClientSecret: jest.fn().mockResolvedValue('slack-secret'),
  };
  const connectionService = {
    withRefreshLock: jest.fn(
      async (_id: string, operation: () => Promise<any>) => operation(),
    ),
    getConnection: jest.fn().mockResolvedValue({
      connectionId: 'connection-slack',
      providerId: 'provider-slack',
      status: 'error',
      accessTokenExpiresAt: new Date(0),
    }),
    getDecryptedTokens: jest.fn().mockResolvedValue({
      accessToken: 'expired-access',
      refreshToken: 'rotating-refresh',
    }),
    updateConnectionTokens: jest.fn().mockResolvedValue(undefined),
    recordError: jest.fn().mockResolvedValue(undefined),
  };
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('allows an error connection with a refresh token to recover', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        access_token: 'fresh-access',
        refresh_token: 'rotated-refresh',
        expires_in: 43_200,
      }),
    })) as any;
    const service = new OAuthFlowService(
      providerService as any,
      connectionService as any,
      {} as any,
    );

    await expect(
      service.refreshAccessToken('connection-slack'),
    ).resolves.toMatchObject({ accessToken: 'fresh-access' });

    expect(connectionService.getDecryptedTokens).toHaveBeenCalledWith(
      'connection-slack',
      { allowInactive: true },
    );
    expect(connectionService.updateConnectionTokens).toHaveBeenCalledWith(
      'connection-slack',
      expect.objectContaining({
        accessToken: 'fresh-access',
        refreshToken: 'rotated-refresh',
      }),
    );
  });
});


describe('HubSpot MCP approval and token privacy', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });
  it('requires a protected catalog request and a PKCE-bound portal and user before saving', async () => {
    const client = { connect: jest.fn(), close: jest.fn().mockResolvedValue(undefined),
      listTools: jest.fn().mockResolvedValue({ tools: [] }), callTool: jest.fn() };
    (Client as jest.Mock).mockImplementation(() => client);
    const provider = { providerId: 'hubspot-mcp-provider', providerKey: 'hubspot_mcp', isActive: true, clientId: 'client', authUrl: 'https://mcp.hubspot.com/oauth/authorize/user', tokenUrl: 'https://mcp.hubspot.com/oauth/v3/token', userInfoUrl: 'https://mcp.hubspot.com/oauth/v3/token/introspect', scopes: { default: [] }, authorizationParams: { resource: 'https://mcp.hubspot.com' } };
    const providers = { getProvider: jest.fn().mockResolvedValue(provider), getProviderById: jest.fn().mockResolvedValue(provider), getDecryptedClientSecret: jest.fn().mockResolvedValue('secret') };
    const connections = {
      createConnection: jest.fn().mockResolvedValue({ connectionId: 'connection' }),
      getConnection: jest.fn().mockResolvedValue({ providerId: provider.providerId, status: 'active', providerUserId: '12:34' }),
      getDecryptedTokens: jest.fn().mockResolvedValue({ refreshToken: 'refresh' }),
      recordError: jest.fn(), updateConnectionTokens: jest.fn(),
      withRefreshLock: async (_id: string, run: () => Promise<unknown>) => run(),
    };
    const states = { generateCodeVerifier: jest.fn().mockReturnValue('verifier'), generateCodeChallenge: jest.fn().mockResolvedValue('challenge'), createState: jest.fn().mockResolvedValue({ stateId: 'state' }), consumeState: jest.fn().mockResolvedValue({ providerId: provider.providerId, ownerId: 'user-1', requestedScopes: [], redirectUri: 'https://staging.agentcommons.io/api/oauth/callback/hubspot_mcp', codeVerifier: 'verifier' }) };
    const service = new OAuthFlowService(providers as any, connections as any, states as any);
    const approval = await service.initiateFlow({ userId: 'user-1', providerKey: 'hubspot_mcp', redirectUri: 'https://staging.agentcommons.io/api/oauth/callback/hubspot_mcp' });
    const url = new URL(approval.authorizationUrl);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe('challenge');
    expect(url.searchParams.get('resource')).toBe('https://mcp.hubspot.com');
    expect(url.searchParams.has('client_secret')).toBe(false);
    const grant = { access_token: 'access', refresh_token: 'refresh', hub_id: 12, user_id: 34, expires_in: 1800,
      scopes: ['crm.objects.contacts.read'], signed_access_token: { value: 'private' } };
    const request = jest.fn().mockImplementation(async () => ({ ok: true, json: async () => grant }));
    global.fetch = request as any;
    const finish = () => service.handleCallback({ code: 'code', state: 'state', redirectUri: 'https://ignored.example', expectedProviderKey: 'hubspot_mcp' });
    await finish();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe(provider.tokenUrl);
    const body = new URLSearchParams(request.mock.calls[0][1].body);
    expect(body.get('code_verifier')).toBe('verifier');
    expect(body.get('client_secret')).toBe('secret');
    expect(client.listTools).toHaveBeenCalledTimes(1);
    expect(client.close).toHaveBeenCalledTimes(1);
    expect(client.callTool).not.toHaveBeenCalled();
    const stored = connections.createConnection.mock.calls[0][0];
    expect(stored.scopes).toEqual(['crm.objects.contacts.read']);
    expect(stored.providerUserId).toBe('12:34');
    expect(stored.providerUserEmail).toBeUndefined();
    expect(stored.providerMetadata).not.toHaveProperty('token');
    expect(stored.providerMetadata).not.toHaveProperty('signed_access_token');

    client.listTools.mockRejectedValueOnce(new Error('401 private response'));
    await expect(finish()).rejects.toThrow(/^HubSpot could not confirm access/);
    expect(client.close).toHaveBeenCalledTimes(2);
    request.mockResolvedValueOnce({ ok: true, json: async () => ({ ...grant, user_id: undefined }) });
    await expect(finish()).rejects.toThrow(/verify the HubSpot account/);
    expect(connections.createConnection).toHaveBeenCalledTimes(1);

    request.mockResolvedValueOnce({ ok: true, json: async () => ({ ...grant, hub_id: 13 }) });
    await expect(service.refreshAccessToken('connection')).rejects.toThrow(/access changed/);
    expect(connections.updateConnectionTokens).not.toHaveBeenCalled();
    expect(client.listTools).toHaveBeenCalledTimes(2);
    await service.refreshAccessToken('connection');
    expect(client.listTools).toHaveBeenCalledTimes(3);
    expect(connections.updateConnectionTokens).toHaveBeenCalledTimes(1);
    expect(client.callTool).not.toHaveBeenCalled();
  });
});

describe('private meeting OAuth', () => {
  const original = global.fetch;
  afterEach(() => { global.fetch = original; });
  it.each(['zoom', 'teams'])('binds %s to its identity and requested actions only', async key => {
    const zoom = key === 'zoom';
    const identity = zoom ? 'user:read:user' : 'User.Read';
    const permission = zoom ? 'meeting:read:meeting' : 'OnlineMeetings.Read';
    const defaults = zoom ? [identity] : [identity, 'offline_access'];
    const provider = { providerId: 'p', providerKey: key, isActive: true, authUrl: 'https://example.test/auth',
      userInfoUrl: 'https://example.test/me', tokenUrl: 'https://example.test/token', clientId: 'test',
      scopes: { default: defaults, read: [permission] } };
    const redirectUri = 'https://staging.agentcommons.io/api/oauth/callback/' + key;
    const state = { stateId: 's', ownerId: 'owner', providerId: 'p', redirectUri,
      requestedScopes: [...defaults, permission], codeVerifier: zoom ? undefined : 'verifier' };
    const save = jest.fn().mockResolvedValue({ connectionId: 'test' });
    const service = new OAuthFlowService({
      getProvider: async () => provider, getProviderById: async () => provider, getDecryptedClientSecret: async () => 'secret',
    } as any, { createConnection: save } as any, {
      generateCodeVerifier: () => 'verifier', generateCodeChallenge: async () => 'challenge',
      createState: async () => state, consumeState: async () => state,
    } as any);
    const result = await service.initiateFlow({ userId: 'owner', providerKey: key, requestedScopes: [permission], redirectUri });
    const query = new URL(result.authorizationUrl).searchParams;
    expect(query.get('scope')).toBe(zoom ? identity : state.requestedScopes.join(' '));
    expect(query.get('optional_scope')).toBe(zoom ? permission : null);
    expect(query.get('code_challenge_method')).toBe(zoom ? null : 'S256');
    const scope = zoom ? identity + ' meeting:write:meeting' : 'https://graph.microsoft.com/User.Read OnlineMeetings.Read Calendars.ReadWrite';
    const fetch = jest.fn().mockResolvedValueOnce(Response.json({ access_token: 'synthetic', scope }))
      .mockResolvedValueOnce(Response.json({ id: 'host', email: 'unneeded', mail: 'unneeded' }));
    global.fetch = fetch;
    await service.handleCallback({ code: 'example', state: 's', redirectUri });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'owner', providerUserId: 'host',
      providerUserEmail: undefined, scopes: zoom ? [identity] : [identity, permission] }));
    if (zoom) expect(fetch.mock.calls[0][1].headers.Authorization).toMatch(/^Basic /);
    else expect(fetch.mock.calls[0][1].body).toContain('code_verifier=verifier');
  });
});
