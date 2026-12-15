import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceList, WorkspaceListError } from "../hooks/use-workspace-list.ts";

test("workspace views share list reads and see warm data on return", async () => {
  const cache = createWorkspaceList();
  let reads = 0;
  const read = async () => { reads++; return ["Recent chat"]; };

  await Promise.all([cache.load("cloud:alice", read), cache.load("cloud:alice", read)]);
  await cache.load("cloud:alice", read);
  assert.equal(reads, 1);
  assert.deepEqual(cache.get("cloud:alice").data, ["Recent chat"]);
  assert.equal(cache.get("cloud:bob").data, undefined);
  assert.equal(cache.get("private-local:alice").data, undefined);

  cache.invalidate();
  const refresh = cache.load("cloud:alice", async () => ["New title"]);
  assert.deepEqual(cache.get("cloud:alice").data, ["Recent chat"]);
  await refresh;
  assert.deepEqual(cache.get("cloud:alice").data, ["New title"]);
  await cache.load("cloud:alice", async () => { throw new WorkspaceListError("Sign in again", 401); }, true);
  assert.equal(cache.get("cloud:alice").data, undefined);
  assert.equal(cache.get("cloud:alice").error, "Sign in again");
});

test("a chat change during a pending read refreshes once, after that read finishes", async () => {
  const cache = createWorkspaceList();
  const key = "cloud:alice";
  const unsubscribe = cache.subscribe(key, () => {});
  let resolve;
  let reads = 0;
  const read = () => ++reads === 1 ? new Promise((done) => { resolve = done; }) : Promise.resolve(["Changed chat"]);
  const pending = cache.load(key, read);
  await Promise.resolve();
  cache.invalidate();
  assert.equal(cache.load(key, read), pending);
  assert.equal(reads, 1);
  resolve(["Old chat"]);
  await pending;
  await cache.load(key, read);
  assert.equal(reads, 2);
  assert.deepEqual(cache.get(key).data, ["Changed chat"]);
  unsubscribe();
});
