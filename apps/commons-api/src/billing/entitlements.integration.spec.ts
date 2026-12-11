import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import * as schema from '#/models/schema';
import { CreditService } from '~/credit/credit.service';
import { EntitlementsService } from './entitlements.service';
import { PLANS } from './plan-catalog';

jest.setTimeout(60_000);
const url = process.env.REFERRAL_TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  'account entitlements against PostgreSQL',
  () => {
    const namespace = `run_limit_test_${randomUUID().replace(/-/g, '')}`;
    let client: ReturnType<typeof postgres>;
    let credits: CreditService;
    let entitlements: EntitlementsService;

    beforeAll(async () => {
      client = postgres(url!, {
        max: 16,
        connection: { search_path: namespace },
        onnotice: () => {},
        ssl:
          process.env.REFERRAL_TEST_SSL === 'require'
            ? { rejectUnauthorized: false }
            : false,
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
      const db = drizzle(client, { schema }) as any;
      credits = new CreditService(db);
      entitlements = new EntitlementsService(db);
    });

    afterAll(async () => {
      if (client) {
        await client.unsafe(`drop schema ${namespace} cascade`);
        await client.end();
      }
    });

    it('admits exactly 50 concurrent reservations, rejects the 51st, and reuses a freed place', async () => {
      await client`insert into agent_run_limit_override (principal_id,max_concurrent_runs,reason)
      values ('usr_camp',50,'Camp owner approved 50 concurrent runs')`;
      const limit = (await entitlements.getEntitlements('usr_camp'))
        .maxConcurrentRuns;
      expect(limit).toBe(50);
      const start = (id: string) =>
        credits.reserve({
          principalId: 'usr_camp',
          amount: 1,
          purpose: 'agent_run',
          idempotencyKey: id,
          maxActive: limit,
        });
      const results = await Promise.allSettled(
        Array.from({ length: 51 }, (_, i) => start(`camp-run-${i}`)),
      );
      const accepted = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(accepted).toHaveLength(50);
      expect(rejected).toHaveLength(1);
      expect(
        (rejected[0] as PromiseRejectedResult).reason.getResponse(),
      ).toMatchObject({
        code: 'concurrency_limit',
        limit: 50,
      });
      await credits.finalizeReservation(
        (accepted[0] as PromiseFulfilledResult<any>).value.reservationId,
      );
      await expect(start('camp-replacement')).resolves.toHaveProperty(
        'status',
        'active',
      );
      expect(
        (await entitlements.getEntitlements('usr_other')).maxConcurrentRuns,
      ).toBe(2);
    });

    it('rejects invalid exceptions at the database boundary', async () => {
      await expect(client`insert into agent_run_limit_override (principal_id,max_concurrent_runs,reason)
      values ('usr_invalid',0,'Invalid zero limit')`).rejects.toMatchObject({
        code: '23514',
      });
    });

    it('grants entry-level computer access to one account independently of its run limit and plan', async () => {
      const principalId = 'usr_with_computer';
      await client`insert into agent_run_limit_override (principal_id, max_concurrent_runs, reason)
        values (${principalId}, 6, 'Approved run allowance')`;
      await client`insert into agent_computer_access_grant (principal_id, reason)
        values (${principalId}, 'Approved computer access')`;

      expect(await entitlements.getPlan(principalId)).toEqual({
        ...PLANS.free,
        entitlements: {
          ...PLANS.free.entitlements,
          computerUse: true,
          allowedProfiles: ['starter', 'standard'],
          maxComputerAgents: 1,
          maxConcurrentComputers: 1,
          maxConcurrentRuns: 6,
        },
      });
      expect(await entitlements.getPlan('usr_without_computer')).toEqual(
        PLANS.free,
      );

      await client`delete from agent_computer_access_grant where principal_id = ${principalId}`;
      entitlements.invalidate(principalId);
      expect(await entitlements.getEntitlements(principalId)).toEqual({
        ...PLANS.free.entitlements,
        maxConcurrentRuns: 6,
      });
    });
  },
);
