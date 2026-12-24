import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { publish, preview, retire, report } from "./distribution-offer.mjs";
const { Client } = createRequire(
  new URL("../../apps/commons-api/package.json", import.meta.url),
)("pg");
const offer = {
  format: "commons-activities-v1",
  project_id: "prj_channel",
  publisher: "commonlab",
  content_id: "light",
  revision: "v1",
  title: "Robot sensors",
  description: "Which sensor detects light?",
  min_age: 7,
  currency: "KES",
  price_minor: 101,
  publisher_bps: 7500,
  terms_ref: "test-only",
  approved_at: "2020-01-01T00:00:00Z",
  expires_at: "2099-02-01T00:00:00Z",
  content: {
    steps: [
      {
        prompt: "What measures light?",
        choices: ["A light sensor", "A wheel"],
        correct: 0,
        explanation: "A light sensor can notice brightness.",
      },
    ],
  },
};
test("publisher snapshot is data only with valid economics and solvable activities", () => {
  assert.equal(preview(offer).publisher_minor, 75);
  assert.equal(preview(offer).channel_minor, 26);
  for (const change of [
    { title: "<a>unsafe" },
    { content: { steps: [] } },
    { publisher_bps: 10001 },
    { price_minor: -1 },
    { content: { steps: [{ ...offer.content.steps[0], correct: 2 }] } },
    { expires_at: offer.approved_at },
    { script: "run" },
  ]) {
    assert.throws(() => preview({ ...offer, ...change }));
  }
  const game = (goal) => ({
    ...offer,
    publisher: "common-arcade",
    content: {
      steps: [
        {
          prompt: "Move down.",
          explanation: "One row.",
          grid: { start: 3, goal, rocks: [], limit: 1 },
        },
      ],
    },
  });
  assert.equal(preview(game(7)).steps, 1);
  assert.throws(() => preview(game(4)));
});
const url = process.env.DISTRIBUTION_TEST_DB;
test(
  "immutable channel snapshots, settlement replay, reversal and scoped retirement",
  { skip: !url },
  async () => {
    assert(["127.0.0.1", "localhost"].includes(new URL(url).hostname));
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      await db.query("begin");
      const schema = "channel_" + randomUUID().replaceAll("-", "");
      await db.query(`create schema ${schema}`);
      await db.query(`set local search_path=${schema}`);
      await db.query(
        await readFile(
          new URL(
            "../../apps/commons-api/migrations/versioned/052_distribution.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const { id, created } = await publish(db, offer);
      assert(created);
      assert.deepEqual(await publish(db, offer), { id, created: false });
      await assert.rejects(publish(db, { ...offer, price_minor: 100 }));
      const subject = randomUUID();
      const settle = () =>
        db.query(
          "select distribution_settle($1,$2,$3,'checkout:test-1','KES',101) as id",
          [offer.project_id, id, subject],
        );
      const grant = (await settle()).rows[0].id;
      assert.equal((await settle()).rows[0].id, grant);
      const [row] = await report(db, offer.project_id);
      assert.deepEqual(
        [row.grants, row.gross_minor, row.publisher_minor, row.channel_minor],
        ["1", "101", "75", "26"],
      );
      assert(!JSON.stringify(row).includes(subject));
      assert.deepEqual(await report(db, "prj_other"), []);
      assert.equal((await retire(db, "prj_other", id)).retired, 0);
      await db.query(
        "update distribution_grant set refunded_at=now() where id=$1",
        [grant],
      );
      assert.equal((await retire(db, offer.project_id, id)).retired, 1);
      await assert.rejects(publish(db, offer));
      const [reversed] = await report(db, offer.project_id);
      assert.deepEqual(
        [
          reversed.grants,
          reversed.reversals,
          reversed.gross_minor,
          reversed.reversed_minor,
        ],
        ["0", "1", "0", "101"],
      );
    } finally {
      await db.query("rollback");
      await db.end();
    }
  },
);
