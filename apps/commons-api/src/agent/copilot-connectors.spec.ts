import { prepareConnectorSetup } from './copilot-connectors';

describe('Copilot connector setup cards', () => {
  const id = '66c15f4d-b8ff-4ec8-8bb3-52aa42062be2';
  const fixture = () => ({
    query: {
      agent: { findFirst: jest.fn().mockResolvedValue({ owner: 'former', ownerUserId: 'owner' }) },
      oauthProvider: { findFirst: jest.fn().mockResolvedValue({ isActive: true, providerId: 'provider', scopes: {} }) },
      oauthConnection: { findFirst: jest.fn().mockResolvedValue({ scopes: [], email: 'private', lastError: 'private' }) },
    },
  });

  it('uses an owned target, excludes account data and cannot initiate consent', async () => {
    const db = fixture();
    const setup = await prepareConnectorSetup(db as any, 'owner', 'github', id);
    expect(setup).toMatchObject({ connectorSetup: { catalogId: 'oauth:github', agentId: id },
      setupAvailable: true, accountLinked: true, studioUrl: `/studio/agents/${id}?section=tools&app=oauth%3Agithub` });
    expect(JSON.stringify(setup)).not.toMatch(/private|token|authorizationUrl|connectionId/);
    expect(db.query.oauthConnection.findFirst).toHaveBeenCalledWith(expect.objectContaining({ columns: { status: true } }));
  });
  it('reports pending Google actions even on an account that previously granted them', async () => {
    const db = fixture();
    const old = process.env.APP_ORIGIN;
    const scope = 'https://www.googleapis.com/auth/gmail.readonly';
    db.query.oauthProvider.findFirst.mockResolvedValue({ isActive: true, providerId: 'id', scopes: { gmail: [scope] } });
    db.query.oauthConnection.findFirst.mockResolvedValue({ status: 'active', scopes: [scope] });
    try {
      process.env.APP_ORIGIN = 'https://www.agentcommons.io';
      await expect(prepareConnectorSetup(db as any, 'owner', 'gmail')).resolves.toMatchObject({
        pendingPermissions: [scope], accountLinked: true,
        gmailAccess: expect.objectContaining({ read: 'awaiting Google verification' }),
      });
    } finally {
      if (old === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = old;
    }
  });
  it('checks Gmail account, assignment and per-action review without exposing account details', async () => {
    const old = process.env.APP_ORIGIN;
    const read = 'https://www.googleapis.com/auth/gmail.readonly';
    const send = 'https://www.googleapis.com/auth/gmail.send';
    const db = fixture();
    const execute = jest.fn().mockResolvedValue([{ scope: send }]);
    const findMany = jest.fn().mockResolvedValue([{
      isEnabled: true, approvalMode: 'request',
      tool: { ownerType: 'platform', visibility: 'platform', name: 'google_gmail_search_messages',
        apiSpec: { oauthProviderKey: 'google_workspace', authType: 'oauth2', oauthScopes: [read] } },
    }]);
    const request = () => prepareConnectorSetup({ execute, query: {
      ...db.query, agentTool: { findMany },
    } } as any, 'owner', 'gmail', id);
    try {
      process.env.APP_ORIGIN = 'https://staging.agentcommons.io';
      db.query.oauthConnection.findFirst.mockResolvedValue({ scopes: ['https://mail.google.com/'], email: 'address@example.org' });
      const result = await request();
      expect(result.gmailAccess).toEqual({
        search: 'requires private approval for each request',
        read: 'not enabled for this agent', send: 'turned off in Account access',
      });
      expect(JSON.stringify(result)).not.toMatch(/address@example|mail\.google\.com/);
      db.query.oauthConnection.findFirst.mockResolvedValue({ scopes: [send] });
      expect((await request()).gmailAccess?.read).toBe('Google permission required');
      db.query.oauthConnection.findFirst.mockResolvedValue(undefined);
      expect((await request()).gmailAccess?.read).toBe('connect Google first');
    } finally {
      if (old === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = old;
    }
  });
  it('rejects arbitrary destinations and stale agent owners before reading any grants', async () => {
    const db = fixture();
    await expect(prepareConnectorSetup(db as any, 'former', 'gmail', id)).rejects.toThrow();
    await expect(prepareConnectorSetup(db as any, 'owner', 'constructor' as any)).rejects.toThrow();
    await expect(prepareConnectorSetup(db as any, 'owner', 'https://example.org' as any)).rejects.toThrow();
    expect(db.query.oauthProvider.findFirst).not.toHaveBeenCalled();
  });
  it('distinguishes webhook setup from a pending platform integration', async () => {
    const db = fixture();
    db.query.oauthProvider.findFirst.mockResolvedValue(undefined);
    await expect(prepareConnectorSetup(db as any, 'owner', 'slack_channel')).resolves.toMatchObject({
      setupAvailable: true, connectorSetup: { catalogId: 'channel:slack' },
    });
    await expect(prepareConnectorSetup(db as any, 'owner', 'slack')).resolves.toMatchObject({
      setupAvailable: true, connectorSetup: { catalogId: 'channel:slack' },
    });
    await expect(prepareConnectorSetup(db as any, 'owner', 'higgsfield')).resolves.toMatchObject({
      setupAvailable: true, connectorSetup: { catalogId: 'media:higgsfield' },
    });
    await expect(prepareConnectorSetup(db as any, 'owner', 'instagram')).resolves.toMatchObject({ setupAvailable: false });
    expect(db.query.oauthConnection.findFirst).not.toHaveBeenCalled();
  });
});
