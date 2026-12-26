# Capacity for apps

How Agent Commons shares itself between busy apps, and how an operator changes
that. The guide for developers is `apps/commons-docs/content/docs/guides/scaling.mdx`.

## What protects what

| Layer | Limit | Answer |
| --- | --- | --- |
| Gateway | `APP_RATE_LIMIT_PER_MINUTE` for a project key (30,000), 600 for other keys | 429 `gateway_rate_limit` |
| App | Answers at once and requests a minute, by plan | 429 `app_busy`, `app_rate_limit` |
| One person in an app | A share of the app's limits | 429 `user_busy`, `user_rate_limit` |
| API instance | Turns app calls away when it falls behind | 503 `overloaded` |
| Money | Monthly budget, balance | 402 `app_budget_reached`, `insufficient_credits` |

Every temporary refusal carries `Retry-After`. Nothing is charged for a refused
call.

| Plan | Answers at once | Requests a minute |
| --- | --- | --- |
| Free | 20 | 600 |
| Builder | 60 | 2,400 |
| Pro | 150 | 6,000 |
| Scale | 500 | 20,000 |

One person gets 4 answers at once and 120 requests a minute.

## Raising an app above its plan

```sql
insert into app_capacity (project_id, answers_at_once, requests_per_minute, reason)
values ('proj_REPLACE', 2000, 60000, 'Launch week, agreed with the owner')
on conflict (project_id) do update set answers_at_once = excluded.answers_at_once,
  requests_per_minute = excluded.requests_per_minute, reason = excluded.reason, updated_at = now();
```

It applies within 30 seconds. Delete the row to return to the plan. Owners can
lower their own limits in the developer console, never raise them.

## Spreading the load

- API instances share the count of answers in progress through the database, so
  an app's limit holds across all of them. The limit for one person is counted
  on each instance.
- `API_MAX_TASKS` (a GitHub repository variable) sets how far production scales.
  It is 8 unless set. The AWS account allows 12 Fargate vCPUs in total, shared
  by every service, so raise that quota first.
- Provider rate limits are the next ceiling. They belong to our provider
  accounts and apply to all apps together.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_QUEUE_MS` | 5000 | How long a call may wait for a free place |
| `APP_SETTLE_MS` | 5000 | How often finished calls are written to the ledger |
| `APP_USAGE_RETENTION_DAYS` | 30 | How long single calls are kept. Hourly totals stay |
| `APP_MAX_OPEN_REQUESTS` | 500 | Open app requests on one instance before it turns more away |
| `APP_MAX_LAG_MS` | 500 | Delay on an instance, twice in a row, at which it turns app calls away |
| `APP_RATE_LIMIT_PER_MINUTE` | 30000 | Set on the gateway. The ceiling for one project key |
| `PROJECT_STORAGE_MAX_OBJECTS`, `PROJECT_STORAGE_MAX_MIB` | 5,000 and 4,096 | Storage for a project without a balance |
| `PROJECT_STORAGE_PAID_MAX_OBJECTS`, `PROJECT_STORAGE_PAID_MAX_MIB` | 5 million and 5 TiB | Storage paid from a balance |
