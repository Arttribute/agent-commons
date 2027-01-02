import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishOutline, insideOutline, isOutline } from './canvas-outline.ts';

test('keeps concave corners and excludes content outside the marked shape', () => {
  const points = [[0,0], [.3,0], [.75,0], [.75,.2], [.2,.2], [.2,.9], [0,.9], [0,0]]
    .map(([x, y]) => ({ x, y }));
  const outline = finishOutline(points, 1200, 300);
  assert.deepEqual(outline, {
    x: 0, y: 0, width: .75, height: .9, points: points.filter((_, i) => i !== 1 && i !== 7),
  });
  assert.equal(insideOutline(outline.points, .6, .1), true);
  assert.equal(insideOutline(outline.points, .1, .6), true);
  assert.equal(insideOutline(outline.points, .6, .6), false);
});

test('retains tight bends and bounds long strokes', () => {
  const path = Array.from({ length: 2400 }, (_, i) => ({ x: i / 2400, y: i % 2 ? .1 : .8 }));
  path.push({ x: 1, y: 1 }, { x: 0, y: 1 });
  assert.ok(isOutline(finishOutline(path, 1200, 500).points));
  const corner = [{ x: 0, y: 0 }, { x: .5, y: .002 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
  assert.deepEqual(finishOutline(corner, 300, 1000).points, corner);
});

test('ignores taps, lines, non-finite samples and out-of-bounds data', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 1, y: 1 };
  assert.equal(finishOutline([a], 400, 300), null);
  assert.equal(finishOutline([a, { x: .2, y: .2 }, b], 400, 300), null);
  assert.equal(isOutline([a, b, { x: Infinity, y: 0 }]), false);
  assert.equal(isOutline([a, b, { x: 0, y: 1.5 }]), false);
  assert.equal(isOutline([a, b, null]), false);
  assert.equal(isOutline([a, b, { x: '1', y: 0 }]), false);
});
