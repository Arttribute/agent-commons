import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../migrations/versioned/067_internal_table_security.sql', import.meta.url), 'utf8');

test('private tables and ledger are protected while API writes and migration retries work', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE commons_api;
    CREATE TABLE public.schema_migrations(name text);
    CREATE TABLE public.agent_skill(id int);
    CREATE TABLE public.wallet_transfer(id int);
    CREATE TABLE public.untouched(id int);
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, PUBLIC;
    GRANT SELECT, INSERT ON public.agent_skill TO commons_api;
    ALTER TABLE public.wallet_transfer OWNER TO commons_api;
  `);
  for (let run = 0; run < 2; run++) {
    await db.exec('BEGIN; ' + migration + ' COMMIT;');
  }
  await db.exec("INSERT INTO public.schema_migrations VALUES ('067');");
  const { rows } = await db.query(`
    SELECT relname, relrowsecurity FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname
  `);
  assert.deepEqual(rows.map(r => [r.relname, r.relrowsecurity]), [
    ['agent_skill', true], ['schema_migrations', true], ['untouched', false], ['wallet_transfer', true],
  ]);
  await db.exec('SET ROLE commons_api; INSERT INTO public.agent_skill VALUES (1); INSERT INTO public.wallet_transfer VALUES (2); RESET ROLE;');
  for (const role of ['anon', 'authenticated']) {
    await db.exec('SET ROLE ' + role);
    for (const table of ['agent_skill', 'schema_migrations', 'wallet_transfer']) {
      await assert.rejects(db.query('SELECT * FROM public.' + table), { code: '42501' });
    }
    await db.exec('SELECT * FROM public.untouched; RESET ROLE');
  }
  // Future accidental grants must still be restricted by the row policies.
  await db.exec('GRANT SELECT ON public.agent_skill TO anon; SET ROLE anon');
  assert.equal((await db.query('SELECT * FROM public.agent_skill')).rows.length, 0);
  await db.exec('RESET ROLE; SET ROLE commons_api');
  assert.equal((await db.query('SELECT * FROM public.agent_skill')).rows.length, 1);
});
