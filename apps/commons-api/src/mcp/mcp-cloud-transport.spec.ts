import { McpConnectionService } from './mcp-connection.service';
import { McpServerService } from './mcp-server.service';
import { cloudMcpUrl, requireCloudMcpTransport } from './mcp-cloud-transport';

describe('Cloud MCP execution location', () => {
  const status = { updateStatus: jest.fn() };
  beforeEach(() => jest.clearAllMocks());

  it('accepts modern HTTP and legacy remote SSE, rejecting command transports', () => {
    for (const type of ['http', 'streamable-http', 'sse'])
      expect(() => requireCloudMcpTransport(type)).not.toThrow();
    for (const type of ['stdio', 'unknown'])
      expect(() => requireCloudMcpTransport(type)).toThrow(
        'remote HTTP or SSE endpoint',
      );
  });

  it('rejects insecure endpoints and credentials embedded in URLs', () => {
    expect(cloudMcpUrl('https://mcp.deepwiki.com/mcp').pathname).toBe('/mcp');
    for (const url of ['http://localhost', 'https://a:b@example.org/mcp', 'https://example.org/?key=value', 'https://example.org/#token']) {
      expect(() => cloudMcpUrl(url)).toThrow(/HTTPS/);
    }
  });

  it('stores connection details encrypted and never returns credentials', async () => {
    const config = { url: 'https://example.org/mcp', apiKey: 'fixture-secret' };
    const encryption = { encrypt: () => ({ encryptedValue: 'encrypted', iv: 'iv', tag: 'tag' }),
      decrypt: () => JSON.stringify(config) };
    const values = jest.fn((row) => ({ returning: async () => [{ serverId: 'fixture', ...row }] }));
    const db = { insert: () => ({ values }) };
    const service = new McpServerService(db as any, encryption as any);
    const response = await service.createServer({ ownerId: 'a', ownerType: 'agent', dto: {
      name: 'Example', connectionType: 'streamable-http', connectionConfig: config,
    } });
    const stored = values.mock.calls[0][0].connectionConfig;
    expect(JSON.stringify(stored)).not.toContain(config.apiKey);
    expect(response.connectionConfig).toEqual({});
    expect(service.transportConfig(stored)).toEqual(config);
  });

  it.each([
    ['https://mcp.linear.app/mcp', 'mcp:linear'],
    ['https://mcp.linear.app/other', undefined],
    ['https://example.org/mcp', undefined],
  ])('identifies the Linear preset by its exact endpoint, not a saved label (%s)', async (url, presetId) => {
    const config = { url, apiKey: 'test-only' };
    const values = jest.fn((row) => ({ returning: async () => [{ serverId: 'fixture', ...row }] }));
    const service = new McpServerService({ insert: () => ({ values }) } as any, {
      encrypt: () => ({ encryptedValue: 'encrypted', iv: 'iv', tag: 'tag' }),
      decrypt: () => JSON.stringify(config),
    } as any);
    const response = await service.createServer({ ownerId: 'a', ownerType: 'agent', dto: {
      name: 'Linear', connectionType: 'streamable-http', connectionConfig: config,
    } });
    expect(response.presetId).toBe(presetId);
    expect(JSON.stringify(response)).not.toContain(url);
    expect(JSON.stringify(response)).not.toContain('test-only');
  });

  it('blocks command registration before storing any configuration', async () => {
    const db = { insert: jest.fn() };
    const service = new McpServerService(db as any, {} as any);
    await expect(
      service.createServer({
        ownerId: 'fixture-owner',
        ownerType: 'user',
        dto: {
          name: 'fixture',
          connectionType: 'stdio',
          connectionConfig: {
            command: process.execPath,
            args: ['-e', 'process.exit(0)'],
          },
        },
      }),
    ).rejects.toThrow('remote HTTP or SSE endpoint');
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('refuses both new and cached command connections without starting a child or reusing its client', async () => {
    const service = new McpConnectionService(status as any);
    const client = { connect: jest.fn(), callTool: jest.fn() };
    const server = {
      serverId: 'fixture',
      connectionType: 'stdio',
      connectionConfig: {
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
      },
    };
    await expect(service.connect(server as any)).rejects.toThrow(
      'remote HTTP or SSE endpoint',
    );
    (service as any).pool.set(server.serverId, { client });
    await expect(service.getConnection(server as any)).rejects.toThrow(
      'remote HTTP or SSE endpoint',
    );
    expect(client.connect).not.toHaveBeenCalled();
    expect(client.callTool).not.toHaveBeenCalled();
    expect(status.updateStatus).not.toHaveBeenCalled();
    (service as any).pool.clear();
  });
});
