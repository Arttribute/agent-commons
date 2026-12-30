import assert from "node:assert/strict";
import test from "node:test";
import { privateResult, privateResultSummary } from "./private-result.ts";

test("Gmail search returns a count without identifiers", () => {
  const item = { id: "private", threadId: "never-preview" };
  assert.equal(privateResultSummary("Gmail: search messages", { messages: [item] }), "1 message returned.");
  assert.equal(privateResultSummary("Gmail: search messages", { resultSizeEstimate: 0 }), "0 messages returned.");
});

test("Gmail message preview shows subject and plain text only", () => {
  const result = privateResult("Gmail: get message", {
    headers: [{ name: "from", value: "hidden@example.test" }, { name: "Subject", value: "Order" }],
    text: "Received", id: "hidden",
  });
  assert.equal(result.summary, "Order\n\nReceived");
  assert.match(result.details, /hidden@example\.test/);
});

test("Drive and Sheets previews omit provider metadata", () => {
  assert.equal(privateResultSummary("Google Drive: search files", { files: [
    { name: "Order", id: "hidden", webViewLink: "https://example.test" }, null,
  ] }), "Order");
  assert.equal(privateResultSummary("Google Sheets: get values", {
    range: "Tab!A1:C1", values: [["Order", 0, false], null],
  }), "Tab!A1:C1\nOrder  ·  0  ·  false");
});

test("Calendar preview includes titles and date intervals only", () => {
  const items = [{ summary: "Review", start: { date: "2041-02-13" }, end: { date: "2041-02-14" },
    organizer: { email: "hidden@example.test" }, id: "secret" }];
  assert.equal(privateResultSummary("Google Calendar: list events", { items }), "Review\n2041-02-13 – 2041-02-14");
  assert.equal(privateResultSummary("Google Calendar: list calendars", { items: [{ id: "hidden", summary: "Sample" }] }), "Sample");
});

test("Malformed and unknown responses have a bounded fallback", () => {
  assert.equal(privateResult("Gmail: get message", null).summary, undefined);
  assert.equal(privateResult("Google Drive: search files", { files: [null, 42] }).summary, undefined);
  const result = privateResult("Custom MCP", { content: "a".repeat(13000) });
  assert.equal(result.summary, undefined);
  assert.ok(result.details.length < 12100);
  assert.match(result.details, /truncated/);
  assert.match(privateResult("Gmail: get message", { text: "a".repeat(13000) }).summary, /truncated/);
});
