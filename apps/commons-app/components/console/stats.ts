export type Range = "1h" | "24h" | "7d" | "30d" | "90d";
export const ranges: { id: Range; label: string; before: string }[] = [
  { id: "1h", label: "1 hour", before: "the hour before" },
  { id: "24h", label: "24 hours", before: "the day before" },
  { id: "7d", label: "7 days", before: "the week before" },
  { id: "30d", label: "30 days", before: "the 30 days before" },
  { id: "90d", label: "90 days", before: "the 90 days before" },
];
export type Counts = { requests: number; clientErrors: number; serverErrors: number; p50: number; p95: number };
export type Stats = {
  range: Range; from: string; bucketSeconds: number;
  totals: Counts & { lastAt: string | null }; previous: Counts;
  series: { at: string; requests: number; clientErrors: number; serverErrors: number; p50: number | null; p95: number | null }[];
  endpoints: (Counts & { method: string; path: string })[];
  keys: (Counts & { keyId: string; name: string | null; kind: string | null; prefix: string | null; lastAt: string })[];
  errors: { statusCode: number; type: string | null; message: string | null; requests: number; lastAt: string }[];
};
export const failed = (row: Counts) => row.clientErrors + row.serverErrors;
export const errorRate = (row: Counts) => (row.requests ? failed(row) / row.requests : 0);
export const percent = (share: number) => `${(share * 100).toFixed(share > 0 && share < 0.1 ? 1 : 0)}%`;

/** How a number moved, in words. Nothing is said when there was nothing before. */
export function change(now: number, before: number, period: string) {
  if (!before) return now ? "None " + period : "";
  const move = (now - before) / before;
  if (Math.abs(move) < 0.005) return `Same as ${period}`;
  return `${move > 0 ? "Up" : "Down"} ${Math.abs(move) >= 10 ? `${Math.round(Math.abs(move) + 1)} times` : percent(Math.abs(move))} on ${period}`;
}
