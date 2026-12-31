import { OAuthConnectionService } from './oauth-connection.service';
import { OAuthController } from './oauth.controller';
import { OAuthTokenInjectionService } from './oauth-token-injection.service';
import { hasToolScopes, pendingWorkspaceScopes } from './connector-policy';

const base = 'https://www.googleapis.com/auth/';
const read = base + 'gmail.readonly';
const send = base + 'gmail.send';
const calendar = base + 'calendar.calendarlist.readonly';

function fixture() {
  const provider = { providerId: 'p', providerKey: 'google_workspace', isPlatform: true,
    scopes: { gmail: [read, send], calendar: [calendar], default: ['openid', 'email'] } };
  const providers = { getProvider: async () => provider };
  const db = { execute: jest.fn().mockResolvedValue([{ scope: read, enabled: false }, { scope: send, enabled: true }]),
    query: { oauthConnection: { findFirst: async () => ({ connectionId: 'c', status: 'active',
      ownerId: 'alice', ownerType: 'user', scopes: ['https://mail.google.com/'] }) } } };
  const service = new OAuthConnectionService(db as any, {} as any, providers as any);
  const controller = new OAuthController(providers as any, service, {} as any);
  const owner = { principal: { principalType: 'user', principalId: 'alice' }, headers: { 'x-owner-id': 'other' } } as any;
  return { service, db, controller, owner };
}

describe('Google Workspace account permissions', () => {
  it('uses the authenticated owner and only one explicit permission', async () => {
    const { service, controller, owner } = fixture();
    const save = jest.spyOn(service, 'saveWorkspacePermission');
    const selection = { scope: send, enabled: false };
    expect(await controller.setWorkspacePermission(owner, selection)).toEqual(selection);
    expect(save).toHaveBeenCalledWith('alice', selection);
    expect(await controller.workspacePermissions(owner)).toEqual({ choices: { [read]: false, [send]: true } });
  });

  it('rejects agent writes, extra fields, unknown and identity scopes', async () => {
    const { controller, owner, db } = fixture();
    for (const body of [{ scope: send, enabled: 'true' }, { scope: send, enabled: true, ownerId: 'other' },
      { scope: 'email', enabled: false }, { scope: base + 'drive', enabled: true }]) {
      await expect(controller.setWorkspacePermission(owner, body)).rejects.toThrow();
    }
    owner.principal.principalType = 'agent';
    await expect(controller.workspacePermissions(owner)).rejects.toThrow();
    await expect(controller.setWorkspacePermission(owner, { scope: read, enabled: false })).rejects.toThrow();
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('blocks reads under a legacy grant while preserving separate send permissions', async () => {
    const { service } = fixture();
    const c = await service.getConnectionByOwner('alice', 'google_oauth', 'user');
    expect(c.disabledScopes).toEqual([read]);
    expect(hasToolScopes(c.scopes, [read], c.disabledScopes)).toBe(false);
    expect(hasToolScopes(c.scopes, [send], c.disabledScopes)).toBe(true);
    expect(hasToolScopes([], [send], [])).toBe(false);
    expect(pendingWorkspaceScopes('google_workspace', [read, send], 'https://www.agentcommons.io')).toEqual([read, send]);
  });

  it('rechecks local blocks after refresh and before a request leaves the service', async () => {
    const c = { connectionId: 'c', status: 'active', scopes: [calendar] };
    const accounts = { getConnectionByOwner: jest.fn().mockResolvedValueOnce(c)
      .mockResolvedValue({ ...c, disabledScopes: [calendar] }), incrementUsage: jest.fn() };
    const tokens = { getFreshAccessToken: jest.fn().mockResolvedValue('private') };
    const injection = new OAuthTokenInjectionService(accounts as any, tokens as any);
    const request = () => injection.injectOAuthToken({ sessionInitiator: 'alice',
      toolConfig: { authType: 'oauth2', oauthProviderKey: 'google_workspace', oauthScopes: [calendar] },
      httpRequest: { url: 'https://www.googleapis.com/calendar/v3/users/me/calendarList', method: 'GET', headers: {} } });
    await expect(request()).rejects.toThrow();
    await expect(request()).rejects.toThrow();
    expect(tokens.getFreshAccessToken).toHaveBeenCalledTimes(1);
    expect(accounts.incrementUsage).not.toHaveBeenCalled();
  });
});
