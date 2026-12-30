import test from "node:test";
import assert from "node:assert/strict";
import { reviewFields } from "./review-fields.ts";

test("a send approval lists all recipients before the subject and unabridged message", () => {
  const body = "  keep this\n" + "z".repeat(9000);
  const args = { subject: "Hello", body, bcc: "copy@example.test", to: "owner@example.test", cc: "" };
  const fields = reviewFields(args);
  assert.deepEqual(fields.map((f) => f.label), ["To", "Cc", "Bcc", "Subject", "Body"]);
  assert.equal(fields.at(-1).value, body);
  assert.equal(fields[1].value, '""');
  assert.deepEqual(Object.keys(args), ["subject", "body", "bcc", "to", "cc"]);
});

test("preserves exact query text, false, zero, empty and nested inputs", () => {
  const args = { q: "name = 'Alpha' and trashed = false", pageSize: 1, extra: { confirm: false, id: 0 }, skip: false, tag: null };
  const fields = reviewFields(args);
  assert.deepEqual(fields.map((f) => f.label), ["Query", "Page size", "extra", "skip", "tag"]);
  assert.equal(fields[0].value, args.q);
  assert.deepEqual(JSON.parse(fields[2].value), args.extra);
  assert.equal(fields[3].value, "false");
  assert.equal(fields[4].value, "null");
  assert.deepEqual(reviewFields({}), []);
});

test("never merges fields with similar labels or treats MCP names as object properties", () => {
  const fields = reviewFields(JSON.parse('{"query":"A","q":"B","__proto__":"C","constructor":0}'));
  assert.deepEqual(fields.map((f) => f.label), ["query", "q", "__proto__", "constructor"]);
  assert.deepEqual(fields.map((f) => f.value), ["A", "B", "C", "0"]);
});
