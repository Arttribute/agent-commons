import { MEDIA_MODEL_REGISTRY, isMediaModelPriceConfigured } from '~/media/media-model.registry';
import type { MediaModelDescriptor } from '~/media/media.types';
import { modelArkApiKey } from '~/utils/modelark';

/**
 * ready: call it with a project key. own_key: runs on the developer's own
 * provider key, added to an agent. self_hosted: runs on their own machine.
 */
export type Access = 'ready' | 'own_key' | 'self_hosted' | 'unavailable';

const set = (...names: string[]) => names.some((name) => Boolean(process.env[name]?.trim()));

let freeHealth: { until: number; value: Promise<boolean> } | undefined;
/** The free model stays hidden until its service answers. */
export function hostedFreeAvailable(): Promise<boolean> {
  const base = process.env.HOSTED_FREE_MODEL_BASE_URL;
  if (!base || !process.env.HOSTED_FREE_MODEL_API_KEY) return Promise.resolve(false);
  if (freeHealth && Date.now() < freeHealth.until) return freeHealth.value;
  const value = (async () => {
    try {
      const url = new URL(base);
      url.pathname = '/health';
      url.search = '';
      return (await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok;
    } catch {
      return false;
    }
  })();
  freeHealth = { until: Date.now() + 30_000, value };
  return value;
}

export async function textModelAccess(provider: string): Promise<Access> {
  switch (provider) {
    case 'openai':
      return set('OPENAI_API_KEY') ? 'ready' : 'own_key';
    case 'anthropic':
      return set('ANTHROPIC_API_KEY') ? 'ready' : 'own_key';
    case 'google':
      return set('GOOGLE_API_KEY', 'GEMINI_API_KEY') ? 'ready' : 'own_key';
    case 'mistral':
      return set('MISTRAL_API_KEY') ? 'ready' : 'own_key';
    case 'groq':
      return set('GROQ_API_KEY') ? 'ready' : 'own_key';
    case 'byteplus':
      return modelArkApiKey() ? 'ready' : 'unavailable';
    case 'hosted-free':
      return (await hostedFreeAvailable()) ? 'ready' : 'unavailable';
    case 'ollama':
      return 'self_hosted';
    default:
      return 'own_key';
  }
}

export function mediaReady(model: MediaModelDescriptor) {
  const provider: Record<string, boolean> = {
    openai: set('OPENAI_API_KEY'),
    google: set('GOOGLE_API_KEY', 'GEMINI_API_KEY'),
    kling: set('KLING_ACCESS_KEY') && set('KLING_SECRET_KEY'),
    byteplus: Boolean(modelArkApiKey()),
  };
  return Boolean(provider[model.provider]) && isMediaModelPriceConfigured(model) && !retired(model);
}

/** The provider has switched these off. Old projects may still name them. */
export const retired = (model: MediaModelDescriptor) => /^sora-/.test(model.modelId);

const seen = new Map<string, number>();
for (const model of MEDIA_MODEL_REGISTRY) seen.set(model.modelId, (seen.get(model.modelId) ?? 0) + 1);
/** What to send as `model`. A few names cover both images and video. */
export const mediaId = (model: MediaModelDescriptor) =>
  seen.get(model.modelId) === 1 ? model.modelId : model.modelKey;

export const findMedia = (id: string) =>
  MEDIA_MODEL_REGISTRY.find((model) => mediaId(model) === id || model.modelKey === id);
