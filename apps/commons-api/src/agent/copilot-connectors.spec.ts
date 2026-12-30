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
    expect(db.query.oauthConnection.findFirst).toHaveBeenCalledWith(expect.objectContaining({ columns: { scopes: true } }));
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
    await expect(prepareConnectorSetup(db as any, 'owner', 'instagram')).resolves.toMatchObject({ setupAvailable: false });
    expect(db.query.oauthConnection.findFirst).not.toHaveBeenCalled();
  });
});
