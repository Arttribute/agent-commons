// Run once in a controlled Identity task with the service's database configuration.
import { pool } from "../lib/db";
import { registerLinkClient } from "../lib/oauth-client-store";

async function run() {
  const db = await pool.connect();
  try {
    await db.query("begin");
    // Avoid racing two registrations for the same partner name.
    await db.query("select pg_advisory_xact_lock(hashtext('commons-identity-link-registration'))");
    await registerLinkClient(db, {
      name: process.env.LINK_CLIENT_NAME || "",
      clientId: process.env.LINK_CLIENT_ID || "",
      secretHash: process.env.LINK_CLIENT_HASH || "",
      origin: process.env.LINK_CLIENT_ORIGIN || "",
    });
    await db.query("commit");
    console.log("Link client registered.");
  } catch (error) {
    await db.query("rollback");
    throw error;
  } finally {
    db.release();
  }
}

run().catch(() => {
  console.error("Link client registration failed. Check the client name, ID and origin.");
  process.exitCode = 1;
}).finally(() => pool.end());
