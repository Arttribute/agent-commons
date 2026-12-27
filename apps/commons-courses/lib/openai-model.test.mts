import assert from "node:assert/strict";
import { test } from "node:test";
import { openAIModel } from "./openai-model.ts";

test("a stopped model gives way to the next name, then to the default", () => {
  assert.equal(openAIModel("gpt-6-luna", "gpt-4o-mini", undefined), "gpt-6-luna");
  assert.equal(openAIModel("gpt-6-luna", "gpt-4o", "gpt-5.5"), "gpt-5.5");
  assert.equal(openAIModel("gpt-6-luna", "gpt-5.4-mini", "gpt-5.5"), "gpt-5.4-mini");
  assert.equal(openAIModel("gpt-6-luna", "o3-mini"), "gpt-6-luna");
});
