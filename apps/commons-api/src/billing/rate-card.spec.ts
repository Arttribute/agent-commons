import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { creditsPerMinute } from './compute-pricing';
import { topupLimits } from './developer-billing.service';
import { PLANS, TOPUP_PACKS } from './plan-catalog';
import {
  UNITS_PER_USD,
  computePerHour,
  computeUnits,
  marginFor,
  marginTiers,
  publishedRates,
} from './rate-card';

describe('pay as you go prices', () => {
  it('get lower as an account spends more', () => {
    const prices = [0, 99.99, 100, 4_999, 5_000, 1e6].map(marginFor);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    expect(new Set(prices).size).toBe(marginTiers.length);
    const discounts = publishedRates().volume.map((step) => step.discount);
    expect(discounts).toEqual([...discounts].sort((a, b) => a - b));
    expect(discounts[0]).toBeGreaterThan(0);
  });

  it('cover card fees, down to the smallest top-up on a foreign card', () => {
    for (const { fromUsd, margin } of marginTiers) {
      // Someone who spends this much in a month adds a quarter of it at a time.
      const amount = Math.max(topupLimits.minUsd, fromUsd / 4);
      const received = amount * (1 - 0.054) - 0.3;
      expect(received).toBeGreaterThan(amount / (1 + margin));
    }
  });

  it('charge computers the listed hourly price, however the minutes are counted', () => {
    const start = new Date('2026-12-29T09:17:41.250Z');
    for (const perHour of Object.values(computePerHour)) {
      let units = 0;
      for (let minute = 0; minute < 600; ) {
        const step = Math.min(600 - minute, 1 + (minute % 4));
        units += computeUnits(perHour, new Date(start.getTime() + minute * 60_000), step);
        minute += step;
      }
      expect(Math.abs(units - perHour * 10 * UNITS_PER_USD)).toBeLessThanOrEqual(1);
    }
  });
});

describe('prices written in the guides', () => {
  const guide = (name: string) =>
    readFileSync(join(__dirname, '../../../commons-docs/content/docs/guides', `${name}.mdx`), 'utf8');
  const usd = (value: number) => `$${value < 0.1 ? Number(value.toFixed(3)).toString().padEnd(4, '0') : value.toFixed(2)}`;
  const count = (value: number) => value.toLocaleString('en-US');

  it('match the plans and packs', () => {
    const text = guide('billing');
    for (const plan of Object.values(PLANS).filter((item) => item.priceUsd))
      expect(text).toContain(`(\`${plan.key}\`) | $${plan.priceUsd} | ${count(plan.monthlyCredits)} |`);
    for (const pack of Object.values(TOPUP_PACKS))
      expect(text).toContain(`| \`${pack.key}\` | $${pack.priceUsd} | ${count(pack.credits)} |`);
    for (const size of Object.keys(computePerHour))
      expect(text).toMatch(new RegExp(`${creditsPerMinute(size)}( credits)? for \`${size}\``));
  });

  it('match pay as you go', () => {
    const scaling = guide('scaling').replace(/\s+/g, ' ');
    const { computePerHour: hour, storagePerGbMonth, transferPerGb } = publishedRates();
    expect(scaling).toContain(
      `cost ${usd(hour.starter)}, ${usd(hour.standard)} and ${usd(hour.performance)} an hour`,
    );
    expect(scaling).toContain(`${usd(hour.gpu)} with a GPU`);
    expect(scaling).toContain(
      `more than $${count(marginTiers[1].fromUsd)} in a month, and again after $${count(marginTiers[2].fromUsd)}.`,
    );
    for (const text of [scaling, guide('storage')]) {
      expect(text).toContain(`${usd(storagePerGbMonth)} `);
      expect(text).toContain(`${usd(transferPerGb)}`);
    }
    for (const [size, price] of Object.entries(hour))
      expect(guide('computers')).toMatch(new RegExp(`\`${size}\` \\|.*\\| \\${usd(price)} an hour`));
  });
});
