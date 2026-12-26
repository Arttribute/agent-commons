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

  it('keeps top-ups less generous than subscription credit bundles', () => {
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
    expect(Math.max(...packs)).toBeLessThan(Math.min(...plans));
  });

  it('stays profitable when every credit is spent', () => {
    // 2,000 credits buy a dollar of provider cost. Cards take 2.9% and 30c.
    const kept = (credits: number, price: number) => {
      const net = price * 0.971 - 0.3;
      return (net - credits / 2000) / net;
    };
    for (const pack of Object.values(TOPUP_PACKS))
      expect(kept(pack.credits, pack.priceUsd)).toBeGreaterThan(0.25);
    for (const plan of Object.values(PLANS).filter((item) => item.priceUsd))
      expect(kept(plan.monthlyCredits, plan.priceUsd)).toBeGreaterThan(0.25);
  });

  it('falls back safely to Free for unknown legacy values', () => {
    expect(planFromKey('unknown')).toBe(PLANS.free);
  });
});
