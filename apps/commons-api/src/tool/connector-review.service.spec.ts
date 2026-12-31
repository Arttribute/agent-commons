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

  it('only prepares invitations for one eligible connection on an owned agent', async () => {
    const { service } = setup();
    const getToolsByOwner = jest.fn();
    Object.assign((service as any).mcp, { getToolsByOwner });
    const propose = jest.spyOn(service, 'proposeMcp').mockResolvedValue({ connectorReviewId: 'preview' } as any);
    await expect(service.proposeInvitation('other', 'agent')).rejects.toThrow();
    expect(getToolsByOwner).not.toHaveBeenCalled();
    const join = { toolName: 'agc_recall_join', approvalMode: 'request', mcpToolId: 'call', serverId: 's' };
    for (const tools of [[], [join, join], [{ ...join, approvalMode: 'never' }], [{ ...join, approvalMode: 'automatic' }]]) {
      getToolsByOwner.mockResolvedValueOnce(tools);
      await expect(service.proposeInvitation('alice', 'agent')).rejects.toThrow();
    }
    expect(propose).not.toHaveBeenCalled();
    getToolsByOwner.mockResolvedValueOnce([join]);
    await expect(service.proposeInvitation('alice', 'agent')).resolves.toEqual({ connectorReviewId: 'preview' });
    expect(propose).toHaveBeenCalledWith('alice', 'agent', join, {});
  });

  it('keeps bot IDs out of the preview, then refuses to switch calls under an approval', async () => {
    const { service, execute, encryption } = setup();
    const tool = { toolName: 'agc_recall_present', approvalMode: 'request', mcpToolId: 'present', serverId: 'server', inputSchema: {} };
    const args = { agentId: 'agent', serverId: 'server', name: tool.toolName, args: {}, schema: {} };
    encryption.decrypt = () => JSON.stringify(args);
    execute.mockResolvedValue([{ review_id: 'test', mcp_tool_id: 'present', payload: {} }]);
    const invokeTool = jest.fn().mockResolvedValue({ message: 'sent' });
    const meetingChoices = jest.fn().mockResolvedValue({ targets: [{ id: 'hidden', key: 'first', platform: 'Teams' }], more: false });
    (service as any).mcp = { getToolsByOwner: async () => [tool], meetingPreview: async () => ({ meetingShare: { agentId: 'agent' } }),
      meetingChoices, invokeTool };
    const preview = await service.review('alice', 'test', 'preview');
    expect(preview).toMatchObject({ meetingChoice: { automatic: true, choices: [{ key: 'first', platform: 'Teams' }] } });
    expect(JSON.stringify(preview)).not.toContain('hidden');
    const frame = { jpeg: 'synthetic', shareConsent: true };
    await expect(service.review('alice', 'test', 'approve', frame)).rejects.toThrow();
    meetingChoices.mockResolvedValueOnce({ targets: [{ id: 'replaced', key: 'other' }] });
    await expect(service.review('alice', 'test', 'approve', { ...frame, choice: 'first' })).rejects.toThrow();
    expect(invokeTool).not.toHaveBeenCalled();
    await service.review('alice', 'test', 'approve', { ...frame, choice: 'first' });
    expect(invokeTool).toHaveBeenCalledWith(expect.objectContaining({ args: { meetingId: 'hidden' }, meeting: frame }));
  });

  it('loads and resets defaults only after checking the agent owner', async () => {
    const { service, execute } = setup();
    const prefs = { mode: 'chat', voice: 'marin', role: 'facilitator', background: '#121212', showAvatar: true, inviteOnCreate: true };
    const meetingConnections = jest.fn().mockResolvedValue([]);
    Object.assign((service as any).mcp, { meetingLimit: async () => 15, meetingConnections });
    await expect(service.meetingSettings('other', 'agent')).rejects.toThrow();
    expect(meetingConnections).not.toHaveBeenCalled();
    await expect(service.saveMeetingSettings('other', 'agent', prefs)).rejects.toThrow();
    await expect(service.saveMeetingSettings('alice', 'agent', { ...prefs, consent: true })).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
    await expect(service.saveMeetingSettings('alice', 'agent', prefs)).resolves.toEqual({ preferences: prefs });
    execute.mockResolvedValueOnce([{ settings: prefs }]);
    await expect(service.meetingSettings('alice', 'agent')).resolves.toMatchObject({ preferences: prefs, meeting: { freeLimitMinutes: 15 } });
    await expect(service.saveMeetingSettings('alice', 'agent', { reset: true })).resolves.toEqual({ preferences: null });
  });

  it('prepares an optional invite from the approved start time and keeps Calendar results out of Recall', async () => {
    const { service, execute, pending, invoke, tool, connection, encryption } = setup();
    tool.name = 'google_calendar_create_event';
    Object.assign(tool.apiSpec, { oauthProviderKey: 'google_workspace', oauthScopes: ['calendar.example'] });
    connection.scopes = ['calendar.example'];
    const joinAt = new Date(Date.now() + 3600_000).toISOString();
    const args = { startDateTime: joinAt, summary: 'Event' };
    const botName = 'AI transcription - Demo';
    const meeting = { botName, url: 'https://meet.google.com/abc-defg-hij', consent: true, joinAt, actionId: 'call' };
    encryption.decrypt = () => JSON.stringify({ name: tool.name, spec: tool.apiSpec, args });
    const settings = { mode: 'listen', voice: 'marin', role: 'recap', background: '#111111', showAvatar: false, inviteOnCreate: true };
    const invokeTool = jest.fn().mockResolvedValue({ botId: 'bot', joinAt });
    Object.assign((service as any).mcp, {
      getToolsByOwner: async () => [{ toolName: 'agc_recall_join', approvalMode: 'request', mcpToolId: 'call', serverId: 's' }],
      meetingPreview: async () => ({ meeting: { provider: 'recall', botName } }), invokeTool,
    });
    const queue = () => execute.mockResolvedValueOnce(pending).mockResolvedValueOnce([{ settings }]);
    queue();
    await expect(service.review('alice', 'one', 'preview')).resolves.toMatchObject({ calendarInvite: { joinAt, actionId: 'call' } });
    for (const invalid of [{ consent: false }, { joinAt: 'later' }, { actionId: 'other' }, { botName: 'changed' }]) {
      queue();
      await expect(service.review('alice', 'one', 'approve', { ...meeting, ...invalid })).rejects.toThrow();
    }
    expect(invoke).not.toHaveBeenCalled();
    queue();
    invoke.mockRejectedValueOnce(new Error('Event failed'));
    await expect(service.review('alice', 'one', 'approve', meeting)).rejects.toThrow('Event failed');
    expect(invokeTool).not.toHaveBeenCalled();
    invoke.mockResolvedValue({ summary: 'Private response' });
    queue();
    await expect(service.review('alice', 'one', 'approve', meeting)).resolves.toMatchObject({ calendarInvite: 'scheduled' });
    expect(JSON.stringify(invokeTool.mock.calls)).not.toContain('Private response');
    expect(JSON.stringify(invoke.mock.calls)).not.toContain(meeting.url);
    queue();
    invokeTool.mockRejectedValueOnce(new Error('Lost connection'));
    await expect(service.review('alice', 'one', 'approve', meeting)).resolves.toEqual({ status: 'completed', calendarInvite: 'unconfirmed' });
    execute.mockResolvedValueOnce(pending);
    await service.review('alice', 'one', 'approve');
    expect(invokeTool).toHaveBeenCalledTimes(2);
  });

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
