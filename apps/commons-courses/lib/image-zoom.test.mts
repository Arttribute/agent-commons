import test from "node:test";
import assert from "node:assert/strict";
import { fitImage, gesture, maxImageScale, zoomImage } from "./image-zoom.ts";

const desktop = { width: 1000, height: 700, imageWidth: 2000, imageHeight: 1200 };
const phone = { ...desktop, width: 360, height: 800 };

test("keep the detail under the cursor when zooming in and out", () => {
  const point = { x: 150, y: -42 };
  const zoomed = zoomImage(fitImage, desktop, 2, point);
  assert.deepEqual(zoomed, { scale: 2, x: -150, y: 42 });
  assert.deepEqual(zoomImage(zoomed, desktop, 0.75, point), { scale: 1.5, x: -75, y: 21 });
  assert.deepEqual(zoomImage(zoomed, desktop, 0.1, point), fitImage);
});

test("one finger pans and two fingers zoom around their moving midpoint", () => {
  const start = gesture([{ x: -20, y: 0 }, { x: 60, y: 0 }]);
  const end = gesture([{ x: -90, y: 10 }, { x: 70, y: 10 }]);
  const zoomed = zoomImage(fitImage, desktop, end.distance / start.distance, start.centre, end.centre);
  assert.deepEqual(zoomed, { scale: 2, x: -50, y: 10 });
  const drag = gesture([{ x: 70, y: 10 }]);
  const moved = gesture([{ x: 30, y: 15 }]);
  assert.deepEqual(zoomImage(zoomed, desktop, moved.distance / drag.distance, drag.centre, moved.centre),
    { scale: 2, x: -90, y: 15 });
});

test("allow panning to each edge without dragging the image out of view", () => {
  const far = { x: 10000, y: -10000 };
  assert.deepEqual(zoomImage(fitImage, desktop, 2, fitImage, far), { scale: 2, x: 500, y: -250 });
  assert.deepEqual(zoomImage(fitImage, desktop, 2, far, fitImage), { scale: 2, x: -500, y: 250 });
  const side = zoomImage(fitImage, phone, 2, fitImage, far);
  assert.deepEqual(side, { scale: 2, x: 180, y: 0 });
  const portrait = { ...desktop, imageWidth: 600, imageHeight: 1400 };
  assert.deepEqual(zoomImage(side, portrait, 1), { scale: 2, x: 0, y: 0 });
});

test("bound the zoom level and handle unloaded images and coincident touches", () => {
  assert.equal(zoomImage(fitImage, phone, 100).scale, maxImageScale);
  assert.equal(zoomImage(fitImage, { ...phone, imageWidth: 0 }, 2), fitImage);
  assert.equal(gesture([fitImage, fitImage]).distance, 1);
});
