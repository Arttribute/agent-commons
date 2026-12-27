import { API } from './site';

export const kinds = ['text', 'image', 'video', 'speech', 'transcription', 'live', 'music', 'decisions'] as const;
export type Kind = (typeof kinds)[number];
export type Model = {
  id: string;
  name: string;
  kind: Kind;
  makerName: string;
  description: string;
  access: 'ready' | 'own_key' | 'self_hosted';
  contextWindow?: number;
  prices: { label: string; usd: number; unit: string }[];
  endpoint: { method: string; path: string };
  recommended?: boolean;
};

/**
 * The live model list, so the docs never fall behind it. Nothing to show is
 * fine: every table that uses this also links to the catalogue.
 */
export async function models(): Promise<Model[]> {
  try {
    const response = await fetch(`${API}/v1/catalog`, { next: { revalidate: 600 }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return [];
    return (await response.json()).data.models;
  } catch {
    return [];
  }
}

const usd = (value: number) => `$${value < 0.1 ? Number(value.toPrecision(3)) : value.toFixed(2)}`;
/** One line of prices. The catalogue has every size and quality. */
export function priceOf(model: Model): string {
  const find = (label: string) => model.prices.find((price) => price.label === label);
  const input = find('Input');
  const output = find('Output');
  if (input && output) return `${usd(input.usd)} in, ${usd(output.usd)} out`;
  const [lowest, next] = model.prices.filter((price) => price.label !== 'Each reference image').sort((a, b) => a.usd - b.usd);
  const shown = find('Standard') ?? lowest;
  if (!shown) return '';
  return `${next && shown === lowest ? 'From ' : ''}${usd(shown.usd)} per ${shown.unit}`;
}

/** Models that work with a project key alone, best first. */
export function offered(list: Model[], kind: Kind): Model[] {
  return list
    .filter((model) => model.kind === kind && model.access === 'ready')
    .sort((a, b) => Number(b.recommended ?? false) - Number(a.recommended ?? false));
}

const context = (size?: number) => (!size ? '' : size >= 1_000_000 ? `${Number((size / 1_000_000).toFixed(1))}M` : `${Math.round(size / 1000)}K`);
export function table(list: Model[], kind: Kind): { head: string[]; rows: string[][] } {
  const words = kind === 'text';
  return {
    head: ['Model', 'ID', ...(words ? ['Context', 'Price for 1M tokens'] : ['Price'])],
    rows: offered(list, kind).map((model) => [model.name, model.id, ...(words ? [context(model.contextWindow)] : []), priceOf(model)]),
  };
}
