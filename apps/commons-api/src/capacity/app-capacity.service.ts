import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import {
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { EntitlementsService } from '~/billing/entitlements.service';
import { DatabaseService } from '~/modules/database/database.service';
import {
  growth,
  limitNames,
  planLimits,
  refused,
  setting,
  type App,
  type AppLimits,
  type GrowthStep,
} from './app-limits';

type Burst = Pick<AppLimits, 'answersAtOnce' | 'requestsPerMinute'>;
type Capacity = {
  plan: string;
  /** What the app may use at most. */
  allowed: AppLimits;
  /** What applies now, after the owner's own lower settings. */
  limits: AppLimits;
  /** How far it may go for a while when this instance has room. */
  burst: Burst;
  /** Set while a balance pays, because then the limits grow by themselves. */
  grows: { paidUsd: number; next: GrowthStep | null } | null;
  /** Dollars from a developer balance, or plan credits. Null means none. */
  monthlyBudget: number | null;
};
type Window = {
  minute: number;
  left: number;
  taken: number;
  /** The highest limit that was already used up in this minute. */
  full: number;
  pending?: Promise<void>;
};
type Waiter = { user?: string; most: number; enter: () => void };
type Book = {
  app: App;
  limits: AppLimits;
  burst: number;
  active: number;
  /** Answers in progress on the other instances, as last reported. */
  others: number;
  users: Map<string, number>;
  queue: Waiter[];
  seen: number;
  reported: number;
};

const minuteMs = 60_000;
const refusalNames = new Set([
  'overloaded',
  'app_rate_limit',
  'user_rate_limit',
  'app_busy',
  'user_busy',
  'app_budget_reached',
  'insufficient_credits',
  'person_out_of_credits',
]);

/**
 * Shares Agent Commons between apps. An app gets its own allowance instead of
 * its owner's personal one, each person using it gets a slice of that, short
 * bursts wait for a moment, and an instance that is falling behind turns app
 * calls away early so everything else keeps working. While an instance has room,
 * an app that pays from a balance may use more than its limit.
 *
 * Instances agree through Postgres without a write per request: request counts
 * are taken in blocks and answers in progress are reported every two seconds.
 * A limit can be overshot by about that much.
 */
@Injectable()
export class AppCapacityService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AppCapacityService.name);
  private readonly instance = randomUUID();
  private readonly windows = new Map<string, Window>();
  private readonly books = new Map<string, Book>();
  private readonly capacities = new Map<
    string,
    { value: Promise<Capacity>; expires: number }
  >();
  private readonly refusals = new Map<string, { app: App; reason: string; n: number }>();
  private readonly lag = monitorEventLoopDelay({ resolution: 20 });
  private late = 0;
  /** How busy this instance was in the last two seconds, from 0 to 1. */
  private load = 0;
  private spent = performance.eventLoopUtilization();
  private open = 0;
  private timer?: NodeJS.Timeout;
  private ticks = 0;
  private busy = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly entitlements: EntitlementsService,
  ) {}

  onModuleInit() {
    this.lag.enable();
    this.timer = setInterval(() => void this.tick(), 2_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    this.lag.disable();
  }

  // ── Limits ────────────────────────────────────────────────────────────────

  capacity(app: App): Promise<Capacity> {
    const key = app.projectId + '\n' + app.principalId;
    const known = this.capacities.get(key);
    if (known && known.expires > Date.now()) return known.value;
    const value = this.read(app);
    this.capacities.set(key, { value, expires: Date.now() + 30_000 });
    value.catch(() => this.capacities.delete(key));
    return value;
  }

  forget(app: App) {
    this.capacities.delete(app.projectId + '\n' + app.principalId);
  }

  /** As it is now, without remembering it for the calls that follow. */
  async read(app: App): Promise<Capacity> {
    const [plan, rows] = await Promise.all([
      this.entitlements.getPlan(app.principalId),
      this.db.execute(sql`
        select 0 as own, answers_at_once as "answersAtOnce", requests_per_minute as "requestsPerMinute",
          user_answers_at_once as "userAnswersAtOnce", user_requests_per_minute as "userRequestsPerMinute", null::float8 as "monthlyBudget", null::float8 as "paidUsd"
        from app_capacity where project_id = ${app.projectId}
        union all
        select 1, answers_at_once, requests_per_minute, user_answers_at_once, user_requests_per_minute, monthly_budget, null
        from app_control where project_id = ${app.projectId} and principal_id = ${app.principalId}
        union all
        select 2, (kept->>'answersAtOnce')::int, (kept->>'requestsPerMinute')::int,
          (kept->>'userAnswersAtOnce')::int, (kept->>'userRequestsPerMinute')::int, null, null
        from app_owner where project_id = ${app.projectId} and principal_id = ${app.principalId}
          and exists (select 1 from developer_account where principal_id = ${app.principalId} and active)
        union all
        select 3, null, null, null, null, null, (select coalesce(sum(amount_usd), 0)::float8 from developer_charge
          where principal_id = ${app.principalId} and status = 'paid')
        from developer_account where principal_id = ${app.principalId} and active`),
    ]);
    const granted = Array.from(rows).find((row) => Number(row.own) === 0);
    const chosen = Array.from(rows).find((row) => Number(row.own) === 1);
    const kept = Array.from(rows).find((row) => Number(row.own) === 2);
    // Only there while a balance pays.
    const paid = Array.from(rows).find((row) => Number(row.own) === 3);
    const grown = paid && growth(planLimits[plan.key], Number(paid.paidUsd));
    const allowed = { ...(grown?.now ?? planLimits[plan.key]) };
    for (const name of limitNames)
      allowed[name] = Math.max(allowed[name], Number(kept?.[name] ?? 0));
    for (const name of limitNames)
      if (granted?.[name]) allowed[name] = Number(granted[name]);
    // The account's own agent allowance is a floor, never a loss.
    allowed.answersAtOnce = Math.max(
      allowed.answersAtOnce,
      plan.entitlements.maxConcurrentRuns,
    );
    const limits = { ...allowed };
    for (const name of limitNames)
      if (chosen?.[name])
        limits[name] = Math.min(limits[name], Number(chosen[name]));
    // A limit the owner chose is one they want kept.
    const most = (name: keyof Burst) =>
      paid && !chosen?.[name]
        ? Math.round(limits[name] * Math.max(1, setting('APP_BURST', 2)))
        : limits[name];
    return {
      plan: plan.key,
      allowed,
      limits,
      burst: {
        answersAtOnce: most('answersAtOnce'),
        requestsPerMinute: most('requestsPerMinute'),
      },
      grows: grown ? { paidUsd: Number(paid.paidUsd), next: grown.next } : null,
      monthlyBudget:
        chosen?.monthlyBudget == null ? null : Number(chosen.monthlyBudget),
    };
  }

  // ── Requests per minute ───────────────────────────────────────────────────

  /** Runs for every request an app makes, before any work starts. */
  async admit(app: App, res?: Response) {
    if (this.overloaded())
      throw this.refuse(
        app,
        'overloaded',
        'Agent Commons is very busy. Try again in a moment.',
        1 + Math.round(Math.random() * 2),
        {},
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const { limits, burst } = await this.capacity(app);
    // The person first. Someone hammering an app must not use up its allowance.
    if (
      app.endUser &&
      !(await this.take(
        `app:${app.projectId}:user:${app.endUser}`,
        limits.userRequestsPerMinute,
        6,
      ))
    )
      throw this.refuse(
        app,
        'user_rate_limit',
        'This person is sending requests too quickly.',
        this.untilNextMinute(),
        { limit: limits.userRequestsPerMinute },
      );
    const allowed = await this.take(
      `app:${app.projectId}`,
      this.room() ? burst.requestsPerMinute : limits.requestsPerMinute,
      50,
    );
    res?.setHeader?.('X-RateLimit-Limit', limits.requestsPerMinute);
    res?.setHeader?.('X-RateLimit-Reset', this.untilNextMinute());
    if (!allowed)
      throw this.refuse(
        app,
        'app_rate_limit',
        `This app allows ${limits.requestsPerMinute} requests a minute.`,
        this.untilNextMinute(),
        { limit: limits.requestsPerMinute },
      );
    // Someone who left before we got here has already sent their 'close'.
    if (res?.once && !res.destroyed) {
      this.open += 1;
      res.once('close', () => (this.open -= 1));
    }
  }

  private untilNextMinute() {
    return Math.max(1, Math.ceil((minuteMs - (Date.now() % minuteMs)) / 1000));
  }

  /** Counts requests in blocks, so a busy app costs a write per block. */
  private async take(key: string, limit: number, blocks: number) {
    for (;;) {
      const minute = Math.floor(Date.now() / minuteMs);
      let window = this.windows.get(key);
      if (!window || window.minute !== minute) {
        window = { minute, left: 0, taken: 0, full: 0 };
        this.windows.set(key, window);
      }
      if (window.left > 0) {
        window.left -= 1;
        return true;
      }
      if (window.full >= limit) return false;
      const current = window;
      current.pending ??= this.block(
        key,
        minute,
        Math.max(1, Math.floor(limit / blocks)),
        limit,
      )
        .then((granted) => {
          current.left += granted;
          current.taken += granted;
          if (!granted) current.full = Math.max(current.full, limit);
        })
        .finally(() => (current.pending = undefined));
      await current.pending;
    }
  }

  private async block(key: string, minute: number, size: number, limit: number) {
    const start = minute * minuteMs;
    try {
      const rows = await this.db.execute(sql`
        insert into api_rate_limit_bucket (bucket_key, window_start, request_count, expires_at)
        values (${key}, ${new Date(start).toISOString()}, ${size}, ${new Date(start + 600_000).toISOString()})
        on conflict (bucket_key, window_start)
        do update set request_count = api_rate_limit_bucket.request_count + ${size}
        returning request_count`);
      const before = Number(rows[0]?.request_count ?? size) - size;
      return Math.max(0, Math.min(size, limit - before));
    } catch (error) {
      // Counting is not worth an outage. This instance carries on alone.
      this.logger.warn(`Rate window unavailable: ${(error as Error).message}`);
      return size;
    }
  }

  // ── Answers at once ───────────────────────────────────────────────────────

  /**
   * A place for one answer. Waits a few seconds for one to free up, in order,
   * then gives up. Call the returned function when the answer ends.
   */
  async place(app: App): Promise<() => void> {
    const { limits, burst } = await this.capacity(app);
    const book = this.book(app, limits, burst.answersAtOnce);
    const { endUser: user } = app;
    const most = limits.userAnswersAtOnce;
    const enter = () => {
      book.active += 1;
      if (user) book.users.set(user, (book.users.get(user) ?? 0) + 1);
    };
    if (!book.queue.length && this.fits(book, user, most)) enter();
    else {
      const mine = user
        ? book.queue.filter((waiter) => waiter.user === user).length
        : 0;
      const line = Math.min(limits.answersAtOnce, 200);
      if (mine >= most || book.queue.length >= line)
        throw this.full(app, limits, mine >= most);
      await new Promise<void>((resolve, reject) => {
        const waiter: Waiter = {
          user,
          most,
          enter: () => {
            clearTimeout(timeout);
            enter();
            resolve();
          },
        };
        const timeout = setTimeout(
          () => {
            book.queue = book.queue.filter((item) => item !== waiter);
            const person = Boolean(user) && !this.fits(book, user, most) &&
              book.active + book.others < this.most(book);
            reject(this.full(app, limits, person));
          },
          setting('APP_QUEUE_MS', 5_000),
        );
        book.queue.push(waiter);
        this.drain(book);
      });
    }
    let left = false;
    return () => {
      if (left) return;
      left = true;
      book.active -= 1;
      if (user) {
        const now = (book.users.get(user) ?? 1) - 1;
        if (now > 0) book.users.set(user, now);
        else book.users.delete(user);
      }
      this.drain(book);
    };
  }

  private full(app: App, limits: AppLimits, person: boolean) {
    return person
      ? this.refuse(
          app,
          'user_busy',
          'This person already has answers on the way.',
          2,
          { limit: limits.userAnswersAtOnce },
        )
      : this.refuse(
          app,
          'app_busy',
          `This app allows ${limits.answersAtOnce} answers at once.`,
          2,
          { limit: limits.answersAtOnce },
        );
  }

  private book(app: App, limits: AppLimits, burst: number) {
    let book = this.books.get(app.projectId);
    if (!book) {
      book = {
        app,
        limits,
        burst,
        active: 0,
        others: 0,
        users: new Map(),
        queue: [],
        seen: 0,
        reported: 0,
      };
      this.books.set(app.projectId, book);
    }
    book.limits = limits;
    book.burst = burst;
    book.seen = Date.now();
    return book;
  }

  /** Answers this app may have in progress right now. */
  private most(book: Book) {
    return this.room() ? book.burst : book.limits.answersAtOnce;
  }

  private fits(book: Book, user: string | undefined, most: number) {
    return (
      book.active + book.others < this.most(book) &&
      (!user || (book.users.get(user) ?? 0) < most)
    );
  }

  private drain(book: Book) {
    // Someone with too many answers waits without holding up the others.
    for (const waiter of [...book.queue]) {
      if (book.active + book.others >= this.most(book)) return;
      if (!this.fits(book, waiter.user, waiter.most)) continue;
      book.queue = book.queue.filter((item) => item !== waiter);
      waiter.enter();
    }
  }

  // ── Overload ──────────────────────────────────────────────────────────────

  /**
   * Whether apps may go past their limits here. It ends well before calls are
   * turned away, so extra use never costs another app its share.
   */
  private room() {
    return (
      this.late === 0 &&
      this.load < setting('APP_BURST_LOAD_PERCENT', 60) / 100 &&
      this.open < setting('APP_MAX_OPEN_REQUESTS', 500) / 2
    );
  }

  private overloaded() {
    return this.late >= 2 || this.open >= setting('APP_MAX_OPEN_REQUESTS', 500);
  }

  /** Counted for analytics, so an owner can see calls that were turned away. */
  refuse(
    app: App,
    code: string,
    message: string,
    retryAfter: number,
    details?: Record<string, unknown>,
    status?: HttpStatus,
  ) {
    this.countRefusal(app, code);
    return refused(code, message, retryAfter, details, status);
  }

  countRefusal(app: App, code: string) {
    const reason = refusalNames.has(code) ? code : 'other';
    const key = [app.projectId, app.principalId, reason].join('\n');
    const entry = this.refusals.get(key);
    if (entry) entry.n += 1;
    else this.refusals.set(key, { app, reason, n: 1 });
  }

  /** What is happening on this instance and, as last reported, the others. */
  now(app: App) {
    const book = this.books.get(app.projectId);
    return {
      answers: book ? book.active + book.others : 0,
      waiting: book?.queue.length ?? 0,
    };
  }

  // ── Every two seconds ─────────────────────────────────────────────────────

  async tick() {
    const lag = this.lag.percentile(90) / 1e6;
    this.lag.reset();
    const spent = performance.eventLoopUtilization();
    this.load = performance.eventLoopUtilization(spent, this.spent).utilization;
    this.spent = spent;
    this.late = lag > setting('APP_MAX_LAG_MS', 500) ? this.late + 1 : 0;
    if (this.late === 2)
      this.logger.warn(`Turning app calls away: ${Math.round(lag)} ms behind`);
    if (this.busy) return;
    this.busy = true;
    this.ticks += 1;
    try {
      await this.report();
      await this.saveRefusals();
      if (this.ticks % 30 === 0) this.tidy();
      // Clear old rows about once an hour, at a different time per instance.
      if (Math.random() < 1 / 1_800) await this.purge();
    } catch (error) {
      this.logger.warn(`Capacity sync failed: ${(error as Error).message}`);
    } finally {
      this.busy = false;
    }
  }

  private async report() {
    const now = Date.now();
    const books = [...this.books.values()].filter(
      (book) => book.active || book.reported || now - book.seen < 10_000,
    );
    if (!books.length) return;
    const mine = books.map((book) => ({
      project_id: book.app.projectId,
      active: book.active,
    }));
    const rows = await this.db.execute(sql`
      with mine as (
        insert into app_instance_load (project_id, instance_id, active, seen_at)
        select project_id, ${this.instance}::uuid, active, now()
        from jsonb_to_recordset(${JSON.stringify(mine)}::text::jsonb) as r(project_id text, active integer)
        on conflict (project_id, instance_id)
        do update set active = excluded.active, seen_at = excluded.seen_at
        returning project_id)
      select project_id, sum(active)::int as active from app_instance_load
      where project_id in (select project_id from mine)
        and instance_id <> ${this.instance}::uuid and seen_at > now() - interval '8 seconds'
      group by project_id`);
    const others = new Map(
      Array.from(rows, (row) => [String(row.project_id), Number(row.active)]),
    );
    for (const [index, book] of books.entries()) {
      book.reported = mine[index]!.active;
      book.others = others.get(book.app.projectId) ?? 0;
      this.drain(book);
    }
  }

  private async saveRefusals() {
    if (!this.refusals.size) return;
    const entries = [...this.refusals.values()];
    this.refusals.clear();
    try {
      await this.db.execute(sql`
        insert into app_usage_hourly (project_id, principal_id, hour, service, model, calls)
        select project_id, principal_id, date_trunc('hour', now()), 'refused', reason, n
        from jsonb_to_recordset(${JSON.stringify(
          entries.map(({ app, reason, n }) => ({
            project_id: app.projectId,
            principal_id: app.principalId,
            reason,
            n,
          })),
        )}::text::jsonb) as r(project_id text, principal_id text, reason text, n bigint)
        on conflict (project_id, principal_id, hour, service, model, agent_id)
        do update set calls = app_usage_hourly.calls + excluded.calls`);
    } catch (error) {
      for (const { app, reason, n } of entries)
        for (let i = 0; i < Math.min(n, 1); i += 1) this.countRefusal(app, reason);
      throw error;
    }
  }

  private tidy() {
    const minute = Math.floor(Date.now() / minuteMs);
    for (const [key, window] of this.windows)
      if (window.minute < minute && !window.pending) this.windows.delete(key);
    for (const [key, book] of this.books)
      if (!book.active && !book.queue.length && !book.reported && Date.now() - book.seen > 5 * minuteMs)
        this.books.delete(key);
    for (const [key, item] of this.capacities)
      if (item.expires < Date.now()) this.capacities.delete(key);
  }

  private async purge() {
    const days = Math.round(setting('APP_USAGE_RETENTION_DAYS', 30));
    await this.db.execute(sql`
      delete from app_usage where id in (
        select id from app_usage where at < now() - make_interval(days => ${days}) limit 20000)`);
    await this.db.execute(sql`delete from app_user_daily where day < current_date - 400`);
    await this.db.execute(sql`delete from app_instance_load where seen_at < now() - interval '1 hour'`);
  }
}
