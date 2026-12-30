import { SocialAccountService } from './social-account.service';
import { networks } from './social-profile';

describe('Agent social ownership', () => {
  const setup = () => {
    const tool = { mcpToolId: 't', toolName: networks.x.action, isActive: true, approvalMode: 'request' };
    const server = { serverId: 's', ownerType: 'agent', ownerId: 'agent', connectionType: 'social-x',
      status: 'connected', isPublic: false, tools: [tool], connectionConfig: { sealed: {} } };
    const grant = { providerMetadata: { socialOwner: 'owner' }, provider: { isActive: true }, status: 'active',
      connectionId: 'grant', providerUserId: '1', providerUserName: 'news', scopes: networks.x.scopes };
    const db = { query: { agent: { findFirst: async () => ({ ownerUserId: 'owner', owner: 'old' }) },
      mcpServer: { findFirst: async () => server } } };
    const flow = { getFreshAccessToken: jest.fn(), revokeToken: jest.fn() };
    const providers = { listProviders: async () => [{ providerKey: 'x', isPlatform: true, isActive: false }] };
    const connections = { getConnectionByOwner: jest.fn().mockResolvedValue(grant) };
    const encryption = { decrypt: () => JSON.stringify({ connectionId: 'grant', profileId: '1', handle: 'news' }) };
    const service = new SocialAccountService(db as any, connections as any, providers as any, flow as any, encryption as any);
    const post = { actionId: 't', toolName: tool.toolName, ownerId: 'owner', mode: 'request', args: { text: 'Hello' } };
    return { flow, grant, connections, server, post, tool, service };
  };

  it('fails closed for stale owners, automatic publishing and missing confirmation', async () => {
    const { service, connections, flow } = setup();
    await expect(service.list('old', 'agent')).rejects.toThrow();
    await expect(service.permission('owner', 'agent', 'x', 'automatic', true)).rejects.toThrow();
    await expect(service.permission('owner', 'agent', 'x', 'request', 'true')).rejects.toThrow();
    expect(connections.getConnectionByOwner).not.toHaveBeenCalled();
    expect(flow.getFreshAccessToken).not.toHaveBeenCalled();
  });

  it('allows the owner to disconnect a disabled provider without exposing its grant', async () => {
    const { service, flow } = setup();
    const { profiles } = await service.list('owner', 'agent');
    expect(profiles[0]).toMatchObject({ enabled: false, connected: true, handle: 'news', approvalMode: 'never' });
    expect(JSON.stringify(profiles)).not.toContain('grant');
    await service.disconnect('owner', 'agent', 'x');
    expect(flow.revokeToken).toHaveBeenCalledWith('grant');
  });

  it('does not send an old approval to a new account or a disabled action', async () => {
    const { service, flow, server, grant, post, tool } = setup();
    const publish = () => service.publish(server as any, post);
    grant.connectionId = 'other';
    await expect(publish()).rejects.toThrow();
    grant.connectionId = 'grant';
    tool.isActive = false;
    await expect(publish()).rejects.toThrow();
    tool.isActive = true;
    post.mode = 'automatic';
    await expect(publish()).rejects.toThrow();
    post.mode = 'request';
    grant.providerMetadata.socialOwner = 'old';
    await expect(publish()).rejects.toThrow();
    expect(flow.getFreshAccessToken).not.toHaveBeenCalled();
  });
});
