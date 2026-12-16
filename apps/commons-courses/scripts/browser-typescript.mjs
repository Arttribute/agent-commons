import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

// The API's prepare hook runs ts-patch against a shared pnpm installation.
// Its Node loader cannot execute in the studio's isolated browser worker.
// Use the original file from the locked npm package, without touching the API.
const version = "5.8.3";
const digest =
  "dd17428736a07e1db1a138d8a14295ddb2699ba780ee15038acdd2c6da5373a0";
const matches = (bytes) =>
  createHash("sha256").update(bytes).digest("hex") === digest;

export async function browserTypeScript(installed, request = fetch) {
  let bytes = await readFile(installed);
  if (!matches(bytes)) {
    // ts-patch normally keeps the original in the workspace cache. Its
    // module header provides the cache key, never the trust decision.
    const key = /"originalHash": "([0-9a-f]{32})"/.exec(
      bytes.toString("utf8", 0, 1024),
    )?.[1];
    if (key) {
      const root =
        process.env.TSP_CACHE_DIR ||
        join(process.env.CACHE_DIR || "../../node_modules/.cache", "ts-patch");
      const backup = await readFile(join(root, key, "typescript.js")).catch(
        () => null,
      );
      if (backup && matches(backup)) bytes = backup;
    }
  }
  if (!matches(bytes)) {
    const response = await request(
      "https://cdn.jsdelivr.net/npm/typescript@" +
        version +
        "/lib/typescript.js",
      { signal: AbortSignal.timeout(30000) },
    );
    if (!response.ok)
      throw Error("Could not load the original TypeScript compiler.");
    bytes = Buffer.from(await response.arrayBuffer());
    if (!matches(bytes))
      throw Error("Unexpected TypeScript compiler checksum.");
  }

  // A successful Node import alone would mask missing browser globals.
  const result = runInNewContext(
    bytes.toString("utf8") +
      '\nts.transpileModule("const value: number = 42;", {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText',
    {},
    { timeout: 12000 },
  );
  if (!result.includes("const value = 42;"))
    throw Error("The browser compiler failed its TypeScript check.");
  return bytes;
}
