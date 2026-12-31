import assert from "node:assert/strict";
import test from "node:test";
import { reconcileSecret, replaceSecret } from "./private-field.ts";

test("typing and pasting replace the exact masked selection", () => {
  assert.deepEqual(replaceSecret("demo", 1, 3, "raft", 10), { value: "drafto", caret: 5 });
  assert.deepEqual(replaceSecret("short", 0, 5, "", 8), { value: "", caret: 0 });
  for (const bad of ["a\nb", "a\rb", "•", "too-long-to-fit"]) {
    assert.equal(replaceSecret("demo", 0, 4, bad, 8), undefined);
  }
});

test("fallback handles full input, insertion and deletion without copying bullets", () => {
  assert.deepEqual(reconcileSecret("", "demo", 4, 20), { value: "demo", caret: 4 });
  assert.equal(reconcileSecret("demo", "•12••", 3, 20)?.value, "d12mo");
  assert.equal(reconcileSecret("demo", "•••", 1, 20)?.value, "dmo");
  assert.equal(reconcileSecret("demo", "•••", 3, 20)?.value, "dem");
  assert.equal(reconcileSecret("demo", "•••••", 5, 20), undefined);
  assert.equal(reconcileSecret("demo", "••text", 2, 20), undefined);
});
