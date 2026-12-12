import { test } from "node:test";
import assert from "node:assert/strict";
import { projectShowcaseRequest } from "./project-showcase-bridge.ts";
const frame = {},
  origin = "https://assets.example",
  nonce = "page-nonce";
const valid = {
  source: frame,
  origin: "null",
  data: {
    type: "commons-page:showcase",
    nonce,
    id: "request-1",
    cohortId: "first-cohort",
  },
};
const read = (event: any, url = "/register/test-programme") =>
  projectShowcaseRequest(event, frame, nonce, origin, url);
test("a showcase request is bound to the host's linked programme", () => {
  assert.deepEqual(read(valid), {
    id: "request-1",
    slug: "test-programme",
    cohortId: "first-cohort",
  });
  assert.equal(read({ ...valid, origin })?.slug, "test-programme");
});
test("untrusted frames, nonces, links and cohort paths cannot use the showcase bridge", () => {
  for (const event of [
    { ...valid, source: {} },
    { ...valid, origin: "https://attacker.example" },
    { ...valid, data: { ...valid.data, nonce: "wrong" } },
    { ...valid, data: { ...valid.data, cohortId: "../../private" } },
    { ...valid, data: { ...valid.data, id: "x".repeat(101) } },
  ])
    assert.equal(read(event), null);
  assert.equal(
    read(valid, "https://external.example/register/test-programme"),
    null,
  );
  assert.equal(read(valid, "/register/test-programme?secret=1"), null);
});
