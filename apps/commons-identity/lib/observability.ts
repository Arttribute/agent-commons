import type { Database } from "./workspaces.js";
import { PlatformError } from "./workspaces.js";

/** Ids inside a path would make every call its own endpoint. */
const ENDPOINT = `regexp_replace(e.path,
  '/(0x[0-9a-fA-F]{8,}|[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}|[a-z]{2,6}_[A-Za-z0-9_-]{8,}|[0-9]{4,})(?=/|$)', '/:id', 'g')`;

const RANGES = {
  "1h": { seconds: 3_600, bucket: 60 },
  "24h": { seconds: 86_400, bucket: 3_600 },
  "7d": { seconds: 7 * 86_400, bucket: 6 * 3_600 },
  "30d": { seconds: 30 * 86_400, bucket: 86_400 },
  "90d": { seconds: 90 * 86_400, bucket: 86_400 },
} as const;
export type StatsRange = keyof typeof RANGES;

export function statsRange(value: string | undefined): StatsRange {
  if (!value) return "24h";
  if (Object.hasOwn(RANGES, value)) return value as StatsRange;
  throw new PlatformError(400, "invalid_range", "Range must be 1h, 24h, 7d, 30d or 90d.");
}

const COUNTS = `count(*)::int as requests,
  count(*) filter (where e.status_code >= 400 and e.status_code < 500)::int as "clientErrors",
  count(*) filter (where e.status_code >= 500)::int as "serverErrors",
  coalesce(percentile_cont(0.5) within group (order by e.duration_ms), 0)::int as p50,
  coalesce(percentile_cont(0.95) within group (order by e.duration_ms), 0)::int as p95`;

export async function projectStats(database: Database, projectId: string, range: StatsRange) {
  const { seconds, bucket } = RANGES[range];
  // Buckets line up with the clock, so the first one may start a little early.
  const end = Math.floor(Date.now() / 1000);
  const start = Math.floor((end - seconds) / bucket) * bucket + bucket;
  const from = new Date(start * 1000).toISOString();
  const before = new Date((start - (end - start)) * 1000).toISOString();
  const scope = `from commons_api_usage_event e
    where e.project_id = $1 and e.created_at >= $2`;
  const [totals, previous, series, endpoints, keys, errors] = await Promise.all([
    database.query(`select ${COUNTS}, max(e.created_at) as "lastAt" ${scope}`, [projectId, from]),
    database.query(`select ${COUNTS} ${scope} and e.created_at < $3`, [projectId, before, from]),
    database.query(
      `select (floor(extract(epoch from e.created_at) / $3) * $3)::bigint::text as at, ${COUNTS}
         ${scope} group by 1 order by 1`,
      [projectId, from, bucket],
    ),
    database.query(
      `select e.method, ${ENDPOINT} as path, ${COUNTS} ${scope}
        group by 1, 2 order by requests desc limit 25`,
      [projectId, from],
    ),
    database.query(
      `select e.api_key_id as "keyId", max(k.name) as name, max(k.kind) as kind,
              max(k.key_prefix) as prefix, ${COUNTS}, max(e.created_at) as "lastAt"
         from commons_api_usage_event e
         left join commons_project_api_key k on k.id = e.api_key_id
        where e.project_id = $1 and e.created_at >= $2
        group by 1 order by requests desc limit 25`,
      [projectId, from],
    ),
    database.query(
      `select e.status_code as "statusCode", e.error_type as type, max(e.error_message) as message,
              count(*)::int as requests, max(e.created_at) as "lastAt" ${scope}
          and e.status_code >= 400
        group by 1, 2 order by requests desc limit 25`,
      [projectId, from],
    ),
  ]);
  const found = new Map(series.rows.map((row) => [Number(row.at), row]));
  const points = [];
  for (let at = start; at <= end; at += bucket) {
    const row = found.get(at);
    points.push({
      at: new Date(at * 1000).toISOString(),
      requests: row?.requests ?? 0,
      clientErrors: row?.clientErrors ?? 0,
      serverErrors: row?.serverErrors ?? 0,
      p50: row?.p50 ?? null,
      p95: row?.p95 ?? null,
    });
  }
  return {
    range, from, bucketSeconds: bucket,
    totals: totals.rows[0], previous: previous.rows[0],
    series: points, endpoints: endpoints.rows, keys: keys.rows, errors: errors.rows,
  };
}

export type LogFilters = {
  status?: string; keyId?: string; path?: string; method?: string; q?: string;
  source?: string; from?: string; to?: string; cursor?: string; limit?: string;
};

const LOG_FIELDS = `e.id::text as id, e.request_id as "requestId", e.service, e.method, e.path,
  e.status_code as "statusCode", e.duration_ms as "durationMs", e.first_byte_ms as "firstByteMs",
  e.response_bytes as "responseBytes", e.error_type as "errorType", e.error_message as "errorMessage",
  e.api_key_id as "keyId", k.name as "keyName", k.key_prefix as "keyPrefix",
  coalesce(k.kind, 'standard') as source, e.created_at as "createdAt"`;

export async function projectLogs(database: Database, projectId: string, filters: LogFilters) {
  const values: unknown[] = [projectId];
  const where = ["e.project_id = $1"];
  const add = (sql: (slot: string) => string, value: unknown) => {
    values.push(value);
    where.push(sql(`$${values.length}`));
  };
  const time = (value: string, name: string) => {
    const at = new Date(value);
    if (Number.isNaN(at.getTime())) throw new PlatformError(400, "invalid_time", `${name} must be an ISO 8601 time.`);
    return at.toISOString();
  };
  if (filters.status === "error") where.push("e.status_code >= 400");
  else if (/^[2-5]xx$/.test(filters.status ?? "")) {
    const from = Number(filters.status![0]) * 100;
    where.push(`e.status_code >= ${from} and e.status_code < ${from + 100}`);
  } else if (/^[1-5]\d\d$/.test(filters.status ?? "")) add((slot) => `e.status_code = ${slot}`, Number(filters.status));
  if (filters.keyId) add((slot) => `e.api_key_id = ${slot}`, filters.keyId);
  if (filters.method) add((slot) => `e.method = ${slot}`, filters.method.toUpperCase());
  if (filters.source === "playground") where.push("k.kind = 'playground'");
  if (filters.source === "api") where.push("coalesce(k.kind, 'standard') <> 'playground'");
  // Matched as text, so % and _ in a search mean themselves.
  if (filters.path) add((slot) => `starts_with(e.path, ${slot})`, filters.path.slice(0, 200));
  const q = filters.q?.trim().slice(0, 200);
  if (q) {
    values.push(q);
    const slot = `$${values.length}`;
    where.push(q.startsWith("req_")
      ? `e.request_id = ${slot}`
      : `(position(lower(${slot}) in lower(e.path)) > 0
          or position(lower(${slot}) in lower(coalesce(e.error_message, ''))) > 0)`);
  }
  if (filters.from) add((slot) => `e.created_at >= ${slot}`, time(filters.from, "from"));
  if (filters.to) add((slot) => `e.created_at <= ${slot}`, time(filters.to, "to"));
  if (filters.cursor) {
    const cursor = /^(\d{4}-[0-9T:.+-]{10,40}Z?)_(\d{1,18})$/.exec(filters.cursor);
    if (!cursor) throw new PlatformError(400, "invalid_cursor", "Invalid cursor.");
    values.push(cursor[1], cursor[2]);
    where.push(`(e.created_at, e.id) < ($${values.length - 1}::timestamptz, $${values.length}::bigint)`);
  }
  const limit = Math.min(100, Math.max(1, Math.floor(Number(filters.limit) || 50)));
  const result = await database.query(
    `select ${LOG_FIELDS},
            to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
       from commons_api_usage_event e
       left join commons_project_api_key k on k.id = e.api_key_id
      where ${where.join(" and ")}
      order by e.created_at desc, e.id desc limit ${limit + 1}`,
    values,
  );
  const rows = result.rows.slice(0, limit);
  const last = rows.at(-1);
  return {
    requests: rows.map(({ at: _at, ...row }) => row),
    next: result.rows.length > limit && last ? `${last.at}_${last.id}` : null,
  };
}

export async function projectRequest(database: Database, projectId: string, requestId: string) {
  const result = await database.query(
    `select ${LOG_FIELDS} from commons_api_usage_event e
       left join commons_project_api_key k on k.id = e.api_key_id
      where e.project_id = $1 and e.request_id = $2`,
    [projectId, requestId],
  );
  if (!result.rows[0]) throw new PlatformError(404, "request_not_found", "This request was not found.");
  return result.rows[0];
}

/** One line per project for the projects page. */
export async function workspaceTraffic(database: Database, workspaceId: string) {
  const result = await database.query(
    `select e.project_id as "projectId", count(*)::int as requests,
            count(*) filter (where e.status_code >= 400)::int as errors,
            max(e.created_at) as "lastAt"
       from commons_api_usage_event e
      where e.created_at >= now() - interval '7 days'
        and e.project_id in (select id from commons_project where workspace_id = $1)
      group by 1`,
    [workspaceId],
  );
  return result.rows;
}
