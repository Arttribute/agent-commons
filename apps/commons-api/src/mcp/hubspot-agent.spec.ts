import { McpServerService } from './mcp-server.service';
import { McpToolDiscoveryService } from './mcp-tool-discovery.service';
import { McpServerController } from './mcp-server.controller';

jest.mock('~/oauth/managed-mcp.service', () => ({ ManagedMcpService: class {} }));

describe('HubSpot agent permissions', () => {
  const connectionId = '00000000-0000-4000-8000-000000000007';
  it('pins a private grant without accepting endpoints or returning credentials', async () => {
    const values = jest.fn((row) => ({ returning: async () => [{ serverId: 'fixture', ...row }] }));
    const encrypt = jest.fn(() => ({ encryptedValue: 'encrypted', iv: 'iv', tag: 'tag' }));
    const store = new McpServerService({ insert: () => ({ values }) } as any, {
      encrypt, decrypt: () => JSON.stringify({ connectionId }),
    } as any);
    const dto = {
      connectionType: 'hubspot-mcp' as const, name: 'anything',
      connectionConfig: { connectionId, url: 'https://example.invalid', apiKey: 'do-not-keep' },
    };
    const params = { ownerType: 'agent' as const, ownerId: 'agent', dto };
    await expect(store.createServer({ ...params, ownerType: 'user' })).rejects.toThrow();
    await expect(store.createServer({ ...params, dto: { ...dto, isPublic: true } })).rejects.toThrow();
    await expect(store.createServer({ ...params, dto: { ...dto, connectionConfig: {} } })).rejects.toThrow();
    const response = await store.createServer(params);
    expect(response).toMatchObject({ name: 'HubSpot MCP', isPublic: false, presetId: 'oauth:hubspot-mcp', connectionConfig: {} });
    expect(encrypt).toHaveBeenCalledWith(JSON.stringify({ connectionId }));
    expect(JSON.stringify([response, values.mock.calls])).not.toContain(connectionId);
  });

  function setup() {
    const server = { ownerType: 'agent', ownerId: 'agent', connectionType: 'hubspot-mcp', serverId: 'server',
      isPublic: false, name: 'HubSpot MCP', connectionConfig: { sealed: {} }, status: 'connected' };
    const action = { toolName: 'search', description: 'Find companies', inputSchema: { type: 'object' }, approvalMode: 'request', isActive: true };
    const db = { execute: jest.fn(), query: {
      agent: { findFirst: async () => ({ ownerUserId: 'alice', owner: 'previous' }) },
      mcpServer: { findFirst: async () => server }, mcpTool: { findFirst: async () => action, findMany: async () => [] },
    }, insert: () => ({ values: jest.fn() }) };
    const service = {
      transportConfig: () => ({ connectionId }), getServer: async () => server, record: async () => server,
      updateStatus: jest.fn(), updateCapabilities: jest.fn(), updateLastSynced: jest.fn(),
    };
    const pool = { getConnection: jest.fn(), connect: jest.fn() };
    const hubspot = {
      list: jest.fn().mockResolvedValue([{ name: action.toolName, inputSchema: action.inputSchema }]),
      invoke: jest.fn().mockResolvedValue({ content: [] }),
    };
    const discovery = new McpToolDiscoveryService(db as any, service as any, pool as any, hubspot as any, {} as any, { limit: async () => 15 } as any, { allowed: async () => true, cloud: async () => undefined, forget: async () => {} } as any);
    const controller = new McpServerController(service as any, pool as any, discovery);
    return { discovery, pool, action, hubspot, controller, server, service };
  }

  it('discovers tool definitions using the current owner without running a tool or pooling credentials', async () => {
    const { controller, pool, hubspot, service, discovery } = setup();
    await expect(controller.connect('server')).resolves.toMatchObject({ connected: true, toolsDiscovered: 1 });
    expect(hubspot.list).toHaveBeenCalledWith('alice', 'hubspot_mcp', connectionId);
    expect(service.updateStatus).toHaveBeenCalledWith('server', 'connected');
    expect(hubspot.invoke).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
    expect(pool.getConnection).not.toHaveBeenCalled();
    expect(await discovery.reviewDestination('server', 'agent')).toBe('https://mcp.hubspot.com');
  });

  it('checks current ownership, action and mode before invoking a reviewed or automatic tool', async () => {
    const { discovery, pool, action, hubspot, server } = setup();
    const call = { serverId: 'server', ownerId: 'alice', toolName: 'search', args: { confirmed: true }, mode: 'request' as const, actionId: 'action' };
    await expect(discovery.invokeTool({ ...call, ownerId: 'previous' })).rejects.toThrow();
    await expect(discovery.invokeTool({ ...call, mode: 'automatic' })).rejects.toThrow();
    await expect(discovery.invokeTool({ ...call, toolName: 'write' })).rejects.toThrow();
    action.approvalMode = 'never';
    await expect(discovery.invokeTool(call)).rejects.toThrow();
    action.approvalMode = 'request';
    server.isPublic = true;
    await expect(discovery.invokeTool(call)).rejects.toThrow();
    expect(hubspot.invoke).not.toHaveBeenCalled();
    server.isPublic = false;
    await discovery.invokeTool(call);
    expect(hubspot.invoke).toHaveBeenCalledWith('alice', 'hubspot_mcp', 'search', call.args, true, connectionId,
      { inputSchema: action.inputSchema, description: action.description });
    action.approvalMode = 'automatic';
    await discovery.invokeTool({ ...call, mode: 'automatic' });
    expect(hubspot.invoke).toHaveBeenCalledTimes(2);
    expect(pool.getConnection).not.toHaveBeenCalled();
  });
});
