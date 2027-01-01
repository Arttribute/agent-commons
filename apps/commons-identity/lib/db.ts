import { postgresConnection } from "../../commons-api/scripts/postgres-tls.cjs";
import { Pool } from "pg";

declare global {
  var commonsIdentityPool: Pool | undefined;
}

export const pool =
  global.commonsIdentityPool ??
  new Pool({
    ...postgresConnection(process.env.DATABASE_URL, process.env.IDENTITY_DB_SSL),
    options: `-c search_path=${process.env.IDENTITY_DB_SCHEMA ?? "commons_identity"}`,
    max: Number(process.env.IDENTITY_DB_POOL_SIZE ?? 10),
  });

if (process.env.NODE_ENV !== "production") {
  global.commonsIdentityPool = pool;
}
