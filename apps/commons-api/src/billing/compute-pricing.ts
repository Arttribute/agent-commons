import { ComputeProfile } from './plan-catalog';

/**
 * Credits charged per minute of computer uptime, by resource profile.
 *
 * At plan prices an hour comes to about the same as the developer price in
 * rate-card.ts: a standard box uses 240 credits, about $0.14. Tune with the
 * COMPUTE_CREDITS_PER_MIN env override (JSON) after observing real cost.
 */
const DEFAULT_CREDITS_PER_MIN: Record<ComputeProfile, number> = {
  starter: 2,
  standard: 4,
  performance: 8,
  gpu: 60,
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
