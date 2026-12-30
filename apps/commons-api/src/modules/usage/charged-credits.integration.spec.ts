import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { sql } from 'drizzle-orm';
import { usageEvent, provenanceRun } from '#/models/schema';
import { chargedCredits, traceCredits } from './charged-credits';

it('counts only settled Studio debits and keeps different traces separate', async () => {
  const pg = new PGlite();
  try {
    const [one, two, a, b, c, d, e] = Array.from({ length: 7 }, () => randomUUID());
    await pg.exec(`
      create table usage_event(event_id uuid primary key, trace_id uuid);
      create table credit_ledger_entry(idempotency_key text primary key, principal_id text, amount int,
        currency text default 'credits', direction text default 'debit', voided_at timestamptz);
      create table provenance_run(trace_id uuid);
      insert into provenance_run values ('${one}'), ('${two}');
      insert into usage_event values ('${a}', '${one}'), ('${b}', '${two}'), ('${c}', '${two}'),
        ('${d}', '${two}'), ('${e}', '${one}');
      insert into credit_ledger_entry(idempotency_key, principal_id, amount, voided_at) values
        ('usage:${a}', 'person', -7, null), ('usage:${b}', 'dev:person', -100, null),
        ('usage:${c}', 'person', -9, now()), ('usage:${e}', 'person', -3, null);
    `);
    const db = drizzle(pg, { schema: { usageEvent, provenanceRun } });
    const events = await db.query.usageEvent.findMany({
      columns: { eventId: true },
      extras: (t) => ({ credits: chargedCredits(t.eventId).as('credits') }),
    });
    expect(Object.fromEntries(events.map((row) => [row.eventId, row.credits])))
      .toEqual({ [a]: 7, [b]: 0, [c]: 0, [d]: 0, [e]: 3 });
    const totals = await db.select({
      credits: sql<number>`coalesce(sum(${chargedCredits(usageEvent.eventId)}), 0)`.mapWith(Number),
    }).from(usageEvent);
    expect(totals).toEqual([{ credits: 10 }]);
    const runs = await db.query.provenanceRun.findMany({
      columns: { traceId: true },
      extras: (t) => ({ credits: traceCredits(t.traceId).as('credits') }),
    });
    expect(Object.fromEntries(runs.map((row) => [row.traceId, row.credits])))
      .toEqual({ [one]: 10, [two]: 0 });
  } finally {
    await pg.close();
  }
}, 30000);
