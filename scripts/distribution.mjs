#!/usr/bin/env node
import { createRequire } from "node:module";
import { readFile, stat } from "node:fs/promises";
import { preview, publish, report, retire } from "./lib/distribution-offer.mjs";

const [action, arg, flag, ...extra] = process.argv.slice(2);
const usage =
  "Use preview FILE, publish FILE --apply, report PROJECT, or retire OFFER --apply";
async function run() {
  if (
    !arg ||
    extra.length ||
    !["preview", "publish", "retire", "report"].includes(action)
  )
    throw Error(usage);
  const write = action === "publish" || action === "retire";
  if (write ? flag !== "--apply" : flag !== undefined) throw Error(usage);
  let offer;
  if (action === "preview" || action === "publish") {
    const file = await stat(arg);
    if (!file.isFile() || file.size > 1024 * 1024)
      throw Error("Expected a JSON snapshot under 1 MiB");
    offer = JSON.parse(await readFile(arg, "utf8"));
    const result = preview(offer);
    if (action === "preview") return result;
  }
  const channel = process.env.DISTRIBUTION_PROJECT_ID;
  if (write && (!channel || (offer && channel !== offer.project_id)))
    throw Error("Check DISTRIBUTION_PROJECT_ID");
  const url = new URL(process.env.DISTRIBUTION_DATABASE_URL);
  if (!["postgresql:", "postgres:"].includes(url.protocol))
    throw Error("Invalid connection");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // A URL-provided sslmode must not override certificate verification.
  if (url.search) throw Error("Use a PostgreSQL URL without query parameters");
  const requireApi = createRequire(
    new URL("../apps/commons-api/package.json", import.meta.url),
  );
  const { Client } = requireApi("pg");
  const db = new Client({
    connectionString: url.href,
    connectionTimeoutMillis: 8000,
    statement_timeout: 15000,
    ssl: local ? false : { rejectUnauthorized: true },
    options: "-c search_path=public",
  });
  await db.connect();
  try {
    if (action === "report") return await report(db, arg);
    return action === "publish"
      ? await publish(db, offer)
      : await retire(db, channel, arg);
  } finally {
    await db.end();
  }
}

try {
  console.log(JSON.stringify(await run(), null, 2));
} catch (error) {
  // Database and parser failures can include credentials or proprietary text.
  const fields = error.issues?.map((i) => i.path.join(".")).slice(0, 6);
  console.error(
    fields
      ? { invalid: fields }
      : "Distribution operation failed. " +
          usage +
          ". Check the project, revision and database settings.",
  );
  process.exitCode = 1;
}
