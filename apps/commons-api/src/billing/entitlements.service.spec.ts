import { EntitlementsService } from './entitlements.service';
import { PLANS } from './plan-catalog';
import { PgDialect } from 'drizzle-orm/pg-core';

function makeDb(
  subscriptions: any[],
  override?: { maxConcurrentRuns: number },
) {
  return {
    query: {
      subscription: {
        findMany: jest.fn().mockResolvedValue(subscriptions),
      },
      agentRunLimitOverride: {
        findFirst: jest.fn().mockResolvedValue(override),
      },
      agentComputerAccessGrant: {
        findFirst: jest.fn().mockResolvedValue(undefined),
      },
    },
  } as any;
}

describe('EntitlementsService', () => {
  it('defaults to the free plan when there is no subscription', async () => {
    const svc = new EntitlementsService(makeDb([]));
    const plan = await svc.getPlan('user-1');
    expect(plan.key).toBe('free');
    expect(plan.entitlements.computerUse).toBe(false);
  });

  it('resolves an active subscription to its plan', async () => {
    const svc = new EntitlementsService(
      makeDb([{ planKey: 'pro', status: 'active', updatedAt: new Date() }]),
    );
    const plan = await svc.getPlan('user-1');
    expect(plan.key).toBe('pro');
    expect(plan.entitlements.allowedProfiles).toContain('performance');
  });

  it('keeps access during past_due before the grace window ends', async () => {
    const svc = new EntitlementsService(
      makeDb([
        {
          planKey: 'plus',
          status: 'past_due',
          currentPeriodEnd: new Date(), // just now, within grace
          updatedAt: new Date(),
        },
      ]),
    );
    const plan = await svc.getPlan('user-1');
    expect(plan.key).toBe('plus');
  });

  it('drops to free once past_due exceeds the grace window', async () => {
    const old = new Date(Date.now() - 30 * 86400_000);
    const svc = new EntitlementsService(
      makeDb([
        {
          planKey: 'plus',
          status: 'past_due',
          currentPeriodEnd: old,
          updatedAt: new Date(),
        },
      ]),
    );
    const plan = await svc.getPlan('user-1');
    expect(plan.key).toBe('free');
  });

  it('prefers an active subscription over a past_due one', async () => {
    const svc = new EntitlementsService(
      makeDb([
        { planKey: 'plus', status: 'past_due', updatedAt: new Date() },
        { planKey: 'max', status: 'active', updatedAt: new Date() },
      ]),
    );
    const plan = await svc.getPlan('user-1');
    expect(plan.key).toBe('max');
  });

  it('caches within the TTL (second call does not hit the db)', async () => {
    const db = makeDb([
      { planKey: 'pro', status: 'active', updatedAt: new Date() },
    ]);
    const svc = new EntitlementsService(db);
    await svc.getPlan('user-1');
    await svc.getPlan('user-1');
    expect(db.query.subscription.findMany).toHaveBeenCalledTimes(1);
    expect(db.query.agentRunLimitOverride.findFirst).toHaveBeenCalledTimes(1);
    expect(db.query.agentComputerAccessGrant.findFirst).toHaveBeenCalledTimes(1);
  });

  it('applies a 50-run account exception without granting paid features or mutating the catalog', async () => {
    const db = makeDb([], { maxConcurrentRuns: 50 });
    const svc = new EntitlementsService(db);
    const camp = await svc.getPlan('usr_camp');
    expect(camp.entitlements).toEqual({
      ...PLANS.free.entitlements,
      maxConcurrentRuns: 50,
    });
    expect(camp.key).toBe('free');
    expect(camp.monthlyCredits).toBe(0);
    expect(PLANS.free.entitlements.maxConcurrentRuns).toBe(2);

    db.query.agentRunLimitOverride.findFirst.mockResolvedValueOnce(undefined);
    const other = await svc.getEntitlements('usr_other');
    expect(other.maxConcurrentRuns).toBe(2);
    const query = db.query.agentRunLimitOverride.findFirst.mock.calls[0][0];
    expect(new PgDialect().sqlToQuery(query.where).params).toEqual([
      'usr_camp',
    ]);
  });

  it('reverts to the subscription limit after an exception is removed and the cache invalidated', async () => {
    const db = makeDb([{ planKey: 'pro', status: 'active' }], {
      maxConcurrentRuns: 50,
    });
    const svc = new EntitlementsService(db);
    expect((await svc.getEntitlements('usr_camp')).maxConcurrentRuns).toBe(50);
    db.query.agentRunLimitOverride.findFirst.mockResolvedValue(undefined);
    svc.invalidate('usr_camp');
    expect((await svc.getEntitlements('usr_camp')).maxConcurrentRuns).toBe(8);
  });

  it('keeps the computer entitlements of a subscribed account with a grant', async () => {
    const db = makeDb([{ planKey: 'pro', status: 'active' }]);
    db.query.agentComputerAccessGrant.findFirst.mockResolvedValue({
      principalId: 'usr_granted',
    });
    const svc = new EntitlementsService(db);
    expect(await svc.getPlan('usr_granted')).toEqual(PLANS.pro);
  });

  it('exposes the expected plan set', () => {
    expect(Object.keys(PLANS)).toEqual(['free', 'plus', 'pro', 'max']);
  });
});
