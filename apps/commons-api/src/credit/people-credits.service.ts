import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '~/modules/database/database.service';
import {
  appCreditPlan,
  creditKinds,
  needed,
  personPrice,
  type AppCreditPlan,
  type AppOwner,
} from './app-credits';
import { billedApp } from './project-billing';

type Executor = { execute: (query: SQL) => Promise<any> };
type Row = Record<string, any>;
export type Person = {
  id: string;
  balance: number;
  /** Left of the current refill, and what was given or bought. */
  refill: number;
  kept: number;
  used: number;
  refillAt: string | null;
  since: string;
  seenAt: string;
};
/** One call that is about to spend a person's credits. */
export type Claim = {
  price: (call: Omit<Parameters<typeof personPrice>[1], 'service'>) => number;
  /** The call has ended, whatever came of it. */
  release: () => void;
  /** Used, and not in the database yet. */
  spend: (amount: number) => void;
};

const amount = z
  .number()
  .finite()
  .min(0)
  .max(1e9)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Up to two decimals');
const zone = z.string().max(64).refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'Use a time zone such as Africa/Nairobi');
const planInput = z
  .object({
    active: z.boolean().default(true),
    name: z.string().trim().min(1).max(24).default('credits'),
    prices: z
      .object(Object.fromEntries(creditKinds.map((kind) => [kind, amount.optional()])) as Record<string, any>)
      .strict()
      .default({}),
    perDollar: z.number().finite().min(0).max(1e6).default(100),
    start: amount.default(0),
    refill: z
      .object({ amount: amount.refine((value) => value > 0, 'More than 0'), every: z.enum(['day', 'week', 'month']), carry: amount.default(0) })
      .strict()
      .nullable()
      .default(null),
    timezone: zone.default('UTC'),
  })
  .strict();
const change = z
  .object({
    amount: z
      .number()
      .finite()
      .refine((value) => value !== 0 && Math.abs(value) <= 1e9 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'A number other than 0, with up to two decimals'),
    note: z.string().trim().max(200).optional(),
    key: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/).optional(),
  })
  .strict();

function read<T extends z.ZodTypeAny>(shape: T, value: unknown): z.output<T> {
  const parsed = shape.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  throw new BadRequestException(`${issue?.path.join('.') || 'Body'}: ${issue?.message}`);
}
const personId = (value: string) => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value))
    throw new BadRequestException('A person ID takes 1 to 64 letters, digits, dashes or underscores');
  return value;
};
const of = (app: AppOwner) => sql`project_id = ${app.projectId} and principal_id = ${app.principalId}`;
const columns = sql`end_user, refill::float8 as refill, kept::float8 as kept, used::float8 as used, refill_at, created_at, updated_at`;

/**
 * Credits an app gives to its own people: what they start with, how they refill
 * and what each thing costs is up to the app. It only applies to calls that say
 * who they are for, and only once the owner has switched it on.
 */
@Injectable()
export class PeopleCredits {
  private readonly plans = new Map<string, { value: Promise<AppCreditPlan | undefined>; expires: number }>();
  /** In use on this instance and not in the database yet. */
  private readonly owed = new Map<string, number>();

  constructor(private readonly db: DatabaseService) {}

  // ── The owner's choices ───────────────────────────────────────────────────

  async plan(app: AppOwner) {
    return (await appCreditPlan(this.db, app)) ?? null;
  }

  async setPlan(app: AppOwner, body: unknown) {
    const plan = read(planInput, body);
    await this.db.execute(sql`
      insert into app_credit_plan (project_id, principal_id, active, name, prices, per_dollar, start_amount, refill_amount, refill_every, carry, timezone)
      values (${app.projectId}, ${app.principalId}, ${plan.active}, ${plan.name}, ${JSON.stringify(plan.prices)}::text::jsonb,
        ${plan.perDollar}, ${plan.start}, ${plan.refill?.amount ?? 0}, ${plan.refill?.every ?? null}, ${plan.refill?.carry ?? 0}, ${plan.timezone})
      on conflict (project_id, principal_id) do update set active = excluded.active, name = excluded.name, prices = excluded.prices,
        per_dollar = excluded.per_dollar, start_amount = excluded.start_amount, refill_amount = excluded.refill_amount,
        refill_every = excluded.refill_every, carry = excluded.carry, timezone = excluded.timezone, updated_at = now()`);
    this.plans.delete(keyOf(app));
    return this.plan(app);
  }

  /** Read once and kept for half a minute, because every call asks. */
  private current(app: AppOwner) {
    const key = keyOf(app);
    const known = this.plans.get(key);
    if (known && known.expires > Date.now()) return known.value;
    const value = appCreditPlan(this.db, app);
    if (this.plans.size > 5_000) this.plans.clear();
    this.plans.set(key, { value, expires: Date.now() + 30_000 });
    value.catch(() => this.plans.delete(key));
    return value;
  }

  // ── Before and after a call ───────────────────────────────────────────────

  /**
   * Refuses a call the person has no credits for. Undefined when this app does
   * not use credits, or the call is not for a person.
   */
  async claim(service: string): Promise<Claim | undefined> {
    const app = billedApp();
    if (!app?.endUser) return undefined;
    const plan = await this.current(app);
    if (!plan?.active) return undefined;
    const need = needed(plan, service);
    const key = keyOf(app) + '\n' + app.endUser;
    const person = await this.ready(app, app.endUser, plan);
    if (need > 0 && person.balance - (this.owed.get(key) ?? 0) < need - 1e-6)
      throw new HttpException(
        {
          code: 'person_out_of_credits',
          message: `This person has no ${plan.name} left for this.`,
          balance: person.balance,
          needed: need,
          refillAt: person.refillAt,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    const add = (value: number) => {
      const next = (this.owed.get(key) ?? 0) + value;
      if (next > 1e-6) this.owed.set(key, next);
      else this.owed.delete(key);
    };
    add(need);
    let open = true;
    return {
      price: (call) => personPrice(plan, { ...call, service }),
      release: () => {
        if (open) add(-need);
        open = false;
      },
      spend: add,
    };
  }

  /** For work that is charged on its own later, wherever it ends. */
  async check(service: string) {
    (await this.claim(service))?.release();
  }

  /** The person's row, with their start and any refill that is due. */
  private async ready(app: AppOwner, id: string, plan: AppCreditPlan) {
    const [row] = await this.rows(this.db, sql`
      select ${columns}, (refill_at is null or refill_at <= now()) as due from app_person where ${of(app)} and end_user = ${id}`);
    if (row && !(plan.refill && row.due)) return person(row);
    return this.db.transaction((tx: Executor) => this.open(tx, app, id, plan));
  }

  private async open(tx: Executor, app: AppOwner, id: string, plan: AppCreditPlan): Promise<Person> {
    const [made] = await this.rows(tx, sql`
      insert into app_person (project_id, principal_id, end_user, kept) values (${app.projectId}, ${app.principalId}, ${id}, ${plan.start})
      on conflict do nothing returning ${columns}`);
    if (made && plan.start > 0) await this.note(tx, app, id, 'start', plan.start, plan.start);
    const [row] = await this.rows(tx, sql`
      select ${columns}, (refill_at is null or refill_at <= now()) as due from app_person where ${of(app)} and end_user = ${id} for update`);
    if (!plan.refill || !row!.due) return person(row!);
    const { amount: size, every, carry } = plan.refill;
    const step = sql.raw(`interval '1 ${every}'`);
    // Someone who was away for a while gets each refill they missed, up to what
    // may be carried over.
    const [after] = await this.rows(tx, sql`
      update app_person set
        refill = ${size}::numeric + least(${carry}::numeric, refill + ${size}::numeric * greatest(0,
          (select count(*) from generate_series(greatest(coalesce(refill_at, now()), now() - interval '400 days'), now(), ${step})) - 1)),
        refill_at = (date_trunc(${sql.raw(`'${every}'`)}, now() at time zone ${plan.timezone}) + ${step}) at time zone ${plan.timezone}
      where ${of(app)} and end_user = ${id} returning ${columns}`);
    const next = person(after!);
    const before = Number(row!.refill);
    const added = Math.max(size, next.refill - before);
    const lost = before + added - next.refill;
    if (lost > 1e-6) await this.note(tx, app, id, 'expired', -lost, next.balance - added);
    await this.note(tx, app, id, 'refill', added, next.balance);
    return next;
  }

  // ── People ────────────────────────────────────────────────────────────────

  private async mustPlan(app: AppOwner) {
    const plan = await this.plan(app);
    if (!plan)
      throw new ConflictException({
        code: 'app_credits_off',
        message: 'Set up credits for this app first, at agentcommons.io/developers/credits.',
      });
    return plan;
  }

  async list(app: AppOwner, query: { search?: string; after?: string } = {}) {
    const search = (query.search ?? '').trim();
    if (search && !/^[A-Za-z0-9_-]{1,64}$/.test(search)) return { plan: await this.plan(app), people: [], next: null };
    const [at, id] = (query.after ?? '').split('~');
    if (query.after && (!id || !Number.isFinite(Date.parse(at!)))) throw new BadRequestException('Use the "next" value of the page before');
    const [plan, rows] = await Promise.all([
      this.plan(app),
      this.rows(this.db, sql`
        select ${columns}, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as mark from app_person where ${of(app)}
          ${search ? sql`and starts_with(end_user, ${search})` : sql``}
          ${query.after ? sql`and (updated_at, end_user) < (${at}::timestamptz, ${id})` : sql``}
        order by updated_at desc, end_user desc limit 51`),
    ]);
    const last = rows.length > 50 ? rows[49] : undefined;
    return {
      plan,
      people: rows.slice(0, 50).map(person),
      next: last ? `${last.mark}~${last.end_user}` : null,
    };
  }

  /** One person, with what changed their balance and what they used each day. */
  async person(app: AppOwner, id: string) {
    personId(id);
    const plan = await this.mustPlan(app);
    const who = await this.ready(app, id, plan);
    const [entries, days] = await Promise.all([
      this.rows(this.db, sql`
        select at, kind, amount::float8 as amount, balance::float8 as balance, note, key from app_credit_entry
        where ${of(app)} and end_user = ${id} order by at desc limit 50`),
      this.rows(this.db, sql`
        select day::text as day, calls::float8 as calls, person_credits as used from app_user_daily
        where ${of(app)} and end_user = ${id} and person_credits > 0 order by day desc limit 31`),
    ]);
    return {
      ...who,
      unit: plan.name,
      history: entries.map((entry) => ({ ...entry, at: new Date(entry.at).toISOString() })),
      days,
    };
  }

  /** Give credits, or take them back with a minus. Never below zero. */
  async give(app: AppOwner, id: string, body: unknown) {
    personId(id);
    const input = read(change, body);
    const plan = await this.mustPlan(app);
    return this.db.transaction(async (tx: Executor) => {
      const before = await this.open(tx, app, id, plan);
      if (input.key) {
        // Two people's changes can carry the same key at the same moment.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`app_credit:${keyOf(app)}\n${input.key}`}, 0))`);
        const [known] = await this.rows(tx, sql`select end_user, amount::float8 as amount from app_credit_entry where ${of(app)} and key = ${input.key}`);
        if (known && known.end_user !== id) throw new ConflictException('This key was used for someone else');
        if (known) return { ...before, unit: plan.name, changed: Number(known.amount), repeated: true };
      }
      const size = input.amount > 0 ? input.amount : -Math.min(before.balance, -input.amount);
      const [row] = await this.rows(tx, sql`
        update app_person set kept = greatest(0, kept + ${size}::numeric), refill = greatest(0, refill + least(0, kept + ${size}::numeric)),
          updated_at = now() where ${of(app)} and end_user = ${id} returning ${columns}`);
      const after = person(row!);
      await this.note(tx, app, id, size < 0 || input.amount < 0 ? 'taken' : 'given', size, after.balance, input.note, input.key);
      return { ...after, unit: plan.name, changed: size, repeated: false };
    });
  }

  /** For someone who closed their account in the app. */
  async forget(app: AppOwner, id: string) {
    personId(id);
    const gone = await this.db.transaction(async (tx: Executor) => {
      await tx.execute(sql`delete from app_credit_entry where ${of(app)} and end_user = ${id}`);
      return this.rows(tx, sql`delete from app_person where ${of(app)} and end_user = ${id} returning end_user`);
    });
    if (!gone.length) throw new NotFoundException('Nobody here has this ID');
  }

  private note(tx: Executor, app: AppOwner, id: string, kind: string, size: number, balance: number, note?: string, key?: string) {
    return tx.execute(sql`
      insert into app_credit_entry (project_id, principal_id, end_user, kind, amount, balance, note, key)
      values (${app.projectId}, ${app.principalId}, ${id}, ${kind}, ${size}, ${balance}, ${note || null}, ${key ?? null})`);
  }

  private async rows(db: Executor, query: SQL): Promise<Row[]> {
    return Array.from(await db.execute(query)) as Row[];
  }
}

const keyOf = (app: AppOwner) => app.projectId + '\n' + app.principalId;
const time = (value: unknown) => new Date(String(value)).toISOString();
const tidy = (value: number) => Math.round(value * 1e4) / 1e4;
function person(row: Row): Person {
  return {
    id: String(row.end_user),
    balance: tidy(Number(row.refill) + Number(row.kept)),
    refill: Number(row.refill),
    kept: Number(row.kept),
    used: Number(row.used),
    refillAt: row.refill_at ? time(row.refill_at) : null,
    since: time(row.created_at),
    seenAt: time(row.updated_at),
  };
}
