import { agentApproval, assertProviderDestination, hasToolScopes, needsReview, pendingWorkspaceScopes } from './connector-policy';
import { OAuthTokenInjectionService } from './oauth-token-injection.service';
import { OAuthFlowService } from './oauth-flow.service';
import { ToolInvocationService } from '~/tool/tool-invocation.service';

describe('Connector boundaries', () => {
  const google = 'https://www.googleapis.com/auth/';
  it.each(['google_workspace', 'google', 'google_oauth'])('holds %s actions for one private approval', async (oauthProviderKey) => {
    const spec = { oauthProviderKey, method: 'GET', authType: 'oauth2', baseUrl: 'https://gmail.googleapis.com', path: '/gmail/v1/users/me/messages' };
    expect(agentApproval({ isEnabled: true }, spec)).toBe('request');
    expect(agentApproval({ isEnabled: true, approvalMode: 'automatic' }, spec)).toBe('request');
    expect(agentApproval({ isEnabled: true, approvalMode: 'automatic' }, { ...spec, method: 'POST' })).toBe('request');
    expect(agentApproval({ isEnabled: true, approvalMode: 'never' }, spec)).toBe('never');
    expect(agentApproval({ isEnabled: false, approvalMode: 'automatic' }, spec)).toBe('never');
    const injection = { injectOAuthToken: jest.fn() };
    const svc = new ToolInvocationService(injection as any);
    await expect(svc.invokeDynamicTool(spec, { privateReview: true, confirmed: true },
      { approved: true, expectedConnectionId: 'c' })).rejects.toThrow(/private agent chat/);
    await expect(svc.invokeDynamicTool(spec, {}, { approved: true, privateReview: true })).rejects.toThrow(/private agent chat/);
    expect(injection.injectOAuthToken).not.toHaveBeenCalled();
  });

  it('requires every scope and respects existing broader read grants', () => {
    expect(hasToolScopes(['repo'], [])).toBe(false);
    expect(hasToolScopes(['read:user'], ['repo'])).toBe(false);
    expect(hasToolScopes([google + 'gmail.readonly'], [google + 'gmail.send'])).toBe(false);
    expect(hasToolScopes([google + 'drive.readonly'], [google + 'drive.metadata.readonly'])).toBe(true);
    expect(hasToolScopes([google + 'calendar.readonly'], [google + 'calendar.events'])).toBe(false);
    expect(hasToolScopes([google + 'calendar.events.owned.readonly'], [google + 'calendar.events.owned'])).toBe(false);
    expect(hasToolScopes([google + 'calendar.events.owned'], [google + 'calendar.events.owned.readonly'])).toBe(true);
    expect(hasToolScopes([google + 'calendar.events'], [google + 'calendar.events.owned'])).toBe(true);
    expect(hasToolScopes(['read'], ['read', 'write'])).toBe(false);
  });

  it('uses the owner choice for reads and writes and denies invalid policies', () => {
    for (const method of ['GET', 'POST']) {
      expect(agentApproval({ isEnabled: false, approvalMode: 'automatic' }, { method })).toBe('never');
      expect(agentApproval({ isEnabled: true, approvalMode: 'request' }, { method })).toBe('request');
      expect(agentApproval({ isEnabled: true, approvalMode: 'automatic' }, { method })).toBe('automatic');
      expect(() => agentApproval({ isEnabled: true, approvalMode: 'yes' }, { method })).toThrow();
    }
    expect(agentApproval({ isEnabled: true }, { method: 'POST' })).toBe('request');
  });

  it('limits token delivery to the provider origin and rejects embedded credentials', () => {
    expect(() => assertProviderDestination('github', 'https://api.github.com/user')).not.toThrow();
    for (const url of ['https://example.org/', 'http://api.github.com/', 'https://api.github.com.example.org/', 'https://u:p@api.github.com/']) {
      expect(() => assertProviderDestination('github', url)).toThrow();
    }
  });

  it('does not borrow the agent owner’s token or use a different connection', async () => {
    const connections = { getConnectionByOwner: jest.fn().mockResolvedValue(null) };
    const flow = { getFreshAccessToken: jest.fn() };
    const service = new OAuthTokenInjectionService(connections as any, flow as any);
    const request = {
      toolConfig: { authType: 'oauth2', oauthProviderKey: 'github', oauthScopes: ['repo'] },
      sessionInitiator: 'alice', agentOwnerId: 'bob', expectedConnectionId: 'alice-1',
      httpRequest: { url: 'https://api.github.com/user/repos', method: 'GET', headers: {} },
    };
    await expect(service.injectOAuthToken(request)).rejects.toThrow();
    expect(connections.getConnectionByOwner).toHaveBeenCalledTimes(1);
    expect(connections.getConnectionByOwner).toHaveBeenCalledWith('alice', 'github', 'user');
    connections.getConnectionByOwner.mockResolvedValue({ connectionId: 'alice-2', scopes: ['repo'], status: 'active' });
    await expect(service.injectOAuthToken(request)).rejects.toThrow();
    expect(flow.getFreshAccessToken).not.toHaveBeenCalled();
  });

  it('prevents model-authored approval and Gmail header injection', async () => {
    const service = new ToolInvocationService({} as any);
    const spec = { authType: 'oauth2', oauthProviderKey: 'github', method: 'POST', baseUrl: 'https://api.github.com', path: '/user/repos' };
    await expect(service.invokeDynamicTool(spec, { confirmed: true })).rejects.toThrow(/confirmation/);
    expect(needsReview({ ...spec, method: 'DELETE' })).toBe(true);
    expect(needsReview({ ...spec, method: 'GET' })).toBe(false);
    for (const key of ['to', 'cc', 'bcc']) {
      expect(() => service.applyBodyTransform('gmailRawMessage', { to: 'demo@example.org', [key]: 'a@example.org\r\nX-Test: demo' })).toThrow();
    }
  });

  it('holds pending Workspace calls before token refresh, including for previously granted accounts', async () => {
    const old = process.env.APP_ORIGIN;
    const pending = ['gmail.send', 'gmail.readonly', 'drive.metadata.readonly', 'spreadsheets.readonly',
      'calendar.events.owned', 'calendar.events.owned.readonly'].map(scope => google + scope);
    const list = google + 'calendar.calendarlist.readonly';
    const connection = { connectionId: 'test', status: 'active', scopes: [...pending, list] };
    const connections = { getConnectionByOwner: jest.fn().mockResolvedValue(connection), incrementUsage: jest.fn() };
    const flow = { getFreshAccessToken: jest.fn().mockResolvedValue('synthetic') };
    const service = new OAuthTokenInjectionService(connections as any, flow as any);
    const inject = (oauthScopes: string[]) => service.injectOAuthToken({
      toolConfig: { authType: 'oauth2', oauthProviderKey: 'google_workspace', oauthScopes },
      sessionInitiator: 'alice', expectedConnectionId: 'test',
      httpRequest: { url: 'https://www.googleapis.com/calendar/v3/users/me/calendarList', method: 'GET', headers: {} },
    });
    try {
      process.env.APP_ORIGIN = 'https://www.agentcommons.io';
      for (const scopes of [[], ...pending.map(scope => [scope]), [list, pending[0]]]) {
        await expect(inject(scopes)).rejects.toThrow(/waiting for Google verification/);
      }
      expect(flow.getFreshAccessToken).not.toHaveBeenCalled();
      expect(connections.incrementUsage).not.toHaveBeenCalled();
      await expect(inject([list])).resolves.toHaveProperty('headers.Authorization');
      process.env.APP_ORIGIN = 'https://staging.agentcommons.io';
      await expect(inject([pending[0]])).resolves.toHaveProperty('headers.Authorization');
    } finally {
      if (old === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = old;
    }
  });

  it('holds new unverified Workspace grants on the public site without changing sign-in or revoking grants', async () => {
    const scopes = ['openid', 'email', google + 'calendar.calendarlist.readonly', google + 'drive.metadata.readonly', google + 'gmail.send'];
    const origin = 'https://www.agentcommons.io';
    expect(pendingWorkspaceScopes('google_workspace', scopes, origin)).toEqual(scopes.slice(3));
    expect(pendingWorkspaceScopes('google', scopes, origin + '/')).toEqual(scopes.slice(3));
    expect(pendingWorkspaceScopes('google_oauth', scopes, 'https://staging.agentcommons.io')).toEqual([]);
    expect(pendingWorkspaceScopes('github', ['repo'], origin)).toEqual([]);
    expect(hasToolScopes(scopes, [google + 'gmail.send'])).toBe(true);

    const old = process.env.APP_ORIGIN;
    try {
      process.env.APP_ORIGIN = origin;
      const state = { createState: jest.fn() };
      const service = new OAuthFlowService({
        getProvider: async () => ({ providerKey: 'google_workspace', isActive: true, scopes: { default: scopes } }),
      } as any, {} as any, state as any);
      const params = { providerKey: 'google_workspace', userId: 'demo', redirectUri: 'https://staging.agentcommons.io/test' };
      await expect(service.initiateFlow(params)).rejects.toThrow(/verification is pending/);
      await expect(service.initiateFlow({ ...params, requestedScopes: [scopes[2], scopes[3]] })).rejects.toThrow(/verification is pending/);
      expect(state.createState).not.toHaveBeenCalled();
    } finally {
      if (old === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = old;
    }
  });

  it('restricts incremental authorization to the allowed scopes and uses PKCE', async () => {
    const states = {
      createState: jest.fn().mockResolvedValue({ stateId: 'opaque' }),
      generateCodeVerifier: () => 'verifier', generateCodeChallenge: () => 'challenge',
    };
    const provider = { getProvider: async () => ({
      providerKey: 'google_workspace', authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      scopes: { default: ['openid', 'email'], gmail: [google + 'gmail.send'] }, isActive: true,
    }) };
    const service = new OAuthFlowService(provider as any, {} as any, states as any);
    const params = { providerKey: 'google_workspace', userId: 'alice', redirectUri: 'https://example.org/oauth' };
    await expect(service.initiateFlow({ ...params, requestedScopes: [google + 'drive'] })).rejects.toThrow(/Unsupported/);
    expect(states.createState).not.toHaveBeenCalled();
    const result = await service.initiateFlow({ ...params, requestedScopes: [google + 'gmail.send'] });
    const query = new URL(result.authorizationUrl).searchParams;
    expect(query.get('code_challenge_method')).toBe('S256');
    expect(query.get('scope')).toBe('openid email ' + google + 'gmail.send');
  });
});
