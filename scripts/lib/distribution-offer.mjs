// Operator-side validation. The format is data only. A channel renders each
// known activity with its own components, never publisher-supplied code.
import { createRequire } from "node:module";
const requireApi = createRequire(
  new URL("../../apps/commons-api/package.json", import.meta.url),
);
const { z } = requireApi("zod");

const plain = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (text) =>
        !/[<>\u0000-\u001f\u007f]|(?:https?|data|javascript):/i.test(text),
      "Use plain text without links or markup",
    );
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/);
const step = { prompt: plain(600), explanation: plain(400) };
const question = z
  .object({
    ...step,
    choices: z.array(plain(100)).min(2).max(4),
    correct: z.number().int().nonnegative(),
  })
  .strict()
  .refine(
    (q) =>
      q.correct < q.choices.length &&
      new Set(q.choices).size === q.choices.length,
  );

const cell = z.number().int().min(0).max(15);
function reachable({ start, goal, rocks, limit }) {
  if (
    start === goal ||
    rocks.includes(start) ||
    rocks.includes(goal) ||
    new Set(rocks).size !== rocks.length
  )
    return false;
  const seen = new Set([start]);
  for (let i = 0; i < limit; i++) {
    for (const at of [...seen]) {
      for (const next of [at - 4, at + 4, at - 1, at + 1]) {
        if (next < 0 || next > 15 || rocks.includes(next)) continue;
        if (
          Math.abs(next - at) === 1 &&
          Math.floor(at / 4) !== Math.floor(next / 4)
        )
          continue;
        if (next === goal) return true;
        seen.add(next);
      }
    }
  }
  return false;
}
const program = z
  .object({
    ...step,
    grid: z
      .object({
        start: cell,
        goal: cell,
        rocks: z.array(cell).max(12),
        limit: z.number().int().min(1).max(16),
      })
      .strict()
      .refine(reachable, "Unreachable goal"),
  })
  .strict();

export const project = id;
export const offerId = z.string().uuid();
export const snapshot = z
  .object({
    format: z.literal("commons-activities-v1"),
    project_id: project,
    publisher: z.enum(["commonlab", "common-arcade"]),
    content_id: id,
    revision: id,
    title: plain(120),
    description: plain(600),
    min_age: z.number().int().min(0).max(18),
    currency: z.string().regex(/^[A-Z]{3}$/),
    price_minor: z.number().int().min(0).max(2147483647),
    publisher_bps: z.number().int().min(0).max(10000),
    terms_ref: plain(500),
    approved_at: z.string().datetime(),
    expires_at: z.string().datetime(),
    content: z
      .object({
        steps: z
          .array(z.union([question, program]))
          .min(1)
          .max(100),
      })
      .strict(),
  })
  .strict()
  .refine(
    (s) => Date.parse(s.approved_at) < Date.parse(s.expires_at),
    "Invalid availability window",
  );

export function preview(input) {
  const s = snapshot.parse(input);
  const publisher = Math.floor((s.price_minor * s.publisher_bps) / 10000);
  const { content, ...metadata } = s;
  return {
    ...metadata,
    steps: content.steps.length,
    publisher_minor: publisher,
    channel_minor: s.price_minor - publisher,
  };
}

// Exact retries return the same ID. An existing revision must never acquire
// different rights, price, content or dates. A revoked revision stays revoked.
export async function publish(db, input) {
  const s = snapshot.parse(input);
  const keys = [s.project_id, s.publisher, s.content_id, s.revision];
  const values = [
    ...keys,
    s.title,
    s.description,
    s.min_age,
    s.currency,
    s.price_minor,
    s.publisher_bps,
    s.terms_ref,
    s.approved_at,
    s.expires_at,
    JSON.stringify(s.content),
  ];
  const inserted = await db.query(
    `insert into distribution_offer (project_id,publisher,content_id,revision,title,description,min_age,
       currency,price_minor,publisher_bps,terms_ref,approved_at,expires_at,content)
     select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14 where $13::timestamptz > now()
     on conflict(project_id,publisher,content_id,revision) do nothing returning id`,
    values,
  );
  if (inserted.rows.length) return { id: inserted.rows[0].id, created: true };
  const current = await db.query(
    `select id from distribution_offer where project_id=$1 and publisher=$2 and content_id=$3 and revision=$4
     and title=$5 and description=$6 and min_age=$7 and currency=$8 and price_minor=$9 and publisher_bps=$10
     and terms_ref=$11 and approved_at=$12 and expires_at=$13 and content=$14::jsonb
     and revoked_at is null and expires_at>now()`,
    values,
  );
  if (!current.rows.length)
    throw Error("Offer expired, revoked or changed. Review a new revision.");
  return { id: current.rows[0].id, created: false };
}

export async function retire(db, channel, offer) {
  const result = await db.query(
    "update distribution_offer set revoked_at=now() where project_id=$1 and id=$2 and revoked_at is null returning id",
    [project.parse(channel), offerId.parse(offer)],
  );
  return { retired: result.rows.length };
}

// Keep distinct currencies, channel contracts and revisions separate. Report
// reversals even on revoked or expired offers. No subject or receipt leaves SQL.
export async function report(db, channel) {
  const result = await db.query(
    `select o.id,o.publisher,o.content_id,o.revision,o.currency,o.terms_ref,o.revoked_at,o.expires_at,
       count(g.id) filter(where g.refunded_at is null) as grants,
       count(g.id) filter(where g.refunded_at is not null) as reversals,
       coalesce(sum(g.paid_minor) filter(where g.refunded_at is null),0) as gross_minor,
       coalesce(sum(g.publisher_minor) filter(where g.refunded_at is null),0) as publisher_minor,
       coalesce(sum(g.channel_minor) filter(where g.refunded_at is null),0) as channel_minor,
       coalesce(sum(g.paid_minor) filter(where g.refunded_at is not null),0) as reversed_minor
     from distribution_offer o left join distribution_grant g on g.offer_id=o.id
     where o.project_id=$1 group by o.id order by o.publisher,o.content_id,o.revision`,
    [project.parse(channel)],
  );
  return result.rows;
}
