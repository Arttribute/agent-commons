import test from "node:test";
import assert from "node:assert/strict";
import { resultEvents } from "./result-events.ts";
import { layoutOverlappingEvents } from "./layout-overlaps.ts";

test("unwraps structured results, preserves date-only events and deduplicates streamed copies", () => {
  const event = { id: "one", summary: "Studio", start: { date: "2026-12-21" }, end: { date: "2026-12-23" } };
  const result = resultEvents([{ data: { items: [event] } }, { toolData: { events: [event] } }]);
  assert.equal(result.length, 1);
  assert.equal(result[0].allDay, true);
  assert.equal(result[0].start.getDate(), 21);
  assert.equal(result[0].start.getHours(), 0);
  assert.equal(result[0].end.getDate(), 23);
});
test("orders timed events as instants and handles repeated wall hours", () => {
  const mk = (offset) => ({ title: "Class", start: { dateTime: "2026-11-01T01:30:00" + offset } });
  const result = resultEvents([{ result: { events: [mk("-05:00"), mk("-04:00")] } }]);
  assert.equal(result.length, 2);
  assert.equal(+result[1].start - +result[0].start, 3600000);
});
test("does not infer schedules from metadata, invalid dates, or prose", () => {
  assert.deepEqual(
    resultEvents([
      { name: "Document", createdAt: "2026-01-01" },
      { title: "Bad", start: "2025-02-29" },
      { title: "Text", start: "now" },
      "2026-12-21",
    ]),
    []
  );
});
test("overlapping and adjacent blocks use separate and reusable lanes", () => {
  const events = layoutOverlappingEvents([
    { start: 25, end: 50 },
    { start: 50, end: 60 },
    { start: 5, end: 90 },
    { start: 90, end: 120 },
  ]);
  assert.deepEqual(
    events.map((e) => [e.column, e.columnCount]),
    [
      [0, 2],
      [1, 2],
      [1, 2],
      [0, 1],
    ]
  );
});
