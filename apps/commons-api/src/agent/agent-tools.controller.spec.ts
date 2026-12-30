jest.mock('@nestia/core', () => ({ TypedBody: () => () => {} }));
jest.mock('./agent.service', () => ({ AgentService: class {} }));
jest.mock('~/tool/tools/common-tool.service', () => ({ CommonToolService: class {} }));
jest.mock('~/tool/tools/ethereum-tool.service', () => ({ EthereumToolService: class {} }));
jest.mock('~/space/space-tools.service', () => ({ SpaceToolsService: class {} }));
jest.mock('~/tool/tool.service', () => ({ ToolService: class {} }));
jest.mock('~/session/session.service', () => ({ SessionService: class {} }));
jest.mock('~/mcp/mcp-tool-discovery.service', () => ({ McpToolDiscoveryService: class {} }));
import { AgentToolsController } from './agent-tools.controller';

/**
 * The dynamic tool executor itself now lives in ToolInvocationService (see
 * tool-invocation.service.spec.ts). What remains controller-specific is the
 * internal-caller guard on the tool-execution endpoint.
 */
describe('AgentToolsController', () => {
  let controller: AgentToolsController;

  beforeEach(() => {
    // The method under test doesn't touch injected services.
    controller = new AgentToolsController(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  });

  describe('internal caller assertion', () => {
    const env = process.env;

    afterEach(() => {
      process.env = env;
    });

    it('rejects calls without the internal secret when configured', () => {
      process.env = {
        ...env,
        API_SECRET_KEY: 'shh',
        API_AUTH_REQUIRED: 'true',
      };
      expect(() =>
        (controller as any).assertInternalCaller(undefined),
      ).toThrow();
      expect(() => (controller as any).assertInternalCaller('wrong')).toThrow();
      expect(() =>
        (controller as any).assertInternalCaller('shh'),
      ).not.toThrow();
    });

    it('is a no-op when auth is disabled (local dev)', () => {
      process.env = {
        ...env,
        API_SECRET_KEY: 'shh',
        API_AUTH_REQUIRED: 'false',
      };
      expect(() =>
        (controller as any).assertInternalCaller(undefined),
      ).not.toThrow();
    });
  });

  it('does not route an ordinary chat tool through another space or a legacy account', async () => {
    const target = controller as any;
    jest.spyOn(target, 'assertInternalCaller').mockImplementation(() => {});
    target.agent = { getAgent: jest.fn().mockResolvedValue({ ownerUserId: 'current-owner', owner: 'old-owner' }) };
    target.spaceTools = { findToolByName: jest.fn().mockReturnValue({ spaceId: 'foreign-space', tool: { apiSpec: {} } }) };
    target.mcpToolDiscovery = { getToolsByOwner: jest.fn().mockResolvedValue([]) };
    target.toolService = { getToolByName: jest.fn().mockResolvedValue(null) };
    const read = jest.fn().mockResolvedValue({ content: 'current chat source' });
    target.commonToolService = { readUploadedFile: read };
    jest.spyOn(target, 'logToolSuccess').mockResolvedValue(undefined);
    const result = await controller.makeAgentToolCall({ toolCall: { name: 'readUploadedFile', args: { agentId: 'forged', fileId: 'source' } }, metadata: { agentId: 'current-agent', sessionId: 'current-chat' } });
    expect(result).toEqual({ content: 'current chat source' });
    expect(target.spaceTools.findToolByName).not.toHaveBeenCalled();
    expect(target.mcpToolDiscovery.getToolsByOwner).toHaveBeenCalledWith({ ownerId: 'current-agent', ownerType: 'agent' });
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ agentId: 'current-agent', sessionId: 'current-chat' }), expect.objectContaining({ agentId: 'current-agent' }));
  });

  it('checks the stored approval before an OAuth read, even if the agent asks to auto-confirm', async () => {
    const target = controller as any;
    jest.spyOn(target, 'assertInternalCaller').mockImplementation(() => {});
    target.agent = { getAgent: async () => ({ ownerUserId: 'OwNeR', owner: 'former' }) };
    target.sessionService = { getSession: async () => ({ initiator: 'owner', agentId: 'agent' }) };
    target.mcpToolDiscovery = { getToolsByOwner: async () => [] };
    const spec = { authType: 'oauth2', oauthProviderKey: 'google_workspace', method: 'GET' };
    const tool = { name: 'read', ownerType: 'platform', visibility: 'platform', toolId: 'tool', apiSpec: spec };
    target.toolService = { getToolByName: async () => tool };
    const assignment = { id: 'entry', toolId: 'tool', isEnabled: true, approvalMode: 'request' };
    target.db = { query: { agentTool: { findMany: async () => [assignment] } } };
    target.reviews = { propose: jest.fn().mockResolvedValue({ connectorReviewId: 'pending' }) };
    target.toolInvocation = { invokeDynamicTool: jest.fn().mockResolvedValue('result') };
    const call = () => controller.makeAgentToolCall({
      toolCall: { name: 'read', args: { confirmed: true, approvalMode: 'automatic' } },
      metadata: { agentId: 'agent', sessionId: 'chat' },
    });
    await expect(call()).resolves.toEqual({ connectorReviewId: 'pending' });
    expect(target.toolInvocation.invokeDynamicTool).not.toHaveBeenCalled();
    expect(target.reviews.propose).toHaveBeenCalledWith('OwNeR', 'entry', tool, expect.anything());
    assignment.isEnabled = false;
    await expect(call()).rejects.toThrow(/not enabled/);
    assignment.isEnabled = true;
    assignment.approvalMode = 'automatic';
    await expect(call()).resolves.toEqual({ connectorReviewId: 'pending' });
    expect(target.toolInvocation.invokeDynamicTool).not.toHaveBeenCalled();
    spec.oauthProviderKey = 'github';
    await expect(call()).resolves.toBe('result');
    expect(target.toolInvocation.invokeDynamicTool).toHaveBeenCalledTimes(1);
    expect(target.toolInvocation.invokeDynamicTool).toHaveBeenCalledWith(spec, expect.anything(), {
      sessionInitiator: 'OwNeR', approved: true,
    });
  });

  it('checks the stored MCP approval before transmitting tool inputs', async () => {
    const target = controller as any;
    jest.spyOn(target, 'assertInternalCaller').mockImplementation(() => {});
    target.agent = { getAgent: async () => ({ ownerUserId: 'OwNeR', owner: 'former' }) };
    target.sessionService = { getSession: async () => ({ initiator: 'owner', agentId: 'agent' }) };
    const tool = { toolName: 'read', serverId: 'server', approvalMode: 'never' };
    const invokeTool = jest.fn().mockResolvedValue('sent');
    target.mcpToolDiscovery = { getToolsByOwner: async () => [tool], invokeTool };
    target.reviews = { proposeMcp: jest.fn().mockResolvedValue('waiting') };
    const call = () => controller.makeAgentToolCall({
      toolCall: { name: 'read', args: { confirmed: true } },
      metadata: { agentId: 'agent', sessionId: 'chat' },
    });
    await expect(call()).rejects.toThrow(/disabled/);
    tool.approvalMode = 'request';
    await expect(call()).resolves.toBe('waiting');
    expect(target.reviews.proposeMcp).toHaveBeenCalledWith('OwNeR', 'agent', tool, expect.anything());
    expect(invokeTool).not.toHaveBeenCalled();
    tool.approvalMode = 'automatic';
    await expect(call()).resolves.toBe('sent');
    for (const session of [
      { initiator: 'former', agentId: 'agent' },
      { initiator: 'owner', agentId: 'other' },
      { initiator: 'owner', agentId: 'agent', spaces: { spaceIds: ['team'] } },
    ]) {
      target.sessionService.getSession = async () => session;
      await expect(call()).rejects.toThrow(/owner/);
    }
    expect(invokeTool).toHaveBeenCalledTimes(1);
  });
});
