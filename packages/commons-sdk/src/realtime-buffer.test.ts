import { createRealtimeBuffer } from "./realtime";

afterEach(() => {
  jest.useRealTimers();
});

test("expiration, replacement, eviction and explicit acknowledgments", async () => {
  jest.useFakeTimers().setSystemTime(0);
  const pending = createRealtimeBuffer<number>({ ttlMs: 500, capacity: 2 });
  await pending.put("a", 1);
  await pending.put("b", 2);
  jest.advanceTimersByTime(200);
  await pending.put("a", 3);
  await pending.put("c", 4);
  expect(await pending.get("b")).toBeUndefined();
  jest.advanceTimersByTime(300);
  expect(await pending.get("a")).toBe(3);
  await pending.remove("c");
  expect(await pending.get("c")).toBeUndefined();
  jest.advanceTimersByTime(200);
  expect(await pending.get("a")).toBeUndefined();
  await pending.put("d", 5);
  await pending.clear();
  expect(await pending.get("d")).toBeUndefined();
});

test("a buffer must be bounded and persistent storage must be explicit", () => {
  for (const n of [0, -1, NaN, Infinity, 1.5]) {
    expect(() => createRealtimeBuffer({ ttlMs: n, capacity: 1 })).toThrow();
    expect(() => createRealtimeBuffer({ ttlMs: 1, capacity: n })).toThrow();
  }
  expect(() =>
    createRealtimeBuffer({ ttlMs: 1, capacity: 1, database: "" }),
  ).toThrow();
});
