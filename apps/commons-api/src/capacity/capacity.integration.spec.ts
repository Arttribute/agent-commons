import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { firstValueFrom, from } from 'rxjs';
import * as schema from '#/models/schema';
import { DeveloperBillingService } from '~/billing/developer-billing.service';
import { EntitlementsService } from '~/billing/entitlements.service';
import { UNITS_PER_USD, marginFor, storagePerGbMonth } from '~/billing/rate-card';
import { CreditService } from '~/credit/credit.service';
import { PeopleCredits } from '~/credit/people-credits.service';
import {
  ProjectBillingInterceptor,
  balanceOf,
} from '~/credit/project-billing';
import { UsageService } from '~/modules/usage/usage.service';
import { StatementController } from '~/partner/statement.controller';
import { StorageTotals } from '~/partner/storage-totals';
import { AppCapacityService } from './app-capacity.service';
import { AppMeter } from './app-meter.service';
import { AppOwnerService } from './app-owner.service';
import { AppUsageService, toCsv } from './app-usage.service';
import type { App } from './app-limits';
import { StorageBillingService } from './storage-billing.service';

jest.setTimeout(60_000);
const url = process.env.APP_CAPACITY_TEST_DATABASE_URL;

// Two API instances share one real database, because everything here is about
// what happens when they act at the same time.
(url ? describe : describe.skip)('apps on shared capacity', () => {
  const namespace = `capacity_${randomUUID().replaceAll('-', '')}`;
  let client: ReturnType<typeof postgres>;
  const stripe = {
    configured: true,
    stripe: {
      checkout: {
        sessions: {
          create: jest.fn(async () => ({ id: 'cs_' + randomUUID(), url: 'https://stripe' })),
          retrieve: jest.fn(),
        },
      },
      paymentIntents: { create: jest.fn(), retrieve: jest.fn() },
    },
  };
  const billing = {
    appOrigin: () => 'https://app',
    appEnv: () => 'test',
    getOrCreateCustomer: async () => 'cus_1',
    contact: async () => null,
    forgetCard: jest.fn(async () => undefined),
    listPaymentMethods: async () => ({
      defaultPaymentMethodId: null,
      paymentMethods: [{ id: 'pm_1', brand: 'visa', last4: '4242' }],
    }),
  };

  function instance() {
    const db = drizzle(client, { schema }) as any;
    const credits = new CreditService(db);
    const entitlements = new EntitlementsService(db);
    const developer = new DeveloperBillingService(
      db,
      credits,
      billing as any,
      stripe as any,
    );
    const people = new PeopleCredits(db);
    const usage = new UsageService(db, credits, entitlements, developer, people);
    const capacity = new AppCapacityService(db, entitlements);
    const meter = new AppMeter(db, credits, usage, capacity, developer, people);
    return {
      db,
      credits,
      people,
      developer,
      usage,
      capacity,
      meter,
      reports: new AppUsageService(db, capacity),
      storage: new StorageBillingService(db, credits, developer),
      owners: new AppOwnerService(db, capacity, credits, developer),
    };
  }
  let one: ReturnType<typeof instance>;
  let two: ReturnType<typeof instance>;
  const app = (extra: Partial<App> = {}): App => ({
    projectId: 'p-' + randomUUID(),
    principalId: 'owner-' + randomUUID(),
    workspaceId: 'w',
    ...extra,
  });
  /** Runs work the way a signed app request does. */
  const asApp = <T>(who: App, work: () => Promise<T>): Promise<T> =>
    firstValueFrom(
      new ProjectBillingInterceptor().intercept(
        {
          getType: () => 'http',
          switchToHttp: () => ({
            getRequest: () => ({
              principal: { authMethod: 'gateway', scopes: [], ...who },
            }),
            getResponse: () => ({ setHeader() {} }),
          }),
        } as any,
        { handle: () => from(Promise.resolve().then(work)) },
      ) as any,
    );
  const model = { provider: 'openai', modelId: 'gpt-5.5', isByok: false };
  const answer = (on: typeof one, who: App, costUsd = 0.004, wait = 1) =>
    asApp(who, async () => {
      const lease = await on.meter.authorizeAgentRun({
        principalId: who.principalId,
        agentId: 'agent-1',
        traceId: randomUUID(),
        ...model,
      } as any);
      try {
        await on.meter.authorizeModelCall({
          reservationId: lease!.reservationId,
          ...model,
          prompts: ['Hello'],
          maxOutputTokens: 300,
        } as any);
        await new Promise((done) => setTimeout(done, wait));
        await on.meter.record({
          agentId: 'agent-1',
          ...model,
          inputTokens: 900,
          outputTokens: 80,
          costUsd,
          creditReservationId: lease!.reservationId,
        } as any);
      } finally {
        await on.meter.finalizeAgentRun(lease!.reservationId);
      }
    });
  const give = (principalId: string, amount: number) =>
    one.credits.grant({
      principalId,
      principalType: 'user',
      amount,
      eventType: 'test',
      sourcePlatform: 'agent_commons',
      idempotencyKey: randomUUID(),
    } as any);
  const allow = (who: App, answers: number, requests = 100_000, userAnswers = 1_000) =>
    client`insert into app_capacity (project_id, answers_at_once, requests_per_minute, user_answers_at_once, reason)
      values (${who.projectId}, ${answers}, ${requests}, ${userAnswers}, 'test')`;
  const totals = async (who: App, account = who.principalId) => {
    const [[ledger], [hours], [calls], [holder]] = await Promise.all([
      client`select coalesce(-sum(amount), 0)::float8 as n from credit_ledger_entry where principal_id = ${account} and direction = 'debit' and voided_at is null`,
      client`select coalesce(sum(credits), 0)::float8 as credits, coalesce(sum(price_usd), 0)::float8 as usd, coalesce(sum(calls), 0)::int as calls
        from app_usage_hourly where project_id = ${who.projectId} and service <> 'refused'`,
      client`select count(*)::int as n from app_usage where project_id = ${who.projectId}`,
      client`select balance::float8 as balance, reserved::float8 as reserved from credit_account where principal_id = ${account}`,
    ]);
    return {
      debited: ledger!.n as number,
      credits: hours!.credits as number,
      usd: hours!.usd as number,
      hourlyCalls: hours!.calls as number,
      calls: calls!.n as number,
      balance: holder?.balance as number,
      reserved: holder?.reserved as number,
    };
  };

  beforeAll(async () => {
    client = postgres(url!, {
      max: 8,
      connection: { search_path: namespace },
      onnotice: () => {},
      ssl: false,
    });
    await client.unsafe(`create schema ${namespace}`);
    const migrate = async (path: string) =>
      client.unsafe(
        readFileSync(path, 'utf8')
          .replace('create extension if not exists "uuid-ossp";', '')
          .replaceAll('public.', `${namespace}.`),
      );
    await migrate('migrations/add-credit-ledger.sql');
    await migrate('migrations/versioned/010_credit_system_hardening.sql');
    await migrate('migrations/versioned/002_billing.sql');
    await migrate('migrations/versioned/050_agent_run_limit_override.sql');
    await migrate('migrations/versioned/051_agent_computer_access_grant.sql');
    await client.unsafe(`
      create table agent (agent_id text primary key, name text, avatar text, owner text, owner_user_id text, workspace_id text,
        is_default boolean not null default false, is_system_managed boolean not null default false);
      insert into agent values ('agent-1');
      create table agent_wallet (agent_id text);
      create table agent_skill (agent_id text, skill_id text, is_enabled boolean);
      create table skill (skill_id text, owner_id text);
      create table agent_tool (agent_id text, tool_id text, is_enabled boolean);
      create table tool (tool_id text, owner text);
      create table agent_computer_instance (agent_id text, owner_user_id text, workspace_id text);
      create table code_project (agent_id text, owner_user_id text, workspace_id text);
      create table library_item (source_agent_id text, owner_user_id text, workspace_id text);
      create table session (agent_id text, initiator text);
      create table task (agent_id text, created_by text);
      create table usage_event (event_id uuid primary key, agent_id text not null, session_id uuid, provider text not null,
        model_id text not null, input_tokens integer not null default 0, output_tokens integer not null default 0,
        cached_tokens integer not null default 0, total_tokens integer not null default 0, cost_usd real not null default 0,
        duration_ms integer, trace_id uuid, created_at timestamptz not null default now())`);
    await migrate('migrations/versioned/054_app_capacity.sql');
    // The pipeline can run a migration again after an interrupted deploy.
    await migrate('migrations/versioned/054_app_capacity.sql');
    await migrate('migrations/versioned/055_app_usage_request.sql');
    await migrate('migrations/versioned/055_app_usage_request.sql');
    await migrate('migrations/versioned/057_app_owner.sql');
    await migrate('migrations/versioned/057_app_owner.sql');
    await migrate('migrations/versioned/058_app_credits.sql');
    await migrate('migrations/versioned/058_app_credits.sql');
    one = instance();
    two = instance();
  });
  afterEach(() => jest.clearAllMocks());
  afterAll(async () => {
    if (!client) return;
    await client.unsafe(`drop schema ${namespace} cascade`);
    await client.end();
  });

  describe('limits', () => {
    it('start from the plan, can be raised by us and lowered by the owner', async () => {
      const who = app();
      expect((await one.capacity.capacity(who)).limits).toMatchObject({
        answersAtOnce: 20,
        requestsPerMinute: 600,
      });
      await expect(
        one.reports.control(who, { answersAtOnce: 21 }),
      ).rejects.toThrow('1 to 20');
      const lower = await one.reports.control(who, {
        answersAtOnce: 5,
        monthlyBudget: 100,
      });
      expect(lower).toMatchObject({
        limits: { answersAtOnce: 5, requestsPerMinute: 600 },
        allowed: { answersAtOnce: 20 },
        monthlyBudget: 100,
      });
      await allow(who, 1_000);
      one.capacity.forget(who);
      expect(await one.capacity.capacity(who)).toMatchObject({
        allowed: { answersAtOnce: 1_000 },
        limits: { answersAtOnce: 5 },
      });
      // Someone who guesses a project ID changes nothing about it.
      const other = { ...who, principalId: 'someone-else' };
      await one.reports.control(other, { answersAtOnce: 1 });
      one.capacity.forget(who);
      expect((await one.capacity.capacity(who)).limits.answersAtOnce).toBe(5);
    });

    it('grow with what the owner has paid in, up to what there are servers for', async () => {
      const who = app();
      const now = async () => {
        one.capacity.forget(who);
        return one.reports.limits(who);
      };
      const pay = (usd: number, status = 'paid') =>
        client`insert into developer_charge (principal_id, kind, amount_usd, status) values (${who.principalId}, 'manual', ${usd}, ${status})`;
      // Paying in the past means nothing until a balance pays for the app.
      await pay(40);
      expect(await now()).toMatchObject({ allowed: { answersAtOnce: 20 }, burst: { answersAtOnce: 20 }, grows: null });
      await client`insert into developer_account (principal_id, active) values (${who.principalId}, true)`;
      expect(await now()).toMatchObject({
        limits: { answersAtOnce: 60, requestsPerMinute: 2_400, userAnswersAtOnce: 4 },
        burst: { answersAtOnce: 120, requestsPerMinute: 4_800 },
        grows: { paidUsd: 40, next: { paidUsd: 100, answersAtOnce: 150, requestsPerMinute: 6_000 } },
      });
      await pay(60);
      await pay(5_000, 'failed');
      expect(await now()).toMatchObject({ limits: { answersAtOnce: 150 }, grows: { paidUsd: 100, next: { answersAtOnce: 500 } } });
      await pay(9_900);
      expect(await now()).toMatchObject({ limits: { answersAtOnce: 500 }, grows: { next: null } });
      process.env.APP_MOST_ANSWERS = '1000';
      expect(await now()).toMatchObject({ limits: { answersAtOnce: 1_000, requestsPerMinute: 40_000 }, grows: { next: null } });
      delete process.env.APP_MOST_ANSWERS;
      // What an owner chose holds, however much room there is.
      const chosen = await one.reports.control(who, { answersAtOnce: 5 });
      expect(chosen).toMatchObject({ limits: { answersAtOnce: 5 }, burst: { answersAtOnce: 5, requestsPerMinute: 40_000 } });
    });

    it('stretch while there is room and stop there when an instance is busy', async () => {
      const who = app();
      await allow(who, 3, 50);
      const { capacity } = instance();
      const start = () => Promise.allSettled(Array.from({ length: 6 }, () => capacity.place(who)));
      const count = (results: PromiseSettledResult<unknown>[]) =>
        results.filter((item) => item.status === 'fulfilled').length;
      const leave = (results: PromiseSettledResult<() => void>[]) => {
        for (const item of results) if (item.status === 'fulfilled') item.value();
      };
      process.env.APP_QUEUE_MS = '50';
      const plain = await start();
      expect(count(plain)).toBe(3);
      leave(plain);
      await client`insert into developer_account (principal_id, active) values (${who.principalId}, true)`;
      capacity.forget(who);
      const paying = await start();
      expect(count(paying)).toBe(6);
      leave(paying);
      (capacity as any).load = 0.9;
      const busy = await start();
      expect(count(busy)).toBe(3);
      expect((busy.find((item) => item.status === 'rejected') as any).reason.getResponse()).toMatchObject({ code: 'app_busy' });
      const admitted = await Promise.allSettled(Array.from({ length: 80 }, () => capacity.admit(who)));
      expect(count(admitted)).toBe(50);
      // Room again: the rest of the minute opens up to twice the limit.
      (capacity as any).load = 0.1;
      const more = await Promise.allSettled(Array.from({ length: 80 }, () => capacity.admit(who)));
      // A block that was turned away still counted, so it can be a few short.
      expect(count(more)).toBeGreaterThan(45);
      expect(count(more)).toBeLessThanOrEqual(50);
      leave(busy);
      delete process.env.APP_QUEUE_MS;
    });

    it('admits exactly the requests a minute allows across instances', async () => {
      const who = app();
      await allow(who, 10, 500);
      const results = await Promise.allSettled(
        Array.from({ length: 900 }, (_, i) =>
          (i % 2 ? one : two).capacity.admit(who),
        ),
      );
      const refused = results.filter((item) => item.status === 'rejected');
      expect(results.length - refused.length).toBe(500);
      expect((refused[0] as any).reason.getResponse()).toMatchObject({
        code: 'app_rate_limit',
        retryAfter: expect.any(Number),
      });
    });

    it('turns calls away early when an instance is full, and never counts someone who left', async () => {
      process.env.APP_MAX_OPEN_REQUESTS = '3';
      const { capacity } = instance();
      const who = app();
      const request = () => Object.assign(new EventEmitter(), { setHeader() {} }) as any;
      const gone = Object.assign(request(), { destroyed: true });
      for (let i = 0; i < 5; i += 1) await capacity.admit(who, gone);
      const open = [request(), request(), request()];
      for (const res of open) await capacity.admit(who, res);
      await expect(capacity.admit(who, request())).rejects.toMatchObject({ status: 503 });
      open[0].emit('close');
      await capacity.admit(who, request());
      delete process.env.APP_MAX_OPEN_REQUESTS;
    });

    it('stops one person without using up the app', async () => {
      const who = app();
      const loud = { ...who, endUser: 'loud' };
      const results = await Promise.allSettled(
        Array.from({ length: 400 }, () => one.capacity.admit(loud)),
      );
      expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(120);
      await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          two.capacity.admit({ ...who, endUser: 'child-' + i }),
        ),
      );
      const [row] = await client`select request_count from api_rate_limit_bucket where bucket_key = ${'app:' + who.projectId}`;
      expect(Number(row!.request_count)).toBeLessThan(250);
    });

    it('makes a short burst wait its turn and gives freed places back', async () => {
      const who = app();
      await allow(who, 3);
      let active = 0;
      let most = 0;
      const order: number[] = [];
      await Promise.all(
        Array.from({ length: 6 }, async (_, i) => {
          const leave = await one.capacity.place(who);
          order.push(i);
          most = Math.max(most, ++active);
          await new Promise((done) => setTimeout(done, 20));
          active -= 1;
          leave();
          leave();
        }),
      );
      expect(most).toBe(3);
      expect(order).toEqual([0, 1, 2, 3, 4, 5]);
      expect(one.capacity.now(who).answers).toBe(0);
    });

    it('lets others past someone who already has four answers coming', async () => {
      const who = app();
      const busy = { ...who, endUser: 'busy' };
      const leave = await Promise.all(
        Array.from({ length: 4 }, () => one.capacity.place(busy)),
      );
      let served = false;
      const fifth = one.capacity.place(busy).then((free) => {
        served = true;
        return free;
      });
      (await one.capacity.place({ ...who, endUser: 'calm' }))();
      expect(served).toBe(false);
      leave[0]!();
      (await fifth)();
      leave.slice(1).forEach((free) => free());
    });

    it('counts answers on other instances and forgets a crashed one', async () => {
      process.env.APP_QUEUE_MS = '60';
      const who = app();
      await allow(who, 2);
      const held = [await one.capacity.place(who), await one.capacity.place(who)];
      await one.capacity.tick();
      two.capacity['book'](who, (await two.capacity.capacity(who)).limits, 2);
      await two.capacity.tick();
      await expect(two.capacity.place(who)).rejects.toMatchObject({ status: 429 });
      // Instance one dies without giving its places back.
      await client`update app_instance_load set seen_at = now() - interval '1 minute' where project_id = ${who.projectId}`;
      await two.capacity.tick();
      (await two.capacity.place(who))();
      held.forEach((free) => free());
      delete process.env.APP_QUEUE_MS;
      const report = await one.reports.report(who, {});
      expect(report.refused).toEqual([{ reason: 'app_busy', calls: 1 }]);
    });
  });

  describe('charging', () => {
    it('charges every call once, with analytics that match the bill', async () => {
      const who = app();
      await allow(who, 200);
      await give(who.principalId, 100_000);
      await Promise.all(
        Array.from({ length: 300 }, (_, i) =>
          answer(i % 2 ? one : two, { ...who, endUser: 'child-' + (i % 25) }),
        ),
      );
      await Promise.all([one.meter.flush(true), two.meter.flush(true)]);
      const sum = await totals(who);
      const each = one.credits.creditsForUsd(0.004);
      expect(sum).toMatchObject({
        debited: 300 * each,
        credits: 300 * each,
        hourlyCalls: 300,
        calls: 300,
        balance: 100_000 - 300 * each,
        // Nothing stays locked up once the instances stop.
        reserved: 0,
      });
      const [events] = await client`select count(*)::int as n from usage_event`;
      expect(events!.n).toBeGreaterThanOrEqual(300);
      const report = await one.reports.report(who, {});
      expect(report.totals.calls).toBe(300);
      expect(report.people.daily).toEqual([expect.objectContaining({ people: 25 })]);
      expect(JSON.stringify(report)).not.toContain('costUsd');
      const statement = await one.reports.statement(
        who.principalId,
        new Date().toISOString().slice(0, 7),
      );
      expect(statement.credits).toBe(sum.debited);
      const { data } = await new StatementController(one.db).statement(
        { principal: { authMethod: 'gateway', scopes: ['billing:read'], ...who } } as any,
        { setHeader() {} } as any,
      );
      expect(data).toMatchObject({ debited: sum.debited, debitedUsd: 0 });
      expect(data.rows.reduce((n, row) => n + row.entries, 0)).toBe(300);
    });

    it('ties every charge to the request that made it', async () => {
      const who = app({ requestId: 'req-answer' });
      await give(who.principalId, 1_000_000);
      await answer(one, who);
      await one.meter.flush();
      const drawing = { ...who, requestId: 'req-image' };
      await asApp(drawing, async () => {
        const hold = await one.usage.authorizeCapability({
          principalId: who.principalId,
          capability: 'image_generation',
          estimatedCostUsd: 0.05,
          idempotencyKey: 'image',
          metadata: { model: 'm' },
        } as any);
        await one.usage.settleCapability({
          reservationId: hold!.reservationId,
          capability: 'image_generation',
          actualCostUsd: 0.02,
          idempotencyKey: 'image:capture',
          metadata: { model: 'seedream', units: 1 },
        } as any);
      });
      const calls = (await one.reports.calls(who, ['req-answer', 'req-image', 'req-none'])) as any[];
      expect(calls).toEqual([
        expect.objectContaining({ requestId: 'req-answer', service: 'answers', model: 'gpt-5.5', inputTokens: 900, outputTokens: 80 }),
        expect.objectContaining({ requestId: 'req-image', service: 'image_generation', model: 'seedream', units: 1 }),
      ]);
      const sum = await totals(who);
      expect(calls.reduce((n, call) => n + call.credits, 0)).toBe(sum.debited);
      expect(sum.hourlyCalls).toBe(2);
      // Somebody else who knows the ID sees nothing.
      expect(await one.reports.calls({ ...who, principalId: 'other' }, ['req-answer'])).toEqual([]);
      await expect(one.reports.calls(who, ["' or 1=1"])).rejects.toThrow('1 to 100');
    });

    it('touches the ledger a few times, not once per call', async () => {
      const who = app();
      await allow(who, 100);
      await give(who.principalId, 100_000);
      for (let round = 0; round < 3; round += 1) {
        await Promise.all(Array.from({ length: 100 }, () => answer(one, who)));
        await one.meter.flush();
      }
      const [row] = await client`select count(*)::int as n from credit_ledger_entry where principal_id = ${who.principalId} and direction = 'debit'`;
      expect(row!.n).toBe(3);
      await one.meter.flush(true);
    });

    it('changes nothing when a batch is sent twice', async () => {
      const who = app();
      await give(who.principalId, 1_000);
      const call = {
        id: randomUUID(),
        at: new Date().toISOString(),
        endUser: 'child',
        service: 'decisions',
        model: 'm',
        costUsd: 0.01,
        credits: 20,
        priceUsd: 0,
      };
      const batch = { app: who, account: who.principalId, calls: [call] };
      await Promise.all([one.credits.settleApp(batch), two.credits.settleApp(batch)]);
      expect(await totals(who)).toMatchObject({ debited: 20, credits: 20, calls: 1, hourlyCalls: 1, balance: 980 });
    });

    it('never starts work an account cannot pay for', async () => {
      const who = app();
      await allow(who, 200);
      await give(who.principalId, 100);
      const results = await Promise.allSettled(
        Array.from({ length: 80 }, (_, i) => answer(i % 2 ? one : two, who, 0.0045)),
      );
      await Promise.all([one.meter.flush(true), two.meter.flush(true)]);
      const refused = results.filter((item) => item.status === 'rejected');
      expect(refused.length).toBeGreaterThan(0);
      for (const item of refused)
        expect((item as any).reason.getResponse()).toMatchObject({ code: 'insufficient_credits' });
      const sum = await totals(who);
      expect(sum.balance).toBeGreaterThanOrEqual(0);
      expect(sum.debited).toBe(100 - sum.balance);
      expect(sum.reserved).toBe(0);
    });

    it('keeps usage through a database failure and charges it later', async () => {
      const who = app();
      await give(who.principalId, 10_000);
      await answer(one, who);
      const settle = jest
        .spyOn(one.credits, 'settleApp')
        .mockRejectedValueOnce(new Error('connection lost'));
      await one.meter.flush();
      expect((await totals(who)).calls).toBe(0);
      await answer(one, who);
      await one.meter.flush();
      await one.meter.flush(true);
      settle.mockRestore();
      const sum = await totals(who);
      expect(sum).toMatchObject({ calls: 2, debited: 2 * one.credits.creditsForUsd(0.004), reserved: 0 });
    });

    it('stops at the monthly budget its owner set', async () => {
      const who = app();
      await give(who.principalId, 10_000);
      await one.reports.control(who, { monthlyBudget: 20 });
      const results: string[] = [];
      for (let i = 0; i < 6; i += 1)
        results.push(
          await answer(one, who, 0.004).then(
            () => 'ok',
            (error) => error.getResponse().code,
          ),
        );
      expect(results).toEqual(['ok', 'ok', 'ok', 'app_budget_reached', 'app_budget_reached', 'app_budget_reached']);
      await one.meter.flush(true);
    });
  });

  describe('a developer balance', () => {
    const session = (principalId: string, chargeId: string, amount: number, extra = {}) =>
      ({
        id: 'cs_' + chargeId,
        currency: 'usd',
        amount_total: amount * 100,
        payment_status: 'paid',
        payment_intent: 'pi_' + chargeId,
        metadata: { kind: 'developer_topup', principalId, chargeId, amountUsd: String(amount), ...extra },
      }) as any;
    const fund = async (who: App, amount: number, extra = {}) => {
      await one.developer.checkout({ principalId: who.principalId }, { amountUsd: amount });
      const [charge] = await client`select id from developer_charge where principal_id = ${who.principalId} and kind = 'manual' order by created_at desc limit 1`;
      const paid = session(who.principalId, charge!.id, amount, extra);
      stripe.stripe.paymentIntents.retrieve.mockResolvedValue({ payment_method: 'pm_1' });
      // The webhook can arrive twice, on two instances.
      await Promise.all([one.developer.onCheckout(paid), two.developer.onCheckout(paid)]);
      two.developer['accounts'].clear();
      return paid;
    };
    const auto = { autoBelowUsd: '10', autoAmountUsd: '40', autoMonthlyUsd: '100' };

    it('is credited once, for what was really paid', async () => {
      const who = app();
      for (const amountUsd of [9, 5_001, 20.5, NaN, '50' as any])
        await expect(
          one.developer.checkout({ principalId: who.principalId }, { amountUsd }),
        ).rejects.toThrow('whole amount');
      const paid = await fund(who, 25);
      const [sent] = stripe.stripe.checkout.sessions.create.mock.calls.at(-1) as any;
      expect(sent.line_items[0].price_data.unit_amount).toBe(2_500);
      // A card is kept only when automatic top-up was chosen.
      expect(sent.payment_intent_data).toBeUndefined();
      expect(await one.credits.developerBalance(who.principalId)).toMatchObject({ balanceUsd: 25 });
      await expect(
        one.developer.onCheckout({ ...paid, id: 'cs_other', amount_total: 100 }),
      ).rejects.toThrow('does not match');
      await one.developer.onCheckout({ ...paid, id: 'cs_unpaid', payment_status: 'unpaid' });
      expect(await one.credits.developerBalance(who.principalId)).toMatchObject({ balanceUsd: 25 });
    });

    it('pays the listed price for app calls, to the fraction of a cent', async () => {
      const who = app();
      await give(who.principalId, 5_000);
      await fund(who, 25);
      await allow(who, 100);
      await Promise.all(
        Array.from({ length: 200 }, (_, i) => answer(i % 2 ? one : two, who, 0.000_123)),
      );
      await Promise.all([one.meter.flush(true), two.meter.flush(true)]);
      const sum = await totals(who, balanceOf(who.principalId));
      expect(sum.usd).toBeCloseTo(200 * 0.000_123 * (1 + marginFor(0)), 9);
      // Fractions carry over between batches. At most one unit per instance is left.
      expect(Math.abs(sum.debited - sum.usd * UNITS_PER_USD)).toBeLessThan(2);
      expect(sum.reserved).toBe(0);
      expect(sum.balance).toBe(25 * UNITS_PER_USD - sum.debited);
      // Plan credits are left alone.
      expect((await totals(who)).balance).toBe(5_000);
      const overview = await one.developer.overview(who.principalId);
      // What we add to a provider's price is ours to know.
      expect(JSON.stringify(overview)).not.toMatch(/margin|cost/i);
      expect(overview).toMatchObject({
        active: true,
        charges: [expect.objectContaining({ amountUsd: 25, status: 'paid' })],
      });
    });

    /** One model call of a whole agent run, as AgentService makes it. */
    const run = async (on: typeof one, owner: string, costUsd: number) => {
      const hold = await on.meter.authorizeRun({
        ...model, principalId: owner, traceId: randomUUID(),
        expectedCall: { promptCharacters: 4_000, maxOutputTokens: 100 },
      });
      const { reservationId } = hold!;
      await on.usage.authorizeModelCall({ ...model, reservationId, prompts: ['x'.repeat(8_000)], maxOutputTokens: 200 });
      jest.spyOn(on.db.query.agent, 'findFirst').mockResolvedValue({ ownerUserId: owner, workspaceId: 'w' });
      await (on.usage as any).debitCreditsForUsage(
        { ...model, eventId: randomUUID(), agentId: randomUUID(), costUsd: String(costUsd), inputTokens: 10, outputTokens: 5 },
        reservationId,
      );
      await on.usage.finalizeAgentRun(reservationId);
      return reservationId;
    };
    const priceOf = async (owner: string, costUsd: number) =>
      one.developer.units(costUsd, (await one.developer.payer(owner))!.margin);
    const spentOf = async (account: string) =>
      Number((await client`select coalesce(sum(-amount), 0) as spent from credit_ledger_entry where principal_id = ${account} and amount < 0`)[0].spent);

    it('pays for whole agent runs too, and never for the owner\'s own', async () => {
      const who = app();
      await client`insert into developer_account (principal_id, active) values (${who.principalId}, true)`;
      await client`insert into credit_account (principal_id, balance) values (${balanceOf(who.principalId)}, ${UNITS_PER_USD}), (${who.principalId}, 1000)`;
      const price = await priceOf(who.principalId, 0.01);
      await asApp(who, () => run(one, who.principalId, 0.01));
      expect(await spentOf(balanceOf(who.principalId))).toBe(price);
      expect(await spentOf(who.principalId)).toBe(0);
      const [row] = await client`select price_usd, credits from app_usage_hourly where project_id = ${who.projectId}`;
      expect(Number(row.price_usd)).toBeCloseTo(price / UNITS_PER_USD, 9);
      expect(Number(row.credits)).toBe(0);
      // Chatting with the same agent on the website still uses the plan.
      await run(one, who.principalId, 0.01);
      expect(await spentOf(balanceOf(who.principalId))).toBe(price);
      expect(await spentOf(who.principalId)).toBeGreaterThan(0);
    });

    it('pays for what a team\'s agents do by themselves, and says so when it is empty', async () => {
      const team = 'wsp_' + randomUUID();
      await client`insert into developer_account (principal_id, active) values (${team}, true)`;
      await client`insert into credit_account (principal_id, balance) values (${balanceOf(team)}, 200)`;
      await run(two, team, 0.01);
      expect(await spentOf(balanceOf(team))).toBe(await priceOf(team, 0.01));
      await expect(run(two, team, 0.01)).rejects.toMatchObject({ status: 402, response: { code: 'insufficient_balance' } });
    });

    it('holds whole runs to the monthly budget', async () => {
      const who = app();
      await client`insert into developer_account (principal_id, active) values (${who.principalId}, true)`;
      await client`insert into credit_account (principal_id, balance) values (${balanceOf(who.principalId)}, ${UNITS_PER_USD})`;
      await client`insert into app_control (project_id, principal_id, monthly_budget) values (${who.projectId}, ${who.principalId}, 0.01)`;
      await asApp(who, () => run(one, who.principalId, 0.01));
      await expect(asApp(who, () => run(two, who.principalId, 0.01))).rejects.toMatchObject({ response: { code: 'app_budget_reached' } });
    });

    it('is topped up once when two instances run low together, up to the monthly limit', async () => {
      const who = app();
      await fund(who, 10, auto);
      stripe.stripe.paymentIntents.create.mockImplementation(async (_: any, { idempotencyKey }: any) => ({
        id: 'pi_' + idempotencyKey,
        status: 'succeeded',
      }));
      const low = () =>
        Promise.all(
          [one, two, one, two].map((on) => {
            on.developer['accounts'].clear();
            return on.developer.spent(who.principalId, 0);
          }),
        );
      const drain = async () => {
        const { balanceUsd } = await one.credits.developerBalance(who.principalId);
        if (balanceUsd > 1)
          await one.credits.record({
          principalId: balanceOf(who.principalId),
          principalType: 'user',
          amount: Math.round((balanceUsd - 1) * UNITS_PER_USD),
          direction: 'debit',
          eventType: 'test',
          sourcePlatform: 'agent_commons',
          idempotencyKey: randomUUID(),
        } as any);
      };
      await drain();
      await low();
      expect(stripe.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
      expect(stripe.stripe.paymentIntents.create.mock.calls[0]![0]).toMatchObject({
        amount: 4_000,
        payment_method: 'pm_1',
        off_session: true,
      });
      expect(await one.credits.developerBalance(who.principalId)).toMatchObject({ balanceUsd: 41 });
      await low();
      expect(stripe.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 4; i += 1) {
        await drain();
        await low();
      }
      // 40 + 40 + 20 reaches the limit of 100.
      expect(
        stripe.stripe.paymentIntents.create.mock.calls.map(([item]: any) => item.amount),
      ).toEqual([4_000, 4_000, 2_000]);
    });

    it('stops charging a declined card and repeats an unanswered charge safely', async () => {
      const who = app();
      await fund(who, 10, auto);
      const spend = async () => {
        await client`update credit_account set balance = 0 where principal_id = ${balanceOf(who.principalId)}`;
        one.developer['accounts'].clear();
        await one.developer.spent(who.principalId, 0);
      };
      stripe.stripe.paymentIntents.create.mockRejectedValueOnce(
        Object.assign(new Error('socket hang up'), { type: 'StripeConnectionError' }),
      );
      await spend();
      await spend();
      expect(stripe.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
      await client`update developer_charge set created_at = now() - interval '5 minutes' where status = 'pending'`;
      stripe.stripe.paymentIntents.create.mockResolvedValueOnce({ id: 'pi_again', status: 'succeeded' });
      await one.developer.reconcile();
      const keys = stripe.stripe.paymentIntents.create.mock.calls.map(([, options]: any) => options.idempotencyKey);
      expect(keys[1]).toBe(keys[0]);
      expect(await one.credits.developerBalance(who.principalId)).toMatchObject({ balanceUsd: 40 });

      stripe.stripe.paymentIntents.create.mockRejectedValueOnce(
        Object.assign(new Error('declined'), { type: 'StripeCardError' }),
      );
      await spend();
      await spend();
      expect(stripe.stripe.paymentIntents.create).toHaveBeenCalledTimes(3);
      expect((await one.developer.overview(who.principalId)).autoTopup).toMatchObject({
        enabled: true,
        stopped: 'Your card was declined',
      });
      const again = await one.developer.setAuto(
        { principalId: who.principalId },
        { enabled: true, belowUsd: 5, amountUsd: 20, monthlyUsd: 60 },
      );
      expect(again.autoTopup).toMatchObject({ stopped: null, belowUsd: 5 });
    });

    it('cannot turn on automatic top-ups without a saved card', async () => {
      const who = app();
      await fund(who, 10);
      await expect(
        one.developer.setAuto(
          { principalId: who.principalId },
          { enabled: true, belowUsd: 5, amountUsd: 20, monthlyUsd: 60 },
        ),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('pays for storage once a day, above the free gigabyte', async () => {
      const who = app();
      await fund(who, 10);
      await client`insert into app_storage (project_id, principal_id, workspace_id, bytes, objects)
        values (${who.projectId}, ${who.principalId}, 'w', ${101e9}, 9000)`;
      const day = new Date('2026-12-26T09:00:00Z');
      await Promise.all([one.storage.charge(day), two.storage.charge(day)]);
      await one.storage.charge(new Date('2026-12-26T21:00:00Z'));
      const sum = await totals(who, balanceOf(who.principalId));
      // 100 GB for one day of 31.
      expect(sum.debited).toBe(Math.ceil((100 * storagePerGbMonth * UNITS_PER_USD) / 31));
      expect(sum).toMatchObject({ hourlyCalls: 1, usd: sum.debited / UNITS_PER_USD });
      await one.storage.charge(new Date('2026-12-27T00:10:00Z'));
      expect((await totals(who, balanceOf(who.principalId))).debited).toBe(2 * sum.debited);
      // An empty balance is not a reason to touch anyone's files.
      await client`update credit_account set balance = 0 where principal_id = ${balanceOf(who.principalId)}`;
      await one.storage.charge(new Date('2026-12-28T00:10:00Z'));
      expect((await totals(who, balanceOf(who.principalId))).balance).toBe(0);
    });
  });

  it('never gives out more storage than allowed to uploads side by side', async () => {
    const who = { ...app(), workspaceId: 'w' };
    const totals = [new StorageTotals(one.db), new StorageTotals(two.db)];
    await Promise.all(totals.map((item) => item.set(who, 0, 0, true)));
    const claims = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        totals[i % 2]!.claim(who, 10, { bytes: 250, objects: 1_000 }),
      ),
    );
    expect(claims.filter(Boolean)).toHaveLength(25);
    await totals[0]!.release(who, 10);
    expect(await totals[1]!.read(who)).toEqual({ bytes: 240, objects: 24 });
    expect(await totals[1]!.claim(who, 1, { bytes: 250, objects: 24 })).toBe(false);
  });

  describe('an app that moves to another workspace', () => {
    const fund = async (principalId: string, usd: number) => {
      await give(balanceOf(principalId), usd * UNITS_PER_USD);
      await client`insert into developer_account (principal_id, active) values (${principalId}, true)`;
    };
    const month = () => new Date().toISOString().slice(0, 7);

    it('keeps its history, limits, files and agents, and leaves past bills alone', async () => {
      const old = app({ workspaceId: 'home' });
      const team = 'team-' + randomUUID();
      const next = { ...old, principalId: team, workspaceId: team };
      const other = app({ principalId: old.principalId });
      const [mine, shared, bystander] = ['a-' + randomUUID(), 'b-' + randomUUID(), 'c-' + randomUUID()];
      for (const id of [mine, shared, bystander])
        await client`insert into agent (agent_id, name, owner, owner_user_id, workspace_id)
          values (${id}, ${id}, ${old.principalId}, ${old.principalId}, 'home')`;
      await client`insert into agent (agent_id, name, owner_user_id, is_default) values (${'d-' + mine}, 'Copilot', ${old.principalId}, true)`;
      const used = (projectId: string, agentId: string, calls: number) => client`
        insert into app_usage_hourly (project_id, principal_id, hour, service, model, agent_id, calls, credits)
        values (${projectId}, ${old.principalId}, date_trunc('hour', now()), 'chat', 'm', ${agentId}, ${calls}, ${calls})`;
      await used(old.projectId, mine, 9);
      await used(old.projectId, shared, 3);
      await used(old.projectId, 'd-' + mine, 1);
      await used(other.projectId, shared, 5);
      await used(other.projectId, bystander, 5);
      await client`insert into session values (${mine}, ${old.principalId}), (${mine}, 'someone')`;
      await client`insert into library_item values (${mine}, ${old.principalId}, 'home')`;
      await client`insert into agent_wallet values (${mine})`;
      await client`insert into subscription (principal_id, stripe_customer_id, stripe_subscription_id, plan_key, status)
        values (${old.principalId}, 'cus', ${randomUUID()}, 'pro', 'active')`;
      await one.reports.control(old, { answersAtOnce: 7, monthlyBudget: 40 });
      await new StorageTotals(one.db).set({ projectId: old.projectId, principalId: old.principalId, workspaceId: 'home' }, 5e9, 12);

      const move = {
        projectId: old.projectId,
        from: { principalId: old.principalId, workspaceId: 'home' },
        to: { principalId: team, workspaceId: team },
      };
      const before = await one.owners.preview(move);
      expect(before.agents.map((item) => [item.agentId, item.calls, item.others, item.wallet])).toEqual([
        [mine, 9, 0, true],
        [shared, 3, 1, false],
      ]);
      expect(before.files).toEqual({ bytes: 5e9, count: 12 });
      expect(before.pays).toMatchObject({ active: false, balanceUsd: 0 });
      expect(before.limits.now.answersAtOnce).toBe(150);
      expect(before.limits.after.answersAtOnce).toBe(20);

      await fund(team, 50);
      const paid = await two.owners.preview(move);
      expect(paid.pays).toMatchObject({ active: true, balanceUsd: 50 });
      expect(paid.limits.after.answersAtOnce).toBe(150);

      const agentIds = [mine, 'd-' + mine, 'agent-1'];
      // Two people press the button at once, and one of them presses twice.
      await Promise.all([one, two, one].map((on) => on.owners.move({ ...move, agentIds })));

      const owners = await client`select agent_id, owner_user_id, owner, workspace_id from agent where owner_user_id = ${team}`;
      expect(Array.from(owners)).toEqual([{ agent_id: mine, owner_user_id: team, owner: team, workspace_id: team }]);
      expect((await client`select initiator from session where agent_id = ${mine} order by initiator = 'someone'`).map((row) => row.initiator)).toEqual([team, 'someone']);
      expect(Array.from(await client`select owner_user_id, workspace_id from library_item where source_agent_id = ${mine}`)).toEqual([{ owner_user_id: team, workspace_id: team }]);

      // Its new owner sees everything it ever did, with the limits it had.
      const report = await one.reports.report(next, {});
      expect(report.totals.calls).toBe(13);
      const limits = await two.reports.limits(next);
      expect(limits.allowed.answersAtOnce).toBe(150);
      expect(limits.limits.answersAtOnce).toBe(7);
      expect(limits.monthlyBudget).toBe(40);
      // Files are still counted where they are, and now charged to the team.
      expect(await new StorageTotals(one.db).read({ projectId: old.projectId, principalId: team, workspaceId: 'home' })).toEqual({ bytes: 5e9, objects: 12 });
      await one.storage.charge();
      expect((await totals(old, balanceOf(team))).debited).toBeGreaterThan(0);

      // New work is paid by the new owner. The old one's bill does not change.
      await answer(two, next);
      expect((await totals(old, balanceOf(old.principalId))).debited).toBe(0);
      expect((await one.reports.statement(old.principalId, month(), old.projectId)).calls).toBe(13);
      expect((await one.reports.statement(team, month(), old.projectId)).calls).toBeGreaterThan(0);
      const signed = { principal: { authMethod: 'gateway', scopes: ['billing:read'], ...next } } as any;
      const statement = await new StatementController(one.db).statement(signed, { setHeader() {} } as any);
      expect(statement.data.debitedUsd).toBeGreaterThan(0);
      expect(statement.data.rows.map((row: any) => row.service)).toContain('storage');

      // Someone who only knows the project's ID sees nothing.
      expect((await one.reports.report({ ...old, principalId: 'stranger' }, {})).totals.calls).toBe(0);
      expect((await one.reports.limits({ ...old, principalId: 'stranger' })).allowed.answersAtOnce).toBe(20);
      // The old owner keeps their own past, not what happens next.
      expect((await one.reports.report(old, {})).totals.calls).toBe(13);
      await expect(one.owners.move({ ...move, to: { principalId: 'thief', workspaceId: 'thief' }, agentIds: [] })).rejects.toMatchObject({ status: 409 });
    });

    it('can move on, and come back, without losing its past or its files', async () => {
      const first = app({ workspaceId: 'home' });
      const [a, b] = ['x-' + randomUUID(), 'y-' + randomUUID()];
      const holder = (id: string, workspaceId = id) => ({ principalId: id, workspaceId });
      const go = (from: any, to: any) => one.owners.move({ projectId: first.projectId, from, to, agentIds: [] });
      const spend = (principalId: string) => client`
        insert into app_usage_hourly (project_id, principal_id, hour, service, model, calls)
        values (${first.projectId}, ${principalId}, date_trunc('hour', now()), 'chat', 'm', 1)`;
      await spend(first.principalId);
      await go(holder(first.principalId, 'home'), holder(a));
      await spend(a);
      await go(holder(a), holder(b));
      await spend(b);
      const seen = async (principalId: string) =>
        (await one.reports.report({ ...first, principalId }, {})).totals.calls;
      expect([await seen(b), await seen(a), await seen(first.principalId)]).toEqual([3, 1, 1]);
      await go(holder(b), holder(a));
      expect([await seen(a), await seen(b)]).toEqual([3, 1]);
      const [row] = await client`select files_workspace_id, earlier from app_owner where project_id = ${first.projectId}`;
      expect(row!.files_workspace_id).toBe('home');
      expect([...row!.earlier].sort()).toEqual([first.principalId, b].sort());
    });
  });

  describe('credits an app gives its own people', () => {
    const zoe = 'zoe_1';
    const paying = async (plan: object, extra: Partial<App> = {}) => {
      const who = app({ endUser: zoe, ...extra });
      await give(who.principalId, 100_000);
      await one.people.setPlan(who, plan);
      return who;
    };
    const code = (work: Promise<unknown>) =>
      work.then(() => 'ok', (error) => error.getResponse?.().code ?? error.message);
    const settled = () => Promise.all([one.meter.flush(true), two.meter.flush(true)]);

    it('changes nothing until they are set up, or for calls that name nobody', async () => {
      const who = app({ endUser: zoe });
      await give(who.principalId, 1_000);
      await answer(one, who);
      await expect(one.people.person(who, zoe)).rejects.toMatchObject({ status: 409 });
      await one.people.setPlan(who, { start: 0, prices: { answer: 1 } });
      await answer(two, { ...who, endUser: undefined });
      await settled();
      expect((await one.people.list(who)).people).toEqual([]);
      expect((await totals(who)).hourlyCalls).toBe(2);
    });

    it('starts everyone once and stops at the last credit, on every instance', async () => {
      const who = await paying({ name: 'stars', start: 5, prices: { answer: 1 } });
      const first = await Promise.all(Array.from({ length: 4 }, (_, i) => code(answer(i % 2 ? one : two, who))));
      expect(first).toEqual(['ok', 'ok', 'ok', 'ok']);
      await settled();
      expect(await two.people.person(who, zoe)).toMatchObject({ balance: 1, used: 4, unit: 'stars' });
      expect(await code(answer(one, who))).toBe('ok');
      // Known on this instance before it is written down.
      expect(await code(answer(one, who))).toBe('person_out_of_credits');
      await settled();
      expect(await code(answer(two, who))).toBe('person_out_of_credits');
      const after = await one.people.person(who, zoe);
      expect(after).toMatchObject({ balance: 0, used: 5 });
      expect(after.history).toMatchObject([{ kind: 'start', amount: 5, balance: 5 }]);
      expect(after.days).toMatchObject([{ calls: 5, used: 5 }]);
      // The app is still charged for what was really used, and nothing else.
      const bill = await totals(who);
      expect(bill.calls).toBe(5);
      expect(bill.debited).toBe(bill.credits);
      expect(bill.reserved).toBe(0);
      // Somebody else in the same app is not affected.
      expect(await code(answer(one, { ...who, endUser: 'max_2' }))).toBe('ok');
      await one.capacity.tick();
      expect((await one.reports.report(who, {})).refused.map((row) => row.reason)).toContain('person_out_of_credits');
    });

    it('holds credits for answers on their way, so one credit buys one answer', async () => {
      const who = await paying({ start: 1, prices: { answer: 1 } });
      const tries = await Promise.all(Array.from({ length: 4 }, () => code(answer(one, who, 0.004, 40))));
      expect(tries.sort()).toEqual(['ok', 'person_out_of_credits', 'person_out_of_credits', 'person_out_of_credits']);
      await settled();
      expect(await one.people.person(who, zoe)).toMatchObject({ balance: 0, used: 1 });
    });

    it('counts an answer once, however many model calls it takes', async () => {
      const who = await paying({ start: 10, prices: { answer: 2 } });
      await asApp(who, async () => {
        const run = await one.meter.authorizeAgentRun({ principalId: who.principalId, agentId: 'agent-1', traceId: randomUUID(), ...model } as any);
        for (let i = 0; i < 3; i += 1)
          await one.meter.record({ agentId: 'agent-1', ...model, inputTokens: 10, outputTokens: 5, costUsd: 0.003, creditReservationId: run!.reservationId } as any);
        await one.meter.finalizeAgentRun(run!.reservationId);
      });
      await settled();
      expect(await one.people.person(who, zoe)).toMatchObject({ balance: 8, used: 2 });

      // A whole agent run is charged as it goes, by another path.
      await asApp(who, async () => {
        const run = await one.meter.authorizeRun({ principalId: who.principalId, traceId: randomUUID(), ...model } as any);
        jest.spyOn(one.db.query.agent, 'findFirst').mockResolvedValue({ ownerUserId: who.principalId, workspaceId: 'w' });
        for (let i = 0; i < 3; i += 1)
          await (one.usage as any).debitCreditsForUsage(
            { ...model, eventId: randomUUID(), agentId: randomUUID(), costUsd: '0.003', inputTokens: 10, outputTokens: 5 },
            run!.reservationId,
          );
        await one.usage.finalizeAgentRun(run!.reservationId);
      });
      expect(await one.people.person(who, zoe)).toMatchObject({ balance: 6, used: 4 });
    });

    it('prices pictures by the picture, calls by the minute and the rest by use', async () => {
      const who = await paying({ start: 100, perDollar: 1_000, prices: { image: 5, live: 2 } });
      const use = (capability: string, costUsd: number, metadata: object = {}) =>
        asApp(who, async () => {
          const id = randomUUID();
          const hold = await one.usage.authorizeCapability({ principalId: who.principalId, capability, estimatedCostUsd: costUsd, idempotencyKey: id });
          await one.usage.settleCapability({ reservationId: (hold as any).reservationId, capability, actualCostUsd: costUsd, idempotencyKey: id + ':c', metadata: metadata as any });
        });
      const left = async () => (await one.people.person(who, zoe)).balance;
      await use('image_generation', 0.04);
      expect(await left()).toBe(95);
      await use('realtime', 0.2, { units: 90, durationMs: 90_000 });
      expect(await left()).toBe(92);
      await use('web_search', 0.01);
      const spent = 92 - (await left());
      // By use: what the app pays, times the owner's own rate.
      const [row] = await client`select credits from app_usage_hourly where project_id = ${who.projectId} and service = 'web_search'`;
      expect(spent).toBeCloseTo(Number(row!.credits), 3);
      // A video nobody can afford never starts.
      await one.people.setPlan(who, { start: 100, prices: { video: 500 } });
      expect(await code(use('video_generation', 1))).toBe('person_out_of_credits');
      expect((await totals(who)).reserved).toBe(0);
    });

    it('refills on time, keeps what was bought and carries over only what it may', async () => {
      const who = await paying({ start: 3, refill: { amount: 10, every: 'day', carry: 4 }, prices: { answer: 1 }, timezone: 'Africa/Nairobi' });
      expect(await one.people.person(who, zoe)).toMatchObject({ balance: 13, refill: 10, kept: 3 });
      const nairobi = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      const { refillAt } = await one.people.person(who, zoe);
      expect(nairobi.format(new Date(refillAt!))).toBe('00:00');
      expect(Date.parse(refillAt!)).toBeGreaterThan(Date.now());
      await answer(one, who);
      await settled();
      // The refill goes first. What was given stays.
      expect(await one.people.person(who, zoe)).toMatchObject({ refill: 9, kept: 3 });
      const daysPass = (days: number) => client`update app_person set refill_at = refill_at - make_interval(days => ${days}) where project_id = ${who.projectId}`;
      await daysPass(1);
      const next = await Promise.all([one, two, one, two].map((on) => on.people.person(who, zoe)));
      expect(next.every((row) => row.refill === 14 && row.kept === 3)).toBe(true);
      const { history } = await one.people.person(who, zoe);
      expect(history.map((row: any) => [row.kind, row.amount]).reverse()).toEqual([['start', 3], ['refill', 10], ['expired', -5], ['refill', 10]]);
      // Away for a week with nothing left: today's refill and one carried over.
      await client`update app_person set refill = 0 where project_id = ${who.projectId}`;
      await daysPass(7);
      expect(await two.people.person(who, zoe)).toMatchObject({ refill: 14, kept: 3 });
    });

    it('gives once for each payment, and never takes more than there is', async () => {
      const who = await paying({ start: 0 });
      const given = await Promise.all(Array.from({ length: 6 }, (_, i) =>
        (i % 2 ? one : two).people.give(who, zoe, { amount: 50, note: 'Holiday pack', key: 'pay_1' })));
      expect(given.filter((row) => !row.repeated)).toHaveLength(1);
      expect(given.every((row) => row.balance === 50)).toBe(true);
      await expect(one.people.give(who, 'max_2', { amount: 50, key: 'pay_1' })).rejects.toMatchObject({ status: 409 });
      expect(await one.people.give(who, zoe, { amount: -20 })).toMatchObject({ balance: 30, changed: -20 });
      expect(await one.people.give(who, zoe, { amount: -100 })).toMatchObject({ balance: 0, changed: -30 });
      for (const amount of [0, 0.001, Number.NaN, 2e9, '5'])
        await expect(one.people.give(who, zoe, { amount })).rejects.toMatchObject({ status: 400 });
      const list = await one.people.list(who, { search: 'zo' });
      expect(list.people.map((row) => row.id)).toEqual([zoe]);
      expect((await one.people.list(who, { search: "zo' or 1=1" })).people).toEqual([]);
      await one.people.forget(who, zoe);
      await expect(one.people.forget(who, zoe)).rejects.toMatchObject({ status: 404 });
    });

    it('lists everyone a page at a time', async () => {
      const who = await paying({ start: 1 });
      await client`insert into app_person (project_id, principal_id, end_user)
        select ${who.projectId}, ${who.principalId}, 'p' || n from generate_series(1, 120) n`;
      const seen: string[] = [];
      let after: string | undefined;
      do {
        const page = await one.people.list(who, { after });
        seen.push(...page.people.map((row) => row.id));
        after = page.next ?? undefined;
      } while (after);
      expect(new Set(seen).size).toBe(120);
      expect(seen).toHaveLength(120);
    });

    it('checks the plan, belongs to one owner and moves with the app', async () => {
      const who = await paying({ start: 7, name: 'coins' });
      for (const plan of [{ start: -1 }, { prices: { teleport: 1 } }, { timezone: 'Mars/Base' }, { refill: { amount: 0, every: 'day' } }, { refill: { amount: 1, every: 'hour' } }, { name: '' }])
        await expect(one.people.setPlan(who, plan)).rejects.toMatchObject({ status: 400 });
      await one.people.person(who, zoe);
      // Knowing a project's ID gives nobody else a way in.
      const thief = { ...who, principalId: 'thief' };
      expect((await one.people.list(thief)).people).toEqual([]);
      await one.people.setPlan(thief, { start: 1_000 });
      expect(await one.people.person(who, zoe)).toMatchObject({ balance: 7 });
      const team = 'team-' + randomUUID();
      await one.owners.move({ projectId: who.projectId, from: { principalId: who.principalId, workspaceId: 'w' }, to: { principalId: team, workspaceId: team }, agentIds: [] });
      expect(await two.people.person({ projectId: who.projectId, principalId: team }, zoe)).toMatchObject({ balance: 7, unit: 'coins' });
      expect(await one.people.plan(who)).toBeNull();
    });
  });

  it('writes a statement a spreadsheet can open safely', () => {
    const csv = toCsv([{ day: '2026-12-01', projectId: '=HYPERLINK("x")', model: 'a,b', calls: 2, priceUsd: 0.5 }]);
    expect(csv.split('\n')[1]).toBe(`2026-12-01,"'=HYPERLINK(""x"")",,"a,b",,2,,,,,,0.5`);
  });
});
