import { BadRequestException, HttpException } from '@nestjs/common';
import { ComputerService } from './computer.service';
import { chargedTo } from '~/credit/project-billing';

function dbMock() {
  const insertValues = jest.fn().mockResolvedValue(undefined);
  return {
    insertValues,
    insert: jest.fn().mockReturnValue({
      values: insertValues,
    }),
    update: jest.fn().mockReturnValue({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockResolvedValue(undefined),
      }),
    }),
  };
}

describe('ComputerService', () => {
  let service: ComputerService;
  let db: ReturnType<typeof dbMock>;

  beforeEach(() => {
    db = dbMock();
    service = new ComputerService(
      db as any,
      { decrypt: jest.fn() } as any,
      { getEntitlements: jest.fn() } as any,
      { getBalance: jest.fn() } as any,
      { resolve: jest.fn().mockResolvedValue(null) } as any,
    );
    jest.spyOn(service as any, 'assertCapability').mockResolvedValue({
      enabled: true,
      allowTerminal: true,
      allowFilesystem: true,
      allowBrowser: true,
      networkAccess: 'standard',
    });
  });

  it('runs a command against the agent persistent computer when computerId is omitted', async () => {
    const computer = {
      computerId: '11111111-1111-4111-8111-111111111111',
      agentId: 'agent_1',
      sessionId: null,
      lifecycle: 'persistent',
      status: 'running',
      commonOsAgentId: 'commonos_agent_1',
    };
    jest.spyOn(service, 'listInstances').mockResolvedValue([computer] as any);
    const sendInstruction = jest
      .spyOn(service, 'sendInstruction')
      .mockResolvedValue({ status: 'completed', response: 'ok' } as any);

    await service.runCommand({
      agentId: 'agent_1',
      sessionId: '22222222-2222-4222-8222-222222222222',
      command: 'pwd',
    });

    expect(sendInstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent_1',
        computerId: '11111111-1111-4111-8111-111111111111',
        sessionId: '22222222-2222-4222-8222-222222222222',
      }),
    );
  });

  it('builds a last-recorded computer summary even when remote polling never responds', async () => {
    jest.spyOn(service, 'getConfig').mockResolvedValue({ enabled: true, allowAgentStart: true, resourceProfile: 'starter', resourceMode: 'fixed', metadata: {} } as any);
    jest.spyOn(service, 'allowedResourceProfiles').mockResolvedValue(['starter']);
    jest.spyOn(service, 'getAssignedComputer').mockResolvedValue({ computerId: 'owned-computer', name: 'Saved computer', status: 'running' } as any);
    const remote = jest.spyOn(service as any, 'commonOsComputerRequest').mockImplementation(() => new Promise(() => {}));
    const prompt = await service.buildComputerPrompt('agent_1', 'captured-session');
    expect(prompt).toContain('owned-computer');
    expect(prompt).toContain('last-recorded-running');
    expect(prompt).toContain('startAgentComputer');
    expect(remote).not.toHaveBeenCalled();
  });

  it('rejects a narrative file-write acknowledgement without execution evidence', async () => {
    jest.spyOn(service, 'listInstances').mockResolvedValue([{ computerId: 'computer', agentId: 'agent_1', status: 'running', commonOsAgentId: 'runtime' }] as any);
    const send = jest.spyOn(service, 'sendInstruction').mockResolvedValue({ status: 'responded', response: 'I wrote all requested files.' } as any);
    await expect(service.writeFiles({ agentId: 'agent_1', files: [{ path: 'analysis.py', content: 'print(1)' }] })).rejects.toThrow(/did not verify/);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ instruction: expect.stringMatching(/^Use the CommonOS pod terminal for this computer\./) }));
  });

  it.each(['analysis.py', '/analysis.py', '/mnt/shared/analysis.py'])(
    'writes %s to the same workspace file used by terminal commands', async (path) => {
      jest.spyOn(service, 'listInstances').mockResolvedValue([{ computerId: 'computer', agentId: 'agent_1', status: 'running', commonOsAgentId: 'runtime' }] as any);
      jest.spyOn(service, 'sendInstruction').mockImplementation(async (args) => {
        const command = args.instruction.split('```sh\n')[1].split('\n```')[0];
        const payload = JSON.parse(Buffer.from(command.split("' '")[1].slice(0, -1), 'base64').toString());
        expect(payload.parts.map((part: any) => part.path)).toEqual(['analysis.py']);
        return { status: 'completed', response: payload.marker } as any;
      });
      expect((await service.writeFiles({ agentId: 'agent_1', files: [{ path, content: 'print(1)' }] })).files).toEqual(['analysis.py']);
    },
  );

  it.each(['analysis.py', '/analysis.py', '/mnt/shared/analysis.py'])(
    'reads %s through the same workspace-relative endpoint', async (path) => {
      jest.spyOn(service, 'listInstances').mockResolvedValue([{ computerId: 'computer', agentId: 'agent_1', status: 'running', commonOsAgentId: 'runtime' }] as any);
      const request = jest.spyOn(service as any, 'commonOsComputerRequest').mockResolvedValue({ content: 'print(1)' });
      jest.spyOn(service as any, 'touchComputer').mockResolvedValue(undefined);
      expect(await service.readFile({ agentId: 'agent_1', path })).toEqual({ path: '/analysis.py', content: 'print(1)' });
      expect(request.mock.calls[0][1]).toBe('/computers/runtime/workspace/read?path=%2Fanalysis.py');
    },
  );

  it.each(['/mnt/shared/../outside.py', '/mnt/shared/sub/../../outside.py', '/mnt/shared/./file.py', '/mnt/shared/invalid\0.py'])(
    'rejects invalid workspace paths before issuing a write: %s', async (path) => {
      const send = jest.spyOn(service, 'sendInstruction');
      await expect(service.writeFiles({ agentId: 'agent_1', files: [{ path, content: 'replacement' }] })).rejects.toBeInstanceOf(BadRequestException);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('returns a clear error when no active computer can be resolved', async () => {
    jest.spyOn(service, 'listInstances').mockResolvedValue([] as any);

    await expect(
      service.runCommand({
        agentId: 'agent_1',
        sessionId: '22222222-2222-4222-8222-222222222222',
        command: 'pwd',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('waits for observed runtime readiness before the next agent tool step', async () => {
    const ready = { computerId: 'computer', status: 'running' };
    jest.spyOn(service, 'refreshForAgent').mockResolvedValue(ready as any);
    expect(await service.waitUntilReady('agent_1', 'computer')).toBe(ready);
    expect(service.refreshForAgent).toHaveBeenCalledWith('agent_1', 'computer');
  });

  it('reports a failed wake without allowing follow-up tools to proceed', async () => {
    jest.spyOn(service, 'refreshForAgent').mockResolvedValue({ status: 'failed', errorMessage: 'Capacity unavailable' } as any);
    await expect(service.waitUntilReady('agent_1', 'computer')).rejects.toThrow(/Capacity unavailable/);
  });

  it('allows the same persistent computer to continue across chat sessions', async () => {
    jest.spyOn(service, 'getInstance').mockResolvedValue({
      computerId: '11111111-1111-4111-8111-111111111111',
      agentId: 'agent_1',
      sessionId: null,
      lifecycle: 'persistent',
      status: 'running',
      commonOsAgentId: 'commonos_agent_1',
    } as any);
    const sendInstruction = jest
      .spyOn(service, 'sendInstruction')
      .mockResolvedValue({ status: 'completed', response: 'ok' } as any);

    await service.runCommand({
      agentId: 'agent_1',
      computerId: '11111111-1111-4111-8111-111111111111',
      sessionId: '33333333-3333-4333-8333-333333333333',
      command: 'pwd',
    });

    expect(sendInstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        computerId: '11111111-1111-4111-8111-111111111111',
        sessionId: '33333333-3333-4333-8333-333333333333',
      }),
    );
  });

  it('does not use the computer id as an Agent Commons session id for unscoped commands', async () => {
    const computer = {
      computerId: '11111111-1111-4111-8111-111111111111',
      agentId: 'agent_1',
      sessionId: null,
      status: 'running',
      commonOsAgentId: 'commonos_agent_1',
      metadata: {},
    };
    jest.spyOn(service, 'getInstance').mockResolvedValue(computer as any);
    jest.spyOn(service, 'refreshInstance').mockResolvedValue(computer as any);
    const commonOsRequest = jest
      .spyOn(service as any, 'commonOsComputerRequest')
      .mockResolvedValueOnce({ _id: 'msg_1', sessionId: 'runtime_session_1' })
      .mockResolvedValueOnce({
        message: {
          _id: 'msg_1',
          status: 'responded',
          response: 'ok',
          respondedAt: '2026-07-03T20:00:00.000Z',
        },
        events: [],
      });

    await service.sendInstruction({
      agentId: 'agent_1',
      computerId: computer.computerId,
      instruction: 'run pwd',
      eventType: 'terminal.command',
      summary: 'pwd',
    });

    expect(commonOsRequest).toHaveBeenNthCalledWith(
      1,
      'POST',
      '/computers/commonos_agent_1/instructions',
      undefined,
      { content: 'run pwd' },
      'agent_1',
    );
    expect(commonOsRequest).toHaveBeenNthCalledWith(
      2,
      'GET',
      '/computers/commonos_agent_1/instructions/msg_1/snapshot',
      undefined,
      undefined,
      'agent_1',
    );
    expect(db.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: undefined }),
    );
  });

  it('proxies channel setup while the model runtime is still prewarming', async () => {
    const computer = {
      computerId: '11111111-1111-4111-8111-111111111111',
      agentId: 'agent_1',
      status: 'starting',
      commonOsAgentId: 'commonos_agent_1',
    };
    jest
      .spyOn(service, 'getAssignedComputer')
      .mockResolvedValue(computer as any);
    jest.spyOn(service, 'refreshInstance').mockResolvedValue(computer as any);
    const commonOsRequest = jest
      .spyOn(service as any, 'commonOsComputerRequest')
      .mockResolvedValue({ status: 'starting', runtimeStatus: 'Pending' });

    await expect(
      service.runtimeChannelAction({
        agentId: 'agent_1',
        channel: 'whatsapp',
        action: 'connect',
      }),
    ).resolves.toEqual({ status: 'starting', runtimeStatus: 'Pending' });
    expect(commonOsRequest).toHaveBeenCalledWith(
      'POST',
      '/computers/commonos_agent_1/runtime-channels/whatsapp/connect',
      undefined,
      {},
      'agent_1',
    );
  });

  it('maps friendly profiles to bounded elastic resource ceilings', () => {
    const normalized = (service as any).normalizeConfigPatch(
      { resourceProfile: 'performance', resourceMode: 'elastic' },
      { storageLimit: '20Gi' },
    );

    expect(normalized).toEqual(
      expect.objectContaining({
        resourceProfile: 'performance',
        resourceMode: 'elastic',
        cpuRequest: '1',
        cpuLimit: '4',
        memoryRequest: '2Gi',
        memoryLimit: '8Gi',
        storageLimit: '50Gi',
        gpuCount: 0,
        defaultMode: 'persistent',
        maxConcurrentComputers: 1,
      }),
    );
  });

  it('checks temporary resource plans without counting the already running computer as a new slot', async () => {
    const previous = process.env.BILLING_ENFORCEMENT;
    process.env.BILLING_ENFORCEMENT = 'true';
    try {
      jest
        .spyOn(service as any, 'assertAgent')
        .mockResolvedValue({ agentId: 'agent_1', ownerUserId: 'owner' });
      (service as any).entitlements.getEntitlements.mockResolvedValue({
        computerUse: true,
        allowedProfiles: ['starter', 'standard'],
        maxConcurrentComputers: 1,
      });
      const slots = jest.spyOn(service as any, 'countRunningComputersForOwner');
      await expect(
        service.assertTemporaryResourceProfile('agent_1', 'standard'),
      ).resolves.toBeUndefined();
      await expect(
        service.assertTemporaryResourceProfile('agent_1', 'gpu'),
      ).rejects.toBeInstanceOf(HttpException);
      expect(slots).not.toHaveBeenCalled();
      await expect(service.allowedResourceProfiles('agent_1')).resolves.toEqual(
        ['starter', 'standard'],
      );
    } finally {
      if (previous === undefined) delete process.env.BILLING_ENFORCEMENT;
      else process.env.BILLING_ENFORCEMENT = previous;
    }
  });

  it('keeps persistent storage when moving to a smaller compute profile', () => {
    expect(
      (service as any).normalizeConfigPatch(
        { resourceProfile: 'starter' },
        { storageLimit: '20Gi' },
      ).storageLimit,
    ).toBe('20Gi');

    expect(() =>
      (service as any).normalizeConfigPatch(
        { storageLimit: '10Gi' },
        { storageLimit: '20Gi' },
      ),
    ).toThrow(BadRequestException);
  });

  it('enables a computer against the effective profile when the patch omits one', async () => {
    // Reproduces the "undefined computer profile" upgrade error: the UI enable
    // toggle sends only `{ enabled: true }`, so the normalized patch carries no
    // resourceProfile. The entitlement check must fall back to the persisted
    // profile ('standard') instead of validating `undefined`.
    const getEntitlements = jest.fn().mockResolvedValue({
      computerUse: true,
      allowedProfiles: ['starter', 'standard'],
      maxComputerAgents: 1,
      maxConcurrentComputers: 1,
      modelTiers: ['standard'],
      maxConcurrentRuns: 4,
    });
    (service as any).entitlements = { getEntitlements };

    jest
      .spyOn(service as any, 'assertAgent')
      .mockResolvedValue({ agentId: 'agent_1', ownerUserId: 'user_1' });
    jest.spyOn(service, 'getConfig').mockResolvedValue({
      configId: 'cfg_1',
      agentId: 'agent_1',
      updatedAt: new Date(),
      enabled: false,
      resourceProfile: 'standard',
      resourceMode: 'elastic',
      storageLimit: '20Gi',
    } as any);
    jest
      .spyOn(service as any, 'assertComputerSlot')
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'getAssignedComputer').mockResolvedValue(null as any);

    const returning = jest
      .fn()
      .mockResolvedValue([
        { configId: 'cfg_1', enabled: true, resourceProfile: 'standard' },
      ]);
    db.update.mockReturnValue({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({ returning }),
      }),
    });

    await expect(
      service.updateConfig('agent_1', { enabled: true }),
    ).resolves.toEqual(
      expect.objectContaining({ enabled: true, resourceProfile: 'standard' }),
    );
    // Enforcement still ran — the paid plan was actually consulted.
    expect(getEntitlements).toHaveBeenCalledWith('user_1');
  });

  it('keeps the active compute lease server-owned when saving access settings', () => {
    const lease = { leaseId: 'actual-lease', profile: 'gpu' };
    const config = { metadata: { resourceUpgradeLease: lease }, resourceProfile: 'gpu' };
    const next = (service as any).normalizeConfigPatch({ resourceUpgradePolicy: { cpuAccess: 'auto', gpuAccess: 'ask', maxMinutes: 15 }, metadata: { resourceUpgradeLease: { leaseId: 'forged' } } }, config);
    expect(next.metadata.resourceUpgradeLease).toEqual(lease);
    expect(next.metadata.resourceUpgradePolicy.gpuAccess).toBe('ask');
    const empty = (service as any).normalizeConfigPatch({ metadata: { resourceUpgradeLease: { leaseId: 'forged' } } }, { metadata: null });
    expect(empty.metadata.resourceUpgradeLease).toBeUndefined();
  });

  it('persists stop intent and supplies the legacy fleet fallback', async () => {
    const previousFleetId = process.env.COMMON_OS_FLEET_ID;
    process.env.COMMON_OS_FLEET_ID = 'fleet_1';
    const returning = jest.fn().mockResolvedValue([
      {
        computerId: '11111111-1111-4111-8111-111111111111',
        agentId: 'agent_1',
        status: 'stopped',
        desiredState: 'stopped',
      },
    ]);
    const set = jest.fn().mockReturnValue({
      where: jest.fn().mockReturnValue({ returning }),
    });
    db.update.mockReturnValue({ set });
    jest.spyOn(service, 'getInstance').mockResolvedValue({
      computerId: '11111111-1111-4111-8111-111111111111',
      agentId: 'agent_1',
      sessionId: null,
      status: 'running',
      desiredState: 'running',
      commonOsAgentId: 'commonos_agent_1',
    } as any);
    const commonOsRequest = jest
      .spyOn(service as any, 'commonOsComputerRequest')
      .mockResolvedValue({ desiredState: 'stopped' });

    try {
      await service.stopComputer({
        agentId: 'agent_1',
        computerId: '11111111-1111-4111-8111-111111111111',
        actorType: 'service',
      });
    } finally {
      if (previousFleetId === undefined) delete process.env.COMMON_OS_FLEET_ID;
      else process.env.COMMON_OS_FLEET_ID = previousFleetId;
    }

    expect(set).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: 'stopping', desiredState: 'stopped' }),
    );
    expect(commonOsRequest).toHaveBeenCalledWith(
      'PATCH',
      '/computers/commonos_agent_1',
      '/fleets/fleet_1/agents/commonos_agent_1',
      { desiredState: 'stopped' },
      'agent_1',
    );
  });

  describe('an app paying from its balance', () => {
    const app = { authMethod: 'gateway', principalId: 'usr_1', principalType: 'user', projectId: 'prj_1', workspaceId: 'wsp_1' } as any;
    const allowed = (profile: string, { availableUsd = 5, running = 0, principal = app } = {}) => {
      const none = { computerUse: false, allowedProfiles: [], maxConcurrentComputers: 0 };
      Object.assign(service as any, {
        entitlements: { getEntitlements: jest.fn().mockResolvedValue(none) },
        credits: { developerBalance: jest.fn().mockResolvedValue({ availableUsd }), getBalance: jest.fn().mockResolvedValue({ available: 0 }) },
      });
      jest.spyOn(service as any, 'countRunningComputersForOwner').mockResolvedValue(running);
      return chargedTo(principal, () => (service as any).assertComputeEntitlement({ agentId: 'a', ownerUserId: 'usr_1' }, profile));
    };
    it('needs no plan for the usual sizes', async () => {
      await expect(allowed('standard')).resolves.toBeUndefined();
      await expect(allowed('performance', { running: 2 })).resolves.toBeUndefined();
    });
    it.each([
      ['a GPU', () => allowed('gpu'), 'upgrade_required'],
      ['an empty balance', () => allowed('standard', { availableUsd: 0 }), 'upgrade_required'],
      ['a fourth computer', () => allowed('standard', { running: 3 }), 'limit_reached'],
      ['someone else’s balance', () => allowed('standard', { principal: { ...app, principalId: 'usr_2' } }), 'upgrade_required'],
    ])('still refuses %s', async (_name, ask, code) => {
      await expect(ask()).rejects.toMatchObject({ response: { code } });
    });
  });

  it('leaves the funding window intact when attaching to a running computer', async () => {
    const computer = { computerId: 'c', status: 'running', metadata: { commonsBilling: { projectId: 'original' } } };
    jest.spyOn(service as any, 'assertAgent').mockResolvedValue({});
    jest.spyOn(service as any, 'getConfig').mockResolvedValue({ enabled: true });
    jest.spyOn(service as any, 'assertComputeEntitlement').mockResolvedValue(undefined);
    jest.spyOn(service as any, 'getAssignedComputer').mockResolvedValue(computer);
    jest.spyOn(service as any, 'refreshInstance').mockResolvedValue(computer);
    jest.spyOn(service as any, 'recordEvent').mockResolvedValue(undefined);
    const deploy = jest.spyOn(service as any, 'deployWithCommonOs');
    await expect(service.startComputer({agentId:'agent'})).resolves.toEqual(computer);
    expect(deploy).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('starts a fresh metering window when a persistent computer wakes', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-16T20:13:29.000Z'));
    const returning = jest.fn().mockResolvedValue([
      {
        computerId: '11111111-1111-4111-8111-111111111111',
        status: 'running',
      },
    ]);
    const set = jest.fn().mockReturnValue({
      where: jest.fn().mockReturnValue({ returning }),
    });
    db.update.mockReturnValue({ set });
    jest.spyOn(service as any, 'commonOsConfigured').mockReturnValue(true);
    jest.spyOn(service as any, 'recordEvent').mockResolvedValue(undefined);
    jest.spyOn(service as any, 'commonOsComputerRequest').mockResolvedValue({
      _id: 'commonos_agent_1',
      status: 'running',
      desiredState: 'running',
      // Providers may retain the original runtime timestamp across a wake.
      startedAt: '2026-08-16T09:31:29.000Z',
    });

    try {
      await (service as any).deployWithCommonOs({
        agent: {
          agentId: 'agent_1',
          name: 'Test agent',
          runtimeType: 'native',
          runtimeConfig: {},
          runtimeSecrets: {},
          modelApiKey: null,
          modelProvider: 'openai',
          modelId: 'gpt-5',
          ownerUserId: 'user_1',
          owner: null,
          workspaceId: null,
        },
        config: {
          image: null,
          region: null,
          resourceProfile: 'standard',
          resourceMode: 'elastic',
          cpuRequest: '500m',
          cpuLimit: '2',
          memoryRequest: '1Gi',
          memoryLimit: '4Gi',
          storageLimit: '20Gi',
          gpuType: null,
          gpuCount: 0,
          idleTtlMinutes: 60,
          allowBrowser: true,
          allowTerminal: true,
          allowFilesystem: true,
          networkAccess: 'standard',
        },
        computer: {
          computerId: '11111111-1111-4111-8111-111111111111',
          sessionId: null,
          runtimeGeneration: 1,
          metadata: { reason: 'original', commonsBilling: { projectId: 'old' } },
          persistentVolumeId: 'volume_1',
          computeTenantId: null,
          computeCellId: null,
        },
        name: 'Test agent computer',
      });

      expect(set).toHaveBeenCalledWith(
        expect.objectContaining({
          startedAt: new Date('2026-08-16T09:31:29.000Z'),
          meteredThroughAt: new Date('2026-08-16T20:13:29.000Z'),
          stoppedAt: null,
          metadata: { reason: 'original' },
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });
});
