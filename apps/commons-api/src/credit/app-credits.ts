import { sql } from 'drizzle-orm';

/** What an app can put its own price on. The rest is charged by use. */
export const creditKinds = [
  'answer',
  'image',
  'video',
  'music',
  'speech',
  'transcription',
  'live',
  'search',
  'decisions',
] as const;
export type CreditKind = (typeof creditKinds)[number];

const kinds: Record<string, CreditKind> = {
  answers: 'answer',
  image_generation: 'image',
  video_generation: 'video',
  music_generation: 'music',
  audio_generation: 'music',
  speech: 'speech',
  text_to_speech: 'speech',
  transcription: 'transcription',
  realtime: 'live',
  web_search: 'search',
  decisions: 'decisions',
  runtime_decisions: 'decisions',
};
/** The app's own running costs, never a person's. */
const unmetered = new Set(['transfer', 'storage']);

export type AppCreditPlan = {
  active: boolean;
  name: string;
  /** Credits for one call of a kind, or for a minute of a live call. */
  prices: Partial<Record<CreditKind, number>>;
  /** Credits for each dollar of use, for everything without its own price. */
  perDollar: number;
  /** Given once, the first time someone is seen. */
  start: number;
  refill: { amount: number; every: 'day' | 'week' | 'month'; carry: number } | null;
  timezone: string;
};

type Executor = { execute: (query: any) => Promise<any> };
export type AppOwner = { projectId: string; principalId: string };

/** The plan an app has switched on, or undefined. */
export async function appCreditPlan(db: Executor, app: AppOwner) {
  const [row] = Array.from(
    await db.execute(sql`
      select active, name, prices, per_dollar, start_amount::float8 as start_amount, refill_amount::float8 as refill_amount,
        refill_every, carry::float8 as carry, timezone
      from app_credit_plan where project_id = ${app.projectId} and principal_id = ${app.principalId}`),
  ) as Record<string, any>[];
  return row && readPlan(row);
}

function readPlan(row: Record<string, any>): AppCreditPlan {
  return {
    active: Boolean(row.active),
    name: String(row.name),
    prices: typeof row.prices === 'string' ? JSON.parse(row.prices) : row.prices ?? {},
    perDollar: Number(row.per_dollar),
    start: Number(row.start_amount),
    refill: row.refill_every
      ? { amount: Number(row.refill_amount), every: row.refill_every, carry: Number(row.carry) }
      : null,
    timezone: String(row.timezone),
  };
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;
const fixed = (plan: AppCreditPlan, service: string) => {
  const kind = kinds[service];
  return kind && plan.prices[kind];
};

/** What someone must have before a call of this kind starts. */
export function needed(plan: AppCreditPlan, service: string) {
  if (unmetered.has(service)) return 0;
  const price = fixed(plan, service);
  // By use, the price is only known afterwards. Anything left will do.
  return price ?? (plan.perDollar > 0 ? 0.0001 : 0);
}

/**
 * What a finished call costs the person. `first` is false for the later model
 * calls of an answer that has already been counted.
 */
export function personPrice(
  plan: AppCreditPlan,
  call: { service: string; priceUsd: number; credits: number; units?: number; durationMs?: number; first?: boolean },
) {
  if (unmetered.has(call.service)) return 0;
  const price = fixed(plan, call.service);
  if (price === undefined) {
    // An app that pays with plan credits counts a thousand of them as a dollar.
    const dollars = call.priceUsd + call.credits / Number(process.env.CREDIT_UNITS_PER_USD || 1000);
    return round(dollars * plan.perDollar);
  }
  if (kinds[call.service] === 'live')
    return round((price * (call.durationMs ? call.durationMs / 1000 : call.units ?? 0)) / 60);
  return call.first === false ? 0 : price;
}

/** Takes from the refill first, then from what the person was given. */
export const takeFromPerson = (amount: ReturnType<typeof sql>) => sql`
  refill = greatest(0, person.refill - ${amount}),
  kept = greatest(0, person.kept - greatest(0, ${amount} - person.refill)),
  used = person.used + ${amount}, updated_at = now()`;
