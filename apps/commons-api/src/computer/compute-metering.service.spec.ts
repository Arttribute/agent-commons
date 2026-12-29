import { creditsPerMinute } from '~/billing/compute-pricing';
import { UNITS_PER_USD, computePerHour } from '~/billing/rate-card';
import { ComputeMeteringService } from './compute-metering.service';

describe('ComputeMeteringService', () => {
  const now = new Date('2026-08-16T20:13:29.000Z');
  const previousMaxCatchUp = process.env.COMPUTE_MAX_CATCH_UP_MINUTES;
  let service: ComputeMeteringService;
  let credits: {
    getBalance: jest.Mock;
    record: jest.Mock;
  };
  let insertValues: jest.Mock;
  let updateSet: jest.Mock;
  let lock: jest.Mock;

  beforeEach(() => {
    insertValues = jest.fn().mockReturnValue({
      onConflictDoNothing: jest.fn().mockResolvedValue(undefined),
    });
    updateSet = jest.fn().mockReturnValue({
      where: jest.fn().mockResolvedValue(undefined),
    });
    const db = {
      insert: jest.fn().mockReturnValue({ values: insertValues }),
      update: jest.fn().mockReturnValue({ set: updateSet }),
    };
    credits = {
      getBalance: jest
        .fn()
        .mockResolvedValue({ balance: 10_000, reserved: 0, available: 10_000 }),
      record: jest.fn().mockResolvedValue({ entryId: 'entry_1' }),
    };
    lock = jest.fn().mockImplementation((_id, action) => action());
    service = new ComputeMeteringService(
      db as any,
      credits as any,
      { stopComputer: jest.fn() } as any,
      { withInstanceLock: lock } as any,
    );
    delete process.env.COMPUTE_MAX_CATCH_UP_MINUTES;
  });

  afterEach(() => {
    jest.useRealTimers();
    if (previousMaxCatchUp === undefined) {
      delete process.env.COMPUTE_MAX_CATCH_UP_MINUTES;
    } else {
      process.env.COMPUTE_MAX_CATCH_UP_MINUTES = previousMaxCatchUp;
    }
  });

  it('does not queue another tick while a previous scan is still running', async () => {
    const db = (service as any).db;
    let finishScan!: (rows: unknown[]) => void;
    const scan = new Promise<unknown[]>((resolve) => { finishScan = resolve; });
    const selection = {
      from: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(), for: jest.fn().mockReturnValue(scan),
    };
    db.transaction = jest.fn().mockImplementation((callback) => callback({ select: () => selection }));
    const first = service.tick();
    await Promise.all([service.tick(), service.tick(), service.tick()]);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    finishScan([]);
    await first;
    await service.tick();
    expect(db.transaction).toHaveBeenCalledTimes(2);
  });

  it('allows the next scheduled tick after a failed scan', async () => {
    const db = (service as any).db;
    db.transaction = jest.fn().mockRejectedValueOnce(new Error('Scan unavailable'))
      .mockResolvedValueOnce([]);
    await expect(service.tick()).rejects.toThrow('Scan unavailable');
    await service.tick();
    expect(db.transaction).toHaveBeenCalledTimes(2);
  });

  it('defers a computer locked by another worker and meters it on a later tick', async () => {
    const current = { computerId: 'computer', agentId: 'agent', ownerUserId: 'owner', resourceProfile: 'standard', status: 'running', startedAt: new Date(now.getTime() - 90_000), meteredThroughAt: new Date(now.getTime() - 90_000) };
    jest.useFakeTimers({ now });
    const db = (service as any).db;
    const selection = {
      from: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(), for: jest.fn().mockResolvedValue([current]),
    };
    lock.mockResolvedValueOnce(undefined).mockImplementationOnce((_id, action) => action());
    db.transaction = jest.fn().mockImplementation((callback) => callback({ select: () => selection }));
    db.query = { agentComputerInstance: { findFirst: jest.fn().mockResolvedValue(current) } };
    await service.tick();
    expect(db.query.agentComputerInstance.findFirst).not.toHaveBeenCalled();
    expect(credits.record).not.toHaveBeenCalled();
    expect(updateSet).not.toHaveBeenCalled();
    await service.tick();
    expect(credits.record).toHaveBeenCalledTimes(1);
    expect(credits.record).toHaveBeenCalledWith(expect.objectContaining({ amount: 4, idempotencyKey: `compute:computer:${current.meteredThroughAt.toISOString()}` }));
    expect(updateSet).toHaveBeenCalled();
  });

  it('closes unbilled time at the old price before changing resource profiles', async () => {
    jest.useFakeTimers({ now });
    const current = { computerId: 'computer', agentId: 'agent', ownerUserId: 'owner', resourceProfile: 'standard', status: 'running', startedAt: new Date(now.getTime() - 90_000), meteredThroughAt: new Date(now.getTime() - 90_000) };
    const db = (service as any).db;
    const execute = jest.fn().mockResolvedValue([]);
    db.transaction = jest.fn().mockImplementation((callback) => callback({ execute }));
    db.query = { agentComputerInstance: { findFirst: jest.fn().mockResolvedValue(current) } };
    (service as any).computers.getAssignedComputer = jest.fn().mockResolvedValue(current);
    await service.settleForResourceChange('agent');
    expect(lock).toHaveBeenCalledWith('computer', expect.any(Function), false);
    expect(credits.record).toHaveBeenCalledWith(expect.objectContaining({ amount: 8, description: 'Computer use (standard) 2m' }));
    expect(updateSet).toHaveBeenLastCalledWith(expect.objectContaining({ meteredThroughAt: now }));
    current.resourceProfile = 'gpu';
    current.meteredThroughAt = now;
    jest.setSystemTime(new Date(now.getTime() + 30_000));
    await service.settleForResourceChange('agent');
    expect(credits.record).toHaveBeenLastCalledWith(expect.objectContaining({ amount: creditsPerMinute('gpu'), description: 'Computer use (gpu) 1m' }));
  });

  it('attributes paid minutes only to the matching project window', async () => {
    const stamp = { principalId: 'user', workspaceId: 'space', projectId: 'project' };
    const computer = {
      computerId: 'computer', ownerUserId: 'user', workspaceId: 'space', agentId: 'agent',
      resourceProfile: 'standard', status: 'running',
      meteredThroughAt: new Date(now.getTime() - 125_000),
      metadata: { commonsBilling: stamp },
    };
    await (service as any).meterInstance(computer, now);
    expect(credits.record).toHaveBeenCalledTimes(1);
    expect(credits.record.mock.calls[0][0]).toMatchObject({
      eventType: 'computer_use', amount: 8,
      metadata: { commonsBilling: stamp, units: 2, minutes: 2, durationMs: 120_000 },
    });
    for (const override of [{ workspaceId: 'other' }, { ownerUserId: 'another' }, { metadata: null }]) {
      await (service as any).meterInstance({ ...computer, ...override }, now);
      expect(credits.record.mock.calls.at(-1)![0].metadata.commonsBilling).toBeUndefined();
    }
  });

  it('charges an app computer to the developer balance at the published hourly price', async () => {
    const stamp = { principalId: 'user', workspaceId: 'space', projectId: 'project' };
    (service as any).developer = {
      payer: async () => ({ account: 'dev:user', margin: 0.1 }),
    };
    const computer = {
      computerId: 'computer', ownerUserId: 'user', workspaceId: 'space', agentId: 'agent',
      resourceProfile: 'standard', status: 'running',
      meteredThroughAt: new Date(now.getTime() - 125_000),
      metadata: { commonsBilling: stamp },
    };
    await (service as any).meterInstance(computer, now);
    const twoMinutes = (computePerHour.standard * UNITS_PER_USD * 2) / 60;
    const charged = credits.record.mock.calls.at(-1)![0];
    expect(charged.principalId).toBe('dev:user');
    expect(Math.abs(charged.amount - twoMinutes)).toBeLessThan(1);
    // Someone's own computer still uses their plan credits.
    await (service as any).meterInstance({ ...computer, metadata: null }, now);
    expect(credits.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ principalId: 'user', amount: 8 }),
    );
  });

  it('caps a stale cursor instead of charging the entire inactive gap', async () => {
    const staleCursor = new Date(now.getTime() - 642 * 60_000);

    await (service as any).meterInstance(
      {
        computerId: '11111111-1111-4111-8111-111111111111',
        agentId: 'agent_1',
        ownerUserId: 'user_1',
        workspaceId: null,
        resourceProfile: 'standard',
        startedAt: staleCursor,
        meteredThroughAt: staleCursor,
        status: 'running',
      },
      now,
    );

    expect(credits.record).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 40,
        description: 'Computer use (standard) 10m',
        idempotencyKey: `compute:11111111-1111-4111-8111-111111111111:${staleCursor.toISOString()}`,
        metadata: expect.objectContaining({
          minutes: 10,
          perMin: 4,
          catchUpCappedFromMinutes: 642,
        }),
      }),
    );
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        intervalStart: new Date(now.getTime() - 10 * 60_000),
        intervalEnd: now,
        minutes: 10,
        creditsCharged: 40,
      }),
    );
    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ meteredThroughAt: now }),
    );
  });

  it('charges ordinary minute intervals without rebasing them', async () => {
    const cursor = new Date(now.getTime() - 3 * 60_000);

    await (service as any).meterInstance(
      {
        computerId: '22222222-2222-4222-8222-222222222222',
        agentId: 'agent_1',
        ownerUserId: 'user_1',
        workspaceId: null,
        resourceProfile: 'standard',
        startedAt: cursor,
        meteredThroughAt: cursor,
        status: 'running',
      },
      now,
    );

    expect(credits.record).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 12,
        description: 'Computer use (standard) 3m',
        metadata: {
          computerId: '22222222-2222-4222-8222-222222222222',
          minutes: 3,
          units: 3,
          durationMs: 180_000,
          resourceProfile: 'standard',
          perMin: 4,
        },
      }),
    );
    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ meteredThroughAt: now }),
    );
  });
});
