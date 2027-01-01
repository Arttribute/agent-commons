import { postgresConnection } from "../../commons-api/scripts/postgres-tls.cjs";
import { readFile } from "fs/promises";
import { resolve } from "path";
import { Pool } from "pg";
import { PLATFORM_SCHEMA } from "../lib/platform-schema.js";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const schema = process.env.IDENTITY_DB_SCHEMA ?? "commons_identity";
  if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) {
    throw new Error("IDENTITY_DB_SCHEMA is invalid.");
  }
  const pool = new Pool({
    ...postgresConnection(process.env.DATABASE_URL, process.env.IDENTITY_DB_SSL),
  });
  const client = await pool.connect();
  try {
    await client.query(`create schema if not exists "${schema}"`);
    await client.query(`set search_path to "${schema}"`);
    const authSchemaExists = await client.query(
      `select to_regclass('"${schema}"."user"') as table_name`,
    );
    const files = [
      ...(authSchemaExists.rows[0]?.table_name
        ? []
        : ["migrations/better-auth.sql"]),
      "migrations/001-commons-identity-domain.sql",
      "migrations/002-api-platform.sql",
      "migrations/003-app-memberships.sql",
      "migrations/004-oauth-token-rollout-compat.sql",
      "migrations/005-profile-overrides.sql",
      "migrations/006-signup-credits.sql",
    ];
    for (const file of files) {
      const sql = await readFile(resolve(file), "utf8");
      await client.query(sql);
      console.log(`Applied ${file}`);
    }
    await client.query(PLATFORM_SCHEMA);
    console.log("Applied developer platform schema");
    await client.query(`
      insert into commons_project
        (id, workspace_id, created_by_user_id, name, slug, environment)
      select
        'prj_' || substr(md5(w.id), 1, 24),
        w.id,
        m.user_id,
        'Default project',
        'default-' || substr(md5(w.id), 1, 8),
        'production'
      from commons_workspace w
      join commons_workspace_membership m
        on m.workspace_id = w.id and m.role = 'owner' and m.status = 'active'
      where w.kind = 'personal' and not exists (
        select 1 from commons_project p where p.workspace_id = w.id
      )
      on conflict do nothing
    `);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
