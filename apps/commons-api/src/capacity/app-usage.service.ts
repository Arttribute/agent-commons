import { BadRequestException, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { DatabaseService } from '~/modules/database/database.service';
import { AppCapacityService } from './app-capacity.service';
import { limitNames, type App, type AppLimits } from './app-limits';
import { ownersOf } from './app-owner.service';

const dayMs = 86_400_000;
const numbers = [
  'calls',
  'inputTokens',
  'outputTokens',
  'cachedTokens',
  'units',
  'durationMs',
  'credits',
  'priceUsd',
  'costUsd',
] as const;

export type Controls = Partial<AppLimits> & { monthlyBudget?: number | null };

/** Reads the hourly totals written with every charge. */
@Injectable()
export class AppUsageService {
  constructor(
    private readonly db: DatabaseService,
    private readonly capacity: AppCapacityService,
  ) {}

  range(from?: string, to?: string) {
    const end = to ? new Date(to) : new Date();
    const start = from ? new Date(from) : new Date(end.getTime() - 30 * dayMs);
    const span = end.getTime() - start.getTime();
    if (!Number.isFinite(span) || span <= 0 || span > 400 * dayMs)
      throw new BadRequestException(
        'Use from and to as ISO times, up to 400 days apart',
      );
    return { start, end, by: span <= 3 * dayMs ? 'hour' : 'day' } as const;
  }

  /** Everything about one app, or every app the owner pays for. */
  async report(
    owner: { principalId: string; projectId?: string },
    query: { from?: string; to?: string },
  ) {
    const { start, end, by } = this.range(query.from, query.to);
    const mine = owner.projectId
      ? sql`project_id = ${owner.projectId} and principal_id = ${ownersOf({ projectId: owner.projectId, principalId: owner.principalId })}`
      : sql`principal_id = ${owner.principalId}`;
    const hours = sql`${mine} and hour >= date_trunc('hour', ${start.toISOString()}::timestamptz) and hour < ${end.toISOString()}::timestamptz`;
    const sums = sql`sum(calls)::float8 as calls, sum(input_tokens)::float8 as "inputTokens",
      sum(output_tokens)::float8 as "outputTokens", sum(cached_tokens)::float8 as "cachedTokens",
      sum(units)::float8 as units, sum(duration_ms)::float8 as "durationMs", sum(credits)::float8 as credits,
      sum(price_usd)::float8 as "priceUsd", sum(cost_usd)::float8 as "costUsd"`;
    const days = sql`${mine} and day >= (${start.toISOString()}::timestamptz at time zone 'UTC')::date
      and day <= (${end.toISOString()}::timestamptz at time zone 'UTC')::date`;
    const [series, breakdown, refusals, people, top, projects] =
      await Promise.all([
        this.rows(sql`
          select date_trunc(${sql.raw(by === 'hour' ? "'hour'" : "'day'")}, hour at time zone 'UTC') at time zone 'UTC' as at,
            service, ${sums}
          from app_usage_hourly where ${hours} group by 1, 2 order by 1, 2`),
        this.rows(sql`
          select service, model, nullif(agent_id, '') as "agentId", ${sums}
          from app_usage_hourly where ${hours} and service <> 'refused'
          group by 1, 2, 3 order by sum(price_usd) desc, sum(credits) desc, sum(calls) desc limit 200`),
        this.rows(sql`
          select model as reason, sum(calls)::float8 as calls from app_usage_hourly
          where ${hours} and service = 'refused' group by 1 order by 2 desc`),
        this.rows(sql`
          select day::text as day, count(*)::int as people from app_user_daily where ${days} group by 1 order by 1`),
        this.rows(sql`
          select end_user as id, sum(calls)::float8 as calls, sum(credits)::float8 as credits,
            sum(price_usd)::float8 as "priceUsd", sum(person_credits)::float8 as "personCredits", count(*)::int as days
          from app_user_daily where ${days} group by 1 order by sum(price_usd) desc, sum(calls) desc limit 25`),
        owner.projectId
          ? []
          : this.rows(sql`
          select project_id as "projectId", ${sums} from app_usage_hourly
          where ${hours} and service <> 'refused' group by 1 order by sum(price_usd) desc, sum(calls) desc limit 100`),
      ]);
    const served = series.filter((row) => row.service !== 'refused');
    const totals = Object.fromEntries(
      numbers.map((name) => [
        name,
        served.reduce((sum, row) => sum + Number(row[name] ?? 0), 0),
      ]),
    ) as Record<(typeof numbers)[number], number>;
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      by,
      // Our own cost is not the customer's business.
      totals: hideCost(totals),
      series: series.map((row) => ({
        ...hideCost(row),
        at: new Date(String(row.at)).toISOString(),
      })),
      breakdown: breakdown.map(hideCost),
      refused: refusals,
      people: {
        /** Different people a day, by the IDs the app sent. */
        daily: people,
        top,
      },
      ...(owner.projectId ? {} : { projects: projects.map(hideCost) }),
    };
  }

  /** What each of these requests ran and was charged. Kept as long as calls are. */
  async calls(app: App, requestIds: string[]) {
    const ids = [...new Set(requestIds)].filter((id) =>
      /^[A-Za-z0-9_.:-]{1,100}$/.test(id),
    );
    if (!ids.length || ids.length > 100)
      throw new BadRequestException('Ask for 1 to 100 request IDs');
    return this.rows(sql`
      select request_id as "requestId", service, provider, model, agent_id as "agentId",
        end_user as "endUser", input_tokens::float8 as "inputTokens", output_tokens::float8 as "outputTokens",
        cached_tokens::float8 as "cachedTokens", units::float8 as units, duration_ms::float8 as "durationMs",
        credits, price_usd as "priceUsd", person_credits as "personCredits", at
      from app_usage where project_id = ${app.projectId} and principal_id = ${ownersOf(app)}
        and request_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}) order by at`);
  }

  /** What the app may use, what the owner chose, and what is happening now. */
  async limits(app: App) {
    const [capacity, minute] = await Promise.all([
      this.capacity.capacity(app),
      this.rows(sql`
        select request_count from api_rate_limit_bucket
        where bucket_key = ${'app:' + app.projectId} and window_start = date_trunc('minute', now())`),
    ]);
    const { limits, allowed, burst, grows, plan, monthlyBudget } = capacity;
    return {
      plan,
      allowed,
      limits,
      burst,
      grows,
      monthlyBudget,
      now: {
        ...this.capacity.now(app),
        requestsThisMinute: Math.min(
          burst.requestsPerMinute,
          Number(minute[0]?.request_count ?? 0),
        ),
      },
    };
  }

  /** An owner can lower their app's limits, never raise them past its allowance. */
  async control(app: App, input: Controls) {
    const { allowed } = await this.capacity.capacity(app);
    const chosen = limitNames.map((name) => {
      const value = input[name];
      if (value === undefined || value === null) return null;
      if (!Number.isInteger(value) || value < 1 || value > allowed[name])
        throw new BadRequestException(
          `${name} takes 1 to ${allowed[name].toLocaleString('en')}`,
        );
      return value;
    });
    const budget = input.monthlyBudget ?? null;
    if (budget !== null && !(Number.isFinite(budget) && budget >= 0 && budget <= 1e9))
      throw new BadRequestException('monthlyBudget takes a positive amount');
    const [answers, requests, userAnswers, userRequests] = chosen;
    await this.db.execute(sql`
      insert into app_control (project_id, principal_id, answers_at_once, requests_per_minute, user_answers_at_once, user_requests_per_minute, monthly_budget)
      values (${app.projectId}, ${app.principalId}, ${answers}, ${requests}, ${userAnswers}, ${userRequests}, ${budget})
      on conflict (project_id, principal_id) do update set answers_at_once = excluded.answers_at_once,
        requests_per_minute = excluded.requests_per_minute, user_answers_at_once = excluded.user_answers_at_once,
        user_requests_per_minute = excluded.user_requests_per_minute, monthly_budget = excluded.monthly_budget, updated_at = now()`);
    this.capacity.forget(app);
    return this.limits(app);
  }

  /** A month in lines that add up to what was charged, for bookkeeping. */
  async statement(principalId: string, month: string, projectId?: string) {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
      throw new BadRequestException('Expected YYYY-MM in UTC');
    const start = `${month}-01T00:00:00Z`;
    const rows = await this.rows(sql`
      select to_char(hour at time zone 'UTC', 'YYYY-MM-DD') as day, project_id as "projectId", service, model,
        nullif(agent_id, '') as "agentId", sum(calls)::float8 as calls, sum(input_tokens)::float8 as "inputTokens",
        sum(output_tokens)::float8 as "outputTokens", sum(cached_tokens)::float8 as "cachedTokens", sum(units)::float8 as units,
        sum(credits)::float8 as credits, sum(price_usd)::float8 as "priceUsd"
      from app_usage_hourly
      where principal_id = ${principalId} and hour >= ${start}::timestamptz and hour < ${start}::timestamptz + interval '1 month'
        and service <> 'refused' ${projectId ? sql`and project_id = ${projectId}` : sql``}
      group by 1, 2, 3, 4, 5 order by 1, 2, 3, 4`);
    const total = (name: string) =>
      rows.reduce((sum, row) => sum + Number(row[name] ?? 0), 0);
    return {
      month,
      priceUsd: Math.round(total('priceUsd') * 1e4) / 1e4,
      credits: total('credits'),
      calls: total('calls'),
      rows,
    };
  }

  private async rows(query: SQL): Promise<Record<string, any>[]> {
    return Array.from(await this.db.execute(query)) as Record<string, any>[];
  }
}

function hideCost<T extends Record<string, any>>(row: T) {
  const { costUsd: _, ...rest } = row;
  return rest;
}

/** A spreadsheet must never run a value as a formula. */
export function toCsv(rows: Record<string, unknown>[]) {
  const names = [
    'day',
    'projectId',
    'service',
    'model',
    'agentId',
    'calls',
    'inputTokens',
    'outputTokens',
    'cachedTokens',
    'units',
    'credits',
    'priceUsd',
  ];
  const cell = (value: unknown) => {
    if (typeof value === 'number') return String(value);
    const text = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return (
    [names.join(','), ...rows.map((row) => names.map((name) => cell(row[name])).join(','))].join('\n') + '\n'
  );
}
