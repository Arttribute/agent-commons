import { ComputeProfile } from './plan-catalog';

/**
 * Credits charged per minute of computer uptime, by resource profile.
 *
 * Anchoring: E2B and Daytona sell a 2 vCPU, 4 GiB sandbox for about $0.17 an
 * hour (December 2026). A standard box here costs 240 credits an hour, about
 * $0.18 at plan prices, against a node share of $0.03 to $0.09. Tune with the
 * COMPUTE_CREDITS_PER_MIN env override (JSON) after observing real cost.
 */
const DEFAULT_CREDITS_PER_MIN: Record<ComputeProfile, number> = {
  starter: 2,
  standard: 4,
  performance: 8,
  gpu: 54,
};

let cached: Record<ComputeProfile, number> | null = null;

export function creditsPerMinute(profile: string): number {
  if (!cached) {
    cached = { ...DEFAULT_CREDITS_PER_MIN };
    const override = process.env.COMPUTE_CREDITS_PER_MIN;
    if (override) {
      try {
        Object.assign(cached, JSON.parse(override));
      } catch {
        // ignore malformed override; fall back to defaults
      }
    }
  }
  return cached[profile as ComputeProfile] ?? DEFAULT_CREDITS_PER_MIN.standard;
}
