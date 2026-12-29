import { CreditService } from '~/credit/credit.service';
import { PLANS, TOPUP_PACKS, planFromKey } from './plan-catalog';

describe('billing catalog', () => {
  it('keeps agent creation unlimited while computer ownership is plan-limited', () => {
    expect(PLANS.free.entitlements.maxComputerAgents).toBe(0);
    expect(PLANS.plus.entitlements.maxComputerAgents).toBe(1);
    expect(PLANS.pro.entitlements.maxComputerAgents).toBe(3);
    expect(PLANS.max.entitlements.maxComputerAgents).toBe(10);
  });

  it('has a simple $20/$50/$150 paid ladder', () => {
    expect([
      PLANS.plus.priceUsd,
      PLANS.pro.priceUsd,
      PLANS.max.priceUsd,
    ]).toEqual([20, 50, 150]);
  });

  it('gives about the same credits for a dollar everywhere, and never more in a pack', () => {
    expect([
      TOPUP_PACKS.small.priceUsd,
      TOPUP_PACKS.medium.priceUsd,
      TOPUP_PACKS.large.priceUsd,
    ]).toEqual([10, 50, 100]);
    const perDollar = (item: { credits: number; priceUsd: number }) =>
      item.credits / item.priceUsd;
    const packs = Object.values(TOPUP_PACKS).map(perDollar);
    const plans = Object.values(PLANS)
      .filter((plan) => plan.priceUsd)
      .map((plan) =>
        perDollar({ credits: plan.monthlyCredits, priceUsd: plan.priceUsd }),
      );
    for (const pack of Object.values(TOPUP_PACKS)) {
      const plan = pack.priceUsd < PLANS.pro.priceUsd ? PLANS.plus : PLANS.pro;
      expect(perDollar(pack)).toBeLessThanOrEqual(plan.monthlyCredits / plan.priceUsd);
    }
    expect(Math.max(...packs, ...plans) / Math.min(...packs, ...plans)).toBeLessThan(1.02);
  });

  it('covers its costs when every credit is spent, whatever the card', () => {
    // A foreign card with currency conversion costs 5.4% and 30c.
    const received = (priceUsd: number) => priceUsd * (1 - 0.054) - 0.3;
    const cost = (credits: number) =>
      credits / new CreditService(null as any).creditsForUsd(1);
    for (const pack of Object.values(TOPUP_PACKS))
      expect(received(pack.priceUsd)).toBeGreaterThan(cost(pack.credits));
    for (const plan of Object.values(PLANS).filter((item) => item.priceUsd))
      expect(received(plan.priceUsd)).toBeGreaterThan(cost(plan.monthlyCredits));
  });

  it('falls back safely to Free for unknown legacy values', () => {
    expect(planFromKey('unknown')).toBe(PLANS.free);
  });
});
