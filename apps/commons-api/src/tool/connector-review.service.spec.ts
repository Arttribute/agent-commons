import { ConnectorReviewService } from './connector-review.service';
jest.mock('~/mcp/mcp-tool-discovery.service', () => ({ McpToolDiscoveryService: class {} }));
jest.mock('./tool.service', () => ({ ToolService: class {} }));

describe('Agent action reviews', () => {
  const setup = () => {
    const spec = { method: 'POST', authType: 'oauth2', oauthProviderKey: 'github', oauthScopes: ['repo'] };
    const tool = { name: 'create', apiSpec: spec, ownerType: 'platform', visibility: 'platform', toolId: 't' };
    const execute = jest.fn().mockResolvedValue([{ review_id: 'one' }]);
    const assignment = { isEnabled: true, toolId: 't', agentId: 'agent' };
    const agent = { ownerUserId: 'alice', owner: 'alice' };
    const db = { execute, query: { agent: { findFirst: async () => agent }, agentTool: { findFirst: async () => assignment } } };
    const args = { title: 'Original' };
    const encryption = { encrypt: jest.fn(() => ({ encryptedValue: 'ciphertext' })),
      decrypt: () => JSON.stringify({ name: 'create', spec, args }) };
    const connection = { status: 'active', connectionId: 'c', scopes: ['repo'] };
    const invoke = jest.fn();
    const service = new ConnectorReviewService(db as any, encryption as any,
      { getConnectionByOwner: async () => connection } as any, { getToolByName: async () => tool } as any,
      { invokeDynamicTool: invoke } as any, {} as any);
    const pending = [{ review_id: 'one', connection_id: 'c', assignment_id: 'assignment', payload: {} }];
    return { service, pending, connection, invoke, execute, tool, assignment, encryption, agent };
  };

  it('never executes a proposal, returns only a handle, and consumes the approved arguments once', async () => {
    const { service, execute, pending, invoke, tool, encryption } = setup();
    const proposed = await service.propose('alice', 'assignment', tool as any, { title: 'Original', confirmed: true });
    expect(JSON.stringify(proposed)).not.toContain('Original');
    expect(encryption.encrypt).toHaveBeenCalledWith(expect.not.stringContaining('confirmed'));
    expect(invoke).not.toHaveBeenCalled();
    execute.mockResolvedValueOnce(pending).mockResolvedValueOnce(pending).mockResolvedValue([]);
    expect(await service.review('alice', 'one', 'preview')).toMatchObject({ args: { title: 'Original' } });
    expect(invoke).not.toHaveBeenCalled();
    await service.review('alice', 'one', 'approve');
    await expect(service.review('alice', 'one', 'approve')).rejects.toThrow(/expired/);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(tool.apiSpec, { title: 'Original' },
      { expectedConnectionId: 'c', sessionInitiator: 'alice', approved: true, privateReview: true });
  });

  it('blocks pending Workspace actions before queuing and rechecks an outstanding review', async () => {
    const { service, execute, pending, invoke, tool, connection } = setup();
    const old = process.env.APP_ORIGIN;
    const scope = 'https://www.googleapis.com/auth/';
    Object.assign(tool.apiSpec, {
      oauthProviderKey: 'google_workspace', method: 'GET', oauthScopes: [scope + 'drive.metadata.readonly'],
    });
    connection.scopes = [scope + 'drive'];
    try {
      process.env.APP_ORIGIN = 'https://www.agentcommons.io';
      await expect(service.propose('alice', 'assignment', tool as any, {})).rejects.toThrow(/Google verification/);
      expect(execute).not.toHaveBeenCalled();
      execute.mockResolvedValue(pending);
      await expect(service.review('alice', 'one', 'approve')).rejects.toThrow(/Google verification/);
      expect(invoke).not.toHaveBeenCalled();
    } finally {
      if (old === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = old;
    }
  });

  it('returns a Workspace read only to the owner who consumes the review', async () => {
    const { service, execute, pending, invoke, tool, connection, assignment } = setup();
    Object.assign(tool.apiSpec, { oauthProviderKey: 'google_workspace', method: 'GET', oauthScopes: ['mail.read'] });
    connection.scopes = ['mail.read'];
    Object.assign(assignment, { approvalMode: 'automatic' });
    invoke.mockResolvedValue({ text: 'sample' });
    execute.mockResolvedValueOnce(pending).mockResolvedValue([]);
    await expect(service.review('alice', 'one', 'approve')).resolves.toMatchObject({ result: { text: 'sample' } });
    expect(invoke).toHaveBeenCalledWith(tool.apiSpec, expect.anything(), {
      expectedConnectionId: 'c', sessionInitiator: 'alice', approved: true, privateReview: true,
    });
    await expect(service.review('alice', 'one', 'approve')).rejects.toThrow(/expired/);
  });

  it('rejects a stale approval after a transfer even when the new account differs only by case', async () => {
    const { service, execute, pending, agent, invoke } = setup();
    execute.mockResolvedValue(pending);
    agent.ownerUserId = 'Alice';
    await expect(service.review('alice', 'one', 'preview')).rejects.toThrow();
    await expect(service.review('alice', 'one', 'approve')).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rechecks the account and assignment at execution and never invokes a rejection', async () => {
    const { service, execute, pending, connection, assignment, invoke } = setup();
    execute.mockResolvedValue(pending);
    await service.review('alice', 'one', 'reject');
    connection.connectionId = 'other';
    await expect(service.review('alice', 'one', 'approve')).rejects.toThrow(/account/);
    assignment.isEnabled = false;
    await expect(service.review('alice', 'one', 'approve')).rejects.toThrow(/permissions/);
    expect(invoke).not.toHaveBeenCalled();
  });
});
