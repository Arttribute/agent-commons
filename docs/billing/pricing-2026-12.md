# Prices for apps and plans, December 2026

Checked on 2026-12-26. All amounts are US dollars. This replaces the plan, pack
and multiplier numbers in [credit-economics-2026-07.md](credit-economics-2026-07.md).
The numbers that are charged live in code. This page explains why they are what
they are.

| Where | What it holds |
| --- | --- |
| `apps/commons-api/src/billing/rate-card.ts` | Pay-as-you-go margins, compute, storage and transfer |
| `apps/commons-api/src/billing/plan-catalog.ts` | Plans, credit packs, compute credits per minute |
| `apps/commons-api/src/modules/model-provider/model-registry.ts` | Provider prices for language models |
| `apps/commons-api/src/media/media-model.registry.ts` | Provider prices for pictures and video |
| `GET /v1/billing/catalog` | Everything above, as customers see it |

## Two ways to pay

**Plan credits** are for people and their own agents. A plan costs the same each
month and includes credits.

**A developer balance** is for apps. It is prepaid in dollars, has no monthly
fee, and pays for everything an app uses. Once an owner adds money, their apps
pay from the balance. Until then apps use the owner's plan credits, as before.

## Pay as you go

Anything a provider bills us for is sold at the provider's list price plus a
margin that falls with monthly spending (UTC months):

| Spent this month | Margin |
| --- | --- |
| First $1,000 | 20% |
| $1,000 to $10,000 | 15% |
| Above $10,000 | 10% |

What we run ourselves has a fixed price:

| Resource | Price |
| --- | --- |
| Starter computer (up to 1 vCPU, 2 GiB) | $0.09 an hour |
| Standard computer (up to 2 vCPU, 4 GiB) | $0.18 an hour |
| Performance computer (up to 4 vCPU, 8 GiB) | $0.36 an hour |
| GPU computer (up to 8 vCPU, 32 GiB, 1 GPU) | $2.40 an hour |
| Private storage | $0.05 for a GB each month, first GB free |
| Downloads from storage | $0.09 a GB cost, plus the margin |

Example: a million input and 200,000 output tokens on a model that lists at
$1 and $5 costs us $2.00. The app pays $2.40.

### What others charge

| Service | How it charges |
| --- | --- |
| [OpenRouter](https://openrouter.ai/docs/faq) | Provider price, plus 5.5% on credit purchases with a $0.80 minimum |
| [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/pricing) | Provider price with no markup |
| [OpenAI](https://help.openai.com/en/articles/8264644-billing-and-payments) | Prepaid credits, automatic recharge with a threshold, a target and a monthly limit |
| [E2B](https://e2b.dev/pricing) | $0.0504 for a vCPU-hour, $0.0162 for a GiB-hour, so 2 vCPU and 4 GiB cost about $0.17 an hour |

A gateway that only forwards calls can charge less than we do. Our price also
covers agents, sessions, tools, safety checks, private storage, per-person
limits, analytics and voice. The difference has to stay small enough that a
developer does not leave to save it, which is why it falls with volume.

### Does it still make money

Stripe takes about 2.9% plus $0.30, and up to 1.5% more for foreign cards. On a
$10 top-up that is close to 6%, on $100 about 3%.

| Tier | We keep from $100 spent | After card fees |
| --- | --- | --- |
| 20% margin | $16.67 | about $13 |
| 15% margin | $13.04 | about $10 |
| 10% margin | $9.09 | about $6 |

Fixed costs (servers, support, pay) come out of that. The smallest top-up is $10
because fees eat small payments.

## Plans and packs

The dollar prices did not change. Each now buys far more, because the old
credits were priced at four to eight times what the provider charged.

| | Price | Credits before | Credits now |
| --- | --- | --- | --- |
| Builder | $20 a month | 5,000 | 27,000 |
| Pro | $50 a month | 15,000 | 70,000 |
| Scale | $150 a month | 50,000 | 215,000 |
| Small pack | $10 | 4,000 | 13,000 |
| Medium pack | $50 | 22,000 | 66,000 |
| Large pack | $100 | 48,000 | 134,000 |

A model call still costs `ceil(provider cost x 1,000 x 2)` credits, so 1,000
credits cover $0.50 of provider cost. If every credit is used, a customer now
pays about 1.4 to 1.55 times provider cost. Many credits are never used, which
adds to the margin.

Computers cost 2, 4, 8 and 54 credits a minute (before: 2, 7, 14 and 70).

New plan credits apply from the next invoice.

## Provider prices we corrected

Most entries matched the official pages. These did not: GPT-5.6 Sol, Gemini 3.6
Flash output, Gemini 2.5 Pro output and its long-context price. Sources:
[OpenAI](https://developers.openai.com/api/docs/pricing),
[Google](https://ai.google.dev/gemini-api/docs/pricing),
[Anthropic](https://platform.claude.com/docs/en/about-claude/pricing),
[Amazon S3](https://aws.amazon.com/s3/pricing/).

Gemini 3.6 Flash is on offer at half price until 1 January 2027. We list the
full price.

## Open decision: the welcome grant

A new account gets 100,000 credits (`SIGNUP_CREDIT_GRANT`, since 17 November
2026). That is worth up to $50 of provider cost, more than a month of the $20
plan. It invites people to open many accounts. 5,000 credits would still cover
a good first week. It has not been changed here because it is a promise already
made in public.

## Review

Check provider prices monthly and before adding a model. Compare `cost_usd` with
`price_usd` in `app_usage_hourly` to see the real margin for each service:

```sql
select service, model, sum(price_usd) as sold, sum(cost_usd) as cost,
  round((1 - sum(cost_usd) / nullif(sum(price_usd), 0))::numeric, 3) as kept
from app_usage_hourly
where hour >= date_trunc('month', now()) and price_usd > 0
group by 1, 2 order by sold desc;
```
