import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { randomUUID } from 'node:crypto';
import * as schema from '#/models/schema';
import { CreditService } from './credit.service';

jest.setTimeout(60_000);
const url = process.env.REFERRAL_TEST_DATABASE_URL;
(url ? describe : describe.skip)('credit holds against PostgreSQL', () => {
  const namespace = `credit_hold_test_${randomUUID().replace(/-/g, '')}`;
  let client: ReturnType<typeof postgres>;
  let credits: CreditService;
  beforeAll(async () => {
    client = postgres(url!, { max: 4, connection: { search_path: namespace }, onnotice: () => {}, ssl: process.env.REFERRAL_TEST_SSL === 'require' ? { rejectUnauthorized: false } : false });
    await client.unsafe(`create schema ${namespace}`);
    await client.unsafe(`
      create table credit_account (principal_id text primary key, balance integer not null default 0,
        reserved integer not null default 0, lifetime_granted bigint not null default 0,
        lifetime_spent bigint not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
        check (reserved >= 0 and reserved <= balance));
      create table credit_reservation (reservation_id uuid primary key default gen_random_uuid(),
        principal_id text not null, amount integer not null, captured_amount integer not null default 0,
        status text not null default 'active', purpose text not null, idempotency_key text not null unique,
        agent_id text, session_id uuid, metadata jsonb default '{}', expires_at timestamptz not null,
        created_at timestamptz default now(), updated_at timestamptz default now());
    `);
    credits = new CreditService(drizzle(client, { schema }) as any);
  });
  afterAll(async () => {
    if (client) { await client.unsafe(`drop schema ${namespace} cascade`); await client.end(); }
  });
  const account = async (balance: number) => {
    const principalId = `person_${randomUUID()}`;
    await client`insert into credit_account (principal_id, balance) values (${principalId}, ${balance})`;
    return principalId;
  };
  const hold = (principalId: string, preferredAmount?: number, amount = 1) =>
    credits.reserve({ principalId, amount, preferredAmount, purpose: 'agent_run', idempotencyKey: randomUUID(), maxActive: 5 });
  const reserved = async (principalId: string) =>
    (await client`select reserved from credit_account where principal_id = ${principalId}`)[0].reserved;

  it('holds the expected cost of the first call when the balance covers it', async () => {
    const person = await account(1000);
    expect((await hold(person, 40)).amount).toBe(40);
    expect(await reserved(person)).toBe(40);
  });

  it('holds only the minimum when the balance does not cover the expected cost', async () => {
    const person = await account(30);
    expect((await hold(person, 40)).amount).toBe(1);
    expect(await reserved(person)).toBe(1);
  });

  it('counts credits other runs already hold', async () => {
    const person = await account(60);
    expect((await hold(person, 40)).amount).toBe(40);
    expect((await hold(person, 40)).amount).toBe(1);
    expect(await reserved(person)).toBe(41);
  });

  it('still refuses an account that cannot cover the minimum', async () => {
    const person = await account(5);
    await expect(hold(person, 40, 10)).rejects.toMatchObject({ response: { code: 'insufficient_credits' } });
    expect(await reserved(person)).toBe(0);
  });

  it('never lets parallel runs hold more than the balance', async () => {
    const person = await account(100);
    const held = await Promise.all(Array.from({ length: 5 }, () => hold(person, 40)));
    expect(held.map((row) => row.amount).sort((a, b) => a - b)).toEqual([1, 1, 1, 40, 40]);
    expect(await reserved(person)).toBe(83);
  });
});
