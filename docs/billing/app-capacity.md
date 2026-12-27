# Capacity for apps

How Agent Commons shares itself between busy apps, and how an operator changes
that. The guide for developers is `apps/commons-docs/content/docs/guides/scaling.mdx`.

## What protects what

| Layer | Limit | Answer |
| --- | --- | --- |
| Gateway | `APP_RATE_LIMIT_PER_MINUTE` for a project key (100,000), 600 for other keys | 429 `gateway_rate_limit` |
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

An app that pays from a balance grows past its plan by itself:

| Paid in so far | Answers at once | Requests a minute |
| --- | --- | --- |
| Any amount | 60 | 2,400 |
| $100 | 150 | 6,000 |
| $500 | 500 | 20,000 |
| $2,500 | 1,000 | 40,000 |
| $10,000 | 2,500 | 100,000 |

Steps above `APP_MOST_ANSWERS` (500) stay closed until there are servers for
them. Open them with that variable, and add them to the guide for developers.

Such an app may also go up to twice its limits while an instance has room: it
is not behind, was less than 60% busy in the last two seconds and has fewer than
half of its open requests. A limit the owner chose is never passed.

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
- One answer of 150 pieces costs about 15 ms of processor time on the API and 7 ms
  on the gateway, measured on an Apple M2 on 2026-12-27 with a stand-in for the
  provider. One API process carried 450 answers at once there with one core, and
  its first word took 76 ms. A production instance has half of a slower core, so
  plan for about 90 answers at once on each until it has been measured there.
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
| `APP_MOST_ANSWERS` | 500 | Growth steps above this stay closed |
| `APP_BURST` | 2 | How many times its limits a paying app may reach when there is room. 1 turns it off |
| `APP_BURST_LOAD_PERCENT` | 60 | How busy an instance may be before that stops |
| `APP_RATE_LIMIT_PER_MINUTE` | 100000 | Set on the gateway. The ceiling for one project key |
| `PROJECT_STORAGE_MAX_OBJECTS`, `PROJECT_STORAGE_MAX_MIB` | 5,000 and 4,096 | Storage for a project without a balance |
| `PROJECT_STORAGE_PAID_MAX_OBJECTS`, `PROJECT_STORAGE_PAID_MAX_MIB` | 5 million and 5 TiB | Storage paid from a balance |
