import { withBusinessAvatar } from './agent-appearance';
import { AgentService } from './agent.service';

describe('Agent model defaults', () => {
  it('uses Sol for new agents and personal copilots and respects explicit model selections', async () => {
    const service = Object.create(AgentService.prototype) as AgentService;
    Object.assign(service, {
      db: { insert: () => ({ values: (row: unknown) => ({ returning: async () => [row] }) }) },
      walletService: { createWallet: async () => undefined },
      activityService: { record: async () => undefined },
    });
    const value = { name: 'Assistant', owner: 'owner' };
    for (const profile of [value, { ...value, isDefault: true, isSystemManaged: true }]) {
      await expect(service.createAgent({ value: profile })).resolves.toMatchObject({
        modelProvider: 'openai', modelId: 'gpt-6.2-sol',
      });
    }
    await expect(service.createAgent({ value: { ...value, modelId: 'gpt-5.5' } })).resolves.toMatchObject({
      modelProvider: 'openai', modelId: 'gpt-5.5',
    });
  });
});

describe('Agent avatar recommendations', () => {
  const service = Object.create(AgentService.prototype) as AgentService;
  const findFirst = jest.fn();
  Object.assign(service, { db: { query: { agent: { findFirst } } } });

  it('keeps explicit colors, uploaded portraits and the built-in Copilot without looking up a sibling', async () => {
    findFirst.mockClear();
    for (const avatar of ['/agent-face/sweet.png#v1-plain-sweet-ff96c4-2b7bff-none-none-0-clay-steady', '/photos/custom.png']) {
      await expect(service.avatarForNewAgent({ owner: 'me', avatar })).resolves.toBe(avatar);
    }
    await expect(service.avatarForNewAgent({ owner: 'me', isSystemManaged: true })).resolves.toBe('/commons-copilot.png');
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('uses the supplied suit for Common Business profiles and honors a later choice', async () => {
    const suit = '/agent-face/suit.png#v1-suit-square-';
    const business = { metadata: { application: 'common-business' } };
    expect(await service.avatarForNewAgent(business)).toContain(suit);
    const legacy = { instructions: 'You are Ava, an internal business agent for Bakery.\nHelp the team.' };
    for (const profile of [
      legacy, { instructions: '[common-business tenant:abc member:xyz mode:live] Business workspace' },
      { avatar: 'https://business.agentcommons.io/business-copilot.png' },
    ]) {
      expect(withBusinessAvatar(profile)).toHaveProperty('avatar', expect.stringContaining(suit));
    }
    const ordinary = { instructions: 'You are a business consultant.' };
    expect(withBusinessAvatar(ordinary)).toBe(ordinary);
    for (const avatar of ['/photos/business-copilot.png', '/agent-face/sweet.png#v1-plain-sweet-ffffff-2b7bff-none-none-0-clay-steady']) {
      expect(await service.avatarForNewAgent({ ...business, avatar })).toBe(avatar);
      expect(withBusinessAvatar({ ...legacy, avatar }).avatar).toBe(avatar);
    }
  });

  it('starts every ordinary agent with the plain white face without reading sibling agents', async () => {
    findFirst.mockClear();
    for (const input of [{}, { ownerUserId: 'me' }, { owner: 'me', workspaceId: 'team' }]) {
      await expect(service.avatarForNewAgent(input)).resolves.toBe(
        '/agent-face/sweet.png#v1-plain-sweet-ffffff-ff2e88-none-none-0-clay-steady',
      );
    }
    expect(findFirst).not.toHaveBeenCalled();
  });
});

describe('AgentService computer-backed runtime plan enforcement', () => {
  function serviceWithPlanGate(error: Error) {
    const service = Object.create(AgentService.prototype) as AgentService;
    const assertComputerPlan = jest.fn().mockRejectedValue(error);
    const insert = jest.fn();

    Object.assign(service as any, {
      computerService: { assertComputerPlan },
      db: { insert },
    });

    return { service, assertComputerPlan, insert };
  }

  it.each(['openclaw', 'hermes', 'custom'] as const)(
    'blocks direct %s creation before writing an agent',
    async (runtimeType) => {
      const paywall = new Error('paid plan required');
      const { service, assertComputerPlan, insert } =
        serviceWithPlanGate(paywall);

      await expect(
        service.createAgent({
          value: {
            name: 'Managed agent',
            owner: 'legacy-owner',
            ownerUserId: 'user-1',
            runtimeType,
          } as any,
        }),
      ).rejects.toBe(paywall);

      expect(assertComputerPlan).toHaveBeenCalledWith(
        'user-1',
        expect.stringContaining('requires a paid plan'),
      );
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it('blocks changing an existing agent to a computer-backed runtime', async () => {
    const paywall = new Error('paid plan required');
    const { service, assertComputerPlan } = serviceWithPlanGate(paywall);
    const update = jest.fn();
    (service as any).getAgent = jest.fn().mockResolvedValue({
      agentId: 'agent-1',
      owner: 'legacy-owner',
      ownerUserId: 'user-1',
      runtimeType: 'native',
      isSystemManaged: false,
    });
    (service as any).db.update = update;

    await expect(
      service.updateAgent('agent-1', { runtimeType: 'hermes' } as any),
    ).rejects.toBe(paywall);

    expect(assertComputerPlan).toHaveBeenCalledWith(
      'user-1',
      expect.stringContaining('requires a paid plan'),
    );
    expect(update).not.toHaveBeenCalled();
  });
});

describe('AgentService provider keys', () => {
  function saving(existing: Record<string, unknown>) {
    const service = Object.create(AgentService.prototype) as AgentService;
    const set = jest.fn((data: unknown) => ({ where: () => ({ returning: async () => [data] }) }));
    Object.assign(service as any, {
      db: { update: () => ({ set }) },
      getAgent: jest.fn().mockResolvedValue({ agentId: 'agent-1', ownerUserId: 'user-1', ...existing }),
      encryptApiKey: (key: string) => `enc:${key}`,
    });
    return { service, saved: () => set.mock.calls[0][0] as Record<string, unknown> };
  }

  it('forgets the saved key when the provider changes', async () => {
    const { service, saved } = saving({ modelProvider: 'anthropic', modelApiKey: 'enc:old' });
    await service.updateAgent('agent-1', { modelProvider: 'openai', modelId: 'gpt-6-luna' } as any);
    expect(saved().modelApiKey).toBeNull();
  });

  it('keeps the saved key while the provider stays', async () => {
    const { service, saved } = saving({ modelProvider: 'anthropic', modelApiKey: 'enc:old' });
    await service.updateAgent('agent-1', { modelProvider: 'anthropic', modelId: 'claude-haiku-5-5' } as any);
    expect(saved()).not.toHaveProperty('modelApiKey');
  });

  it('saves a new key sent with a new provider', async () => {
    const { service, saved } = saving({ modelProvider: 'anthropic', modelApiKey: 'enc:old' });
    await service.updateAgent('agent-1', { modelProvider: 'mistral', modelApiKey: 'new' } as any);
    expect(saved().modelApiKey).toBe('enc:new');
  });
});

describe('AgentService CLI result handoff', () => {
  const requestId = '4b52c1bd-86f0-4684-b637-01db882df5b7';

  function serviceWithResultStore(rows: unknown[]) {
    const service = Object.create(AgentService.prototype) as AgentService;
    const execute = jest.fn().mockResolvedValue(rows);
    const pendingCliToolRequests = new Map<string, (result: string) => void>();
    Object.assign(service as any, { db: { execute }, pendingCliToolRequests });
    return { service, execute, pendingCliToolRequests };
  }

  it('accepts a result on another API replica through the shared database', async () => {
    const { service, execute } = serviceWithResultStore([{ request_id: requestId }]);
    expect(await service.resolveCliToolRequest(requestId, 'command output')).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('rejects an expired or already answered request', async () => {
    const { service } = serviceWithResultStore([]);
    expect(await service.resolveCliToolRequest(requestId, 'duplicate')).toBe(false);
  });

  it('resolves a request on its owning replica without a database round trip', async () => {
    const { service, execute, pendingCliToolRequests } = serviceWithResultStore([]);
    const resolve = jest.fn();
    pendingCliToolRequests.set(requestId, resolve);
    expect(await service.resolveCliToolRequest(requestId, '5')).toBe(true);
    expect(resolve).toHaveBeenCalledWith('5');
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects invalid IDs and oversized tool output before touching the database', async () => {
    const { service, execute } = serviceWithResultStore([]);
    expect(await service.resolveCliToolRequest('invalid', 'text')).toBe(false);
    expect(await service.resolveCliToolRequest(requestId, 'x'.repeat(1_000_001))).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('host-managed team conversation memory', () => {
  it('keeps another member\'s agent-wide private memories out of hosted session context', async () => {
    const service = Object.create(AgentService.prototype) as any;
    const buildMemoryBlock = jest.fn().mockResolvedValue('Another member private note');
    Object.assign(service, { memoryService: { buildMemoryBlock } });
    expect(await service.loadMemoryBlock('business-agent', 'Question', true)).toBe('');
    expect(buildMemoryBlock).not.toHaveBeenCalled();
    expect(await service.loadMemoryBlock('personal-agent', 'Question', false)).toBe('Another member private note');
    expect(buildMemoryBlock).toHaveBeenCalledWith('personal-agent', 'Question');
  });
});

describe('saved state for the prompt', () => {
  const setup = () => {
    const service = Object.create(AgentService.prototype) as any;
    const mocks = {
      children: jest.fn().mockResolvedValue([{ childSessionId: 'child' }]),
      tasks: jest.fn().mockResolvedValue([{ taskId: 'task' }]),
      skills: jest.fn().mockResolvedValue('skills'),
    };
    Object.assign(service, {
      logger: { warn: jest.fn() },
      getChildSessions: mocks.children,
      taskExecution: { listSessionTasks: mocks.tasks },
      computerService: { buildComputerPrompt: jest.fn().mockResolvedValue('computer') },
      skillService: { buildPromptIndex: mocks.skills },
      uiPlugins: { buildAgentPromptBlock: jest.fn().mockRejectedValue(new Error('down')) },
    });
    return { service, mocks };
  };

  it('reads child sessions and tasks of a resumed chat, and survives a failed lookup', async () => {
    const { service } = setup();
    expect(await service.loadPromptContext('agent', 'chat', 'Question', false)).toEqual([
      [{ childSessionId: 'child' }], [{ taskId: 'task' }], 'computer', 'skills', '',
    ]);
  });

  it('skips lookups that cannot find anything for a chat this run just created', async () => {
    const { service, mocks } = setup();
    expect(await service.loadPromptContext('agent', 'chat', 'Question', true)).toEqual([[], [], 'computer', 'skills', '']);
    expect(mocks.children).not.toHaveBeenCalled();
    expect(mocks.tasks).not.toHaveBeenCalled();
  });
});

describe('agent replies from Responses-API models', () => {
  it('turns content blocks into the reply text clients render', () => {
    const service = Object.create(AgentService.prototype) as any;
    expect(
      service.serializeHistoryContent([
        { type: 'text', text: 'Here is the video: https://youtu.be/abc123xyz', annotations: [] },
      ]),
    ).toBe('Here is the video: https://youtu.be/abc123xyz');
    expect(service.serializeHistoryContent('Plain reply')).toBe('Plain reply');
    expect(service.serializeHistoryContent(undefined)).toBe('');
  });
});

describe('system prompt caching', () => {
  it('keeps per-request context after the instructions so the prefix can be cached', () => {
    const service = Object.create(AgentService.prototype) as any;
    const agent = { agentId: 'agent-1', name: 'Scout', instructions: 'Be brief.' };
    jest.useFakeTimers().setSystemTime(new Date('2026-11-23T10:00:00Z'));
    const first = service.buildSystemPrompt(agent, 'session-a', '\n\nEXISTING CHILD SESSIONS: A', [], '', '');
    jest.setSystemTime(new Date('2026-11-23T10:05:00Z'));
    const second = service.buildSystemPrompt(agent, 'session-b', '', [], '', '');
    jest.useRealTimers();

    const context = first.indexOf('## CURRENT CONTEXT');
    expect(context).toBeGreaterThan(first.indexOf('## PLATFORM CAPABILITIES'));
    expect(first.indexOf('Current date/time')).toBeGreaterThan(context);
    expect(first.indexOf('EXISTING CHILD SESSIONS: A')).toBeGreaterThan(context);
    expect(second.slice(0, context)).toBe(first.slice(0, context));
  });
});

describe('Workspace action settings', () => {
  it('declines automatic assignment creation and edits before writing', async () => {
    const service = Object.create(AgentService.prototype) as AgentService;
    const tool = { apiSpec: { oauthProviderKey: 'google_workspace' } };
    const db = {
      query: {
        tool: { findFirst: async () => tool },
        agentTool: { findFirst: async () => ({ tool }) },
      },
      insert: jest.fn(),
      update: jest.fn(),
    };
    Object.assign(service, { db });
    await expect(service.addAgentTool('agent', 'gmail', undefined, 'automatic')).rejects.toThrow(/Request or Never/);
    await expect(service.updateAgentTool('assignment', { approvalMode: 'automatic' })).rejects.toThrow(/Request or Never/);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
});
