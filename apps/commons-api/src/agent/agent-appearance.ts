import { isBusinessIcon, suitAvatar } from '@agent-commons/agent-core/avatar';

type Profile = {
  avatar?: string | null;
  instructions?: string | null;
  metadata?: Record<string, unknown>;
};

// Common Business includes application metadata at creation. Earlier rows
// only have the tenant marker or the generated first line of instructions.
export function isBusinessAgent(profile: Profile) {
  return profile.metadata?.application === 'common-business'
    || /^\[common-business tenant:[^\]\n]+\]/.test(profile.instructions ?? '')
    || /^You are .+, an? (?:internal|customer) business agent for .+\.(?:\r?\n|$)/.test(profile.instructions ?? '');
}

export function withBusinessAvatar<T extends Profile>(profile: T) {
  if (isBusinessIcon(profile.avatar) || (!profile.avatar && isBusinessAgent(profile))) {
    return { ...profile, avatar: suitAvatar() };
  }
  return profile;
}
