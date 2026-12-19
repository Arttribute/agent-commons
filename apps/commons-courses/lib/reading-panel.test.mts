import assert from "node:assert/strict";
import test from "node:test";
import { readingPanelKey, readingPanelSize } from "./reading-panel.ts";

test("the default leaves room for the visual on small laptops", () => {
  assert.deepEqual(readingPanelSize(768), { min: 320, max: 408, width: 353 });
  assert.equal(readingPanelSize(1440).width, 544);
  assert.equal(readingPanelSize(768, Number.NaN).width, 353);
});

test("a saved width is constrained by the current space after the outline", () => {
  assert.equal(readingPanelSize(768, 640).width, 408);
  assert.equal(readingPanelSize(1200, 640).width, 640);
  assert.equal(readingPanelSize(1200, 150).width, 320);
  assert.equal(readingPanelSize(1200, 0).width, 320);
});

test("the keyboard moves the divider in the arrow direction within both bounds", () => {
  assert.equal(readingPanelKey("ArrowLeft", 900, 400), 416);
  assert.equal(readingPanelKey("ArrowRight", 900, 400), 384);
  assert.equal(readingPanelKey("ArrowLeft", 900, 512, 64), 540);
  assert.equal(readingPanelKey("ArrowRight", 900, 350, 64), 320);
  assert.equal(readingPanelKey("Home", 900, 400), 320);
  assert.equal(readingPanelKey("End", 900, 400), 540);
  assert.equal(readingPanelKey("Tab", 900, 400), undefined);
});
