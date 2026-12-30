import assert from "node:assert/strict";
import test from "node:test";
import { byPageCost, creditLabel, modelCost, pricingGuide } from "./studio-pricing.ts";

test("Studio compares a page summary using the quoted credits, independent of developer prices", () => {
  const option = { studioCredits: { credits: 8 }, inputPricePer1kTokens: 0.0088, outputPricePer1kTokens: 0.044 };
  assert.equal(modelCost(option), "About 8 credits to summarize a page");
  assert.equal(modelCost(option, true), "8 credits");
  assert.equal(modelCost({ inputPricePer1kTokens: 0.0088 }), "Estimate unavailable");
  assert.equal(creditLabel(1), "1 credit");
  assert.equal(creditLabel(0), "0 credits");
  assert.equal(creditLabel(15500), "15,500 credits");
  assert.equal(creditLabel(undefined), "—");
});

test("cost order includes free first and keeps personal keys and local models separate", () => {
  const options = [{ access: "own_key" }, { studioCredits: { credits: 32 } }, { tier: "free" },
    { access: "self_hosted" }, { studioCredits: { credits: 1 } }];
  assert.deepEqual(options.sort(byPageCost).map((model) => modelCost(model, true)),
    ["Free", "1 credit", "32 credits", "Own key", "On device"]);
});

test("Learn more points at the matching model’s Studio explanation, including nested names", () => {
  assert.equal(pricingGuide("gpt-6.2-sol"), "/models/gpt-6.2-sol#studio-credits");
  assert.equal(pricingGuide("maker/model name"), "/models/maker/model%20name#studio-credits");
});
