# Prices and credits

Reviewed: 2026-12-29. All amounts are USD unless stated otherwise.
`GET /v1/billing/catalog` returns the current prices, and the code behind it is
the source of truth.

## Two ways to pay

| | Who | Paid with | Prices live in |
| --- | --- | --- | --- |
| Agent Commons and its sister apps | People using our own products | Plan credits and packs | `billing/plan-catalog.ts`, `billing/compute-pricing.ts` |
| Apps built on the API | Developers | A prepaid developer balance in dollars | `billing/rate-card.ts` |

A project pays from its owner's developer balance once the owner has added
money, and from plan credits before that.

## Plans and packs

Every plan permits unlimited agents. The plan limits how many agents may keep a
computer and how many computers and runs may work at the same time. Credits pay
for models, media, paid tools and the time a computer is awake.

| Plan | Key | A month | Monthly credits | Computer slots | Awake at once | Runs at once |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Free | `free` | $0 | Earned only | 0 | 0 | 2 |
| Builder | `plus` | $20 | 33,000 | 1 | 1 | 4 |
| Pro | `pro` | $50 | 83,000 | 3 | 2 | 8 |
| Scale | `max` | $150 | 250,000 | 10 | 5 | 16 |

| Pack | Credits |
| ---: | ---: |
| $10 | 16,500 |
| $50 | 83,000 |
| $100 | 166,000 |

A dollar buys about the same number of credits in every plan and pack. The keys
stay the same so existing subscriptions keep resolving. A subscriber receives a
new allowance with the next paid invoice, and credits already granted keep their
value.

## Developer balance

- Models, media and voice have a listed price for each unit. The price drops
  when an account spends more than $100 in a calendar month (UTC), and again
  after $5,000.
- Computers cost $0.07, $0.14 and $0.28 an hour, and $2.10 with a GPU. Minutes
  are rounded on the running total, so an hour adds up to the listed price.
- Storage costs $0.03 for a GB each month after the first GB. Downloads cost
  $0.099 for each GB.

## Rules for charging

- Provider usage is converted to credits by `CreditService.creditsForUsd` and to
  balance units by `DeveloperBillingService.units`. Provider price changes must
  be entered in the model registry before the model stays available.
- A model call is pre-authorized using estimated input tokens and its configured
  maximum output before the provider request. Actual tokens are then captured;
  unused authorization is released at run completion. Cached input is charged
  at the provider's published cache-read rate rather than omitted or charged as
  full-price input.
- BYOK calls do not debit provider-token cost, but an agent run has a one-credit
  platform minimum.
- Paid tools are authorized before their provider call and captured separately:
  Brave web search uses its $0.005/call list rate; transcription uses the
  configured audio minutes; speech uses provider characters; GPT Image 2 uses
  the requested size/quality output table plus prompt tokens. Integer accounting
  has a one-credit minimum per paid provider call.
- Active computers use 2/4/8/60 credits a minute for Starter,
  Standard, Performance, and GPU. Metering is wake-to-sleep. With no available
  credits the runtime is stopped; negative credit balances are not permitted.
  Each wake starts a new metering window. Delayed ticks default to a 10-minute
  catch-up ceiling so a stale lifecycle cursor cannot bill sleeping time or
  drain an account in one pass.
- Persistent workspace retention is included in the subscription computer slot.
  Storage may grow but never shrink.
- Credit writes, Stripe events, gifts, and campaign claims are idempotent.
  Principal advisory locks plus the atomic account prevent concurrent overspend.
- Promotional grants use FIFO lots and exact remaining-value expiry. A gift
  preserves the earliest expiry of the source lots, preventing reward laundering.

## Engagement budget

The daily check-in grants 10 credits, expires after 35 days, and is capped at
200 credits per user per month. This is enough to sample small managed-agent
work over repeated visits but intentionally cannot replace a subscription.

The hard-enforcement rollout also exposes a one-time 500-credit Builder launch
bonus. It expires after 45 days and has a 100,000-credit global campaign budget,
giving existing staging users enough room to evaluate metered work without
creating a permanent free allowance.

CommonLab is the first external reward source:

- eligible course completion: 250 credits, maximum 1,000/month/user;
- verified practical skill challenge: 50 credits, maximum 500/month/user.

The programmable campaign table owns reward amount, source, trigger cadence,
per-user limits, global budget, dates, visibility, eligibility metadata, and
expiry metadata. Source platforms submit only verified event evidence; they do
not choose the credit amount. Platform admins can create or change campaigns
through the scoped campaign API.

## Observed infrastructure baseline

AWS Cost Explorer was queried for gross `Usage` cost so promotional AWS credits
do not hide the operating baseline:

- June 2026: approximately $365.21 gross AWS usage.
- July 1–16, 2026: approximately $384.59 gross, implying roughly $700–$750 for
  a full month at the then-current run rate.
- June's largest components were ECS/Fargate ($120.99), EC2 compute ($94.68),
  CodeBuild ($47.23), EKS ($44.25), VPC ($22.82), EFS ($12.33), and load
  balancing ($11.23).
- The current agent-compute EKS fleet had three on-demand `t3.large` nodes,
  three 40-GiB gp3 volumes, an EKS control plane, and an application load
  balancer. ECS also hosts production/staging APIs, identity, gateway, CommonOS,
  and Fargate agent tasks.

This baseline excludes managed-model providers, Stripe fees, MongoDB, Vercel,
support, and payroll. It must therefore not be treated as total cost of revenue.
Review the gross bill and realized credit revenue monthly. Do not price against
temporary cloud promotional credits.

## Market anchors used

- E2B bills CPU and memory by the second and lists a $150/month Pro platform
  plan plus usage: <https://e2b.dev/pricing> and <https://e2b.dev/docs/billing>.
- Daytona publishes separate CPU, RAM, storage, and GPU unit prices:
  <https://www.daytona.io/>.
- Replit bundles a monthly credit allowance and exposes usage budgets/hard caps:
  <https://replit.com/pricing> and <https://docs.replit.com/billing/ai-billing>.
- Manus uses a small daily-refresh allowance to create a return habit without
  replacing paid membership:
  <https://help.manus.im/en/articles/11711111-what-is-the-current-membership-pricing-for-manus>.
- EKS charges for the control plane separately from worker compute and storage:
  <https://aws.amazon.com/eks/pricing/>.
- Current OpenAI model prices and long-context multipliers are sourced from the
  individual model pages, for example
  <https://developers.openai.com/api/docs/models/gpt-5.4> and
  <https://developers.openai.com/api/docs/models/gpt-5.4-mini>.
- Image, transcription, and speech rates are sourced from
  <https://developers.openai.com/api/docs/pricing>,
  <https://developers.openai.com/api/docs/guides/image-generation>, and
  <https://developers.openai.com/api/docs/models/gpt-4o-mini-tts>.
- Brave Search lists web search at $5 per 1,000 calls:
  <https://brave.com/search/api/>. ElevenLabs provider pricing is sourced from
  <https://elevenlabs.io/pricing/api>.
- Current Anthropic prices are sourced from
  <https://platform.claude.com/docs/en/about-claude/pricing>.

## Monthly operating review

1. Export gross cloud and model-provider cost, paid credit grants, consumed
   credits, unused/expired credits, and Stripe net revenue.
2. Calculate contribution margin by plan and by usage SKU.
3. Alert if a plan, pack, developer price or computer no longer covers what it
   costs, promotional grants exceed 10% of paid grants, or one campaign exceeds
   its approved budget.
4. When a price changes, update `rate-card.ts` or `plan-catalog.ts` and then the
   tables here, in `guides/billing.mdx`, `guides/scaling.mdx`,
   `guides/computers.mdx` and `guides/storage.mdx`. A test compares those guides
   with the code. The website and the CLI read the catalog.
5. Change public prices through new Stripe Prices (never mutate historical
   Prices), then update the environment mapping and catalog in one release.
