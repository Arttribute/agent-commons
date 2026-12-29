import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkoutMerchant,
  storedMerchant,
  paystackKey,
} from "./paystack-routing.ts";

test("only the two original camp cohorts keep the previous KES account", () => {
  const camp = "6af5af81657155841efd3bd9";
  for (const date of ["dec-09-11-2026", "dec-17-18-2026"]) {
    assert.equal(checkoutMerchant("kes", camp, date), "legacy");
    assert.equal(checkoutMerchant("KES", "another-course", date), "vokali");
  }
  assert.equal(checkoutMerchant("KES", camp, "jan-2027"), "vokali");
  assert.equal(checkoutMerchant("kes", camp), "vokali");
  assert.equal(checkoutMerchant("KES", "another-course"), "vokali");
  assert.equal(checkoutMerchant("USD", "another-course"), "legacy");
});

test("historical references retain their original merchant and KES never falls back", () => {
  assert.equal(storedMerchant(undefined), "legacy");
  assert.equal(storedMerchant("vokali"), "vokali");
  assert.throws(() => storedMerchant("wrong"));
  const previous = process.env;
  try {
    process.env = {
      NODE_ENV: "test",
      VERCEL_ENV: "production",
      PAYSTACK_SECRET_KEY: "sk_live_original",
    };
    assert.throws(() => paystackKey("vokali"));
    process.env.PAYSTACK_VOKALI_SECRET_KEY = "sk_live_original";
    assert.throws(() => paystackKey("vokali"));
    process.env.PAYSTACK_VOKALI_SECRET_KEY = "sk_test_other";
    assert.throws(() => paystackKey("vokali"));
    process.env.PAYSTACK_VOKALI_SECRET_KEY = "sk_live_company";
    assert.equal(paystackKey("vokali"), "sk_live_company");
    assert.equal(paystackKey("legacy"), "sk_live_original");
  } finally {
    process.env = previous;
  }
});
