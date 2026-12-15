import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { build } from "tsup";
import { restoreLegacyModelCache } from "./local-model-storage.ts";
import { assertReviewedModelDigest } from "./reviewed-model-digests.ts";

test("automatic Local defaults require their reviewed Ollama manifests", () => {
  assert.doesNotThrow(() => assertReviewedModelDigest("qwen3.5:2b-q4_K_M", "1e2d21a4f03ab9e4a9c1976a4b7e88f21de61d65f2c5485d8fde8942be73f1e7"));
  assert.doesNotThrow(() => assertReviewedModelDigest("qwen3.5:2b", "324d162be6ca5629ae4517c8710434d0bd2d665bc94dbad46e9af8fbf8a2f0df"));
  assert.doesNotThrow(() => assertReviewedModelDigest("qwen3.5:2b", "0689d44085e06d165161a8a9a1731344278cfb5aade63a3c3dbdb48ab54b130a"));
  assert.doesNotThrow(() => assertReviewedModelDigest("qwen3:1.7b", "8f68893c685c3ddff2aa3fffce2aa60a30bb2da65ca488b61fff134a4d1730e7"));
  assert.throws(() => assertReviewedModelDigest("qwen3.5:2b", "changed"), /differs from the reviewed default/);
  assert.doesNotThrow(() => assertReviewedModelDigest("user-selected:latest", "other-digest"));
});

test("upgraded profiles recover cached models without replacing newer manifests", (t) => {
  const root = mkdtempSync(join(tmpdir(), "commons-model-cache-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const legacy = join(root, "local-ai");
  const current = join(root, "workspace");
  const legacyManifests = join(legacy, "models", "manifests");
  const currentManifests = join(current, "models", "manifests");
  const legacyBlobs = join(legacy, "models", "blobs");
  const blob = `sha256-${"a".repeat(64)}`;
  mkdirSync(legacyBlobs, { recursive: true });
  mkdirSync(legacyManifests, { recursive: true });
  mkdirSync(currentManifests, { recursive: true });
  writeFileSync(join(legacyBlobs, blob), "cached weights");
  writeFileSync(join(legacyBlobs, `${blob}-partial`), "incomplete download");
  writeFileSync(join(legacyManifests, "older"), "cached manifest");
  writeFileSync(join(legacyManifests, "shared"), "stale manifest");
  writeFileSync(join(currentManifests, "shared"), "newer manifest");

  restoreLegacyModelCache(legacy, current);
  assert.equal(readFileSync(join(current, "models", "blobs", blob), "utf8"), "cached weights");
  assert.equal(readFileSync(join(currentManifests, "older"), "utf8"), "cached manifest");
  assert.equal(readFileSync(join(currentManifests, "shared"), "utf8"), "newer manifest");
  assert.ok(!existsSync(join(current, "models", "blobs", `${blob}-partial`)));

  rmSync(join(currentManifests, "older"));
  restoreLegacyModelCache(legacy, current);
  assert.ok(!existsSync(join(currentManifests, "older")), "a removed model must stay removed");
});

test("listing and downloading models on a cold start share Ollama startup and downloads can retry", async (t) => {
  const output = resolve(import.meta.dirname, "../node_modules/.cache/local-model-test");
  await build({
    entry: { model: resolve(import.meta.dirname, "local-model.ts") },
    outDir: output, format: ["cjs"], outExtension: () => ({ js: ".cjs" }), platform: "node", target: "node22", silent: true,
  });
  const require = createRequire(import.meta.url);
  const { LocalModelManager, OLLAMA_ORIGIN } = require(join(output, "model.cjs"));
  const root = mkdtempSync(join(tmpdir(), "commons-model-startup-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const legacy = join(root, "local-ai");
  const runtimeRoot = join(legacy, "runtime", "0.34.3");
  const cachedRuntime = join(runtimeRoot, process.platform === "win32" ? "ollama.exe" : "ollama");
  const current = join(root, "workspace");
  mkdirSync(runtimeRoot, { recursive: true });
  mkdirSync(join(legacy, "models"));
  mkdirSync(current);
  writeFileSync(cachedRuntime, "Ollama fixture", { mode: 0o755 });
  writeFileSync(join(legacy, "models", "cached"), "existing model");
  const server = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, kill() {} });
  const spawn = t.mock.method(require("node:child_process"), "spawn", (path, args, options) => {
    assert.equal(path, cachedRuntime);
    assert.deepEqual(args, ["serve"]);
    assert.equal(options.env.OLLAMA_MODELS, join(current, "models"));
    return server;
  });
  const pulls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === `${OLLAMA_ORIGIN}/api/tags`) {
      if (!spawn.mock.callCount()) throw new TypeError("fetch failed");
      return Response.json({ models: [{ name: "installed:latest" }] });
    }
    assert.equal(url, `${OLLAMA_ORIGIN}/api/pull`);
    pulls.push(JSON.parse(options.body).name);
    return new Response(pulls.length === 1 ? '{"status":"pulling manifest"}\n' : '{"status":"success"}');
  });
  const manager = new LocalModelManager(current, legacy, () => {});
  t.after(() => manager.stop());
  const [installed] = await Promise.all([
    manager.listModels(),
    assert.rejects(manager.pullModel(OLLAMA_ORIGIN, "selected:latest", () => {}), /ended before/),
  ]);
  assert.deepEqual(installed.map((entry) => entry.name), ["installed:latest"]);
  await Promise.all([
    manager.pullModel(OLLAMA_ORIGIN, "selected:latest", () => {}),
    manager.pullModel(OLLAMA_ORIGIN, "selected:latest", () => {}),
  ]);
  assert.deepEqual(pulls, ["selected:latest", "selected:latest"]);
  assert.equal(spawn.mock.callCount(), 1);
  assert.equal(readFileSync(join(current, "models", "cached"), "utf8"), "existing model");
});
