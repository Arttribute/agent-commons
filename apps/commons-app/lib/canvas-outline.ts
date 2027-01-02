/** Coordinates are fractions of the artifact, independent of its rendered size. */
export type CanvasPoint = { x: number; y: number };
const MAX_POINTS = 768;
export const NOTE_WIDTH = 320;

/** Prefer the side of the mark with room for the editor. On a phone, put
 * it below or above so lifting a finger doesn't cover what was drawn. */
export function outlineAnchor(
  box: { left: number; top: number; right: number; bottom: number },
  width: number, height: number,
) {
  const gap = 12;
  const top = Math.max(gap, box.top - gap);
  if (width - box.right >= NOTE_WIDTH + 2 * gap) return { x: box.right + gap, y: top };
  if (box.left >= NOTE_WIDTH + 2 * gap) return { x: box.left - NOTE_WIDTH - gap, y: top };
  const x = (box.left + box.right - NOTE_WIDTH) / 2;
  const below = height - box.bottom;
  return { x, y: below >= 132 || below > box.top ? box.bottom + gap : box.top - 132 };
}

export function isOutline(value: unknown): value is CanvasPoint[] {
  return Array.isArray(value) && value.length >= 3 && value.length <= MAX_POINTS &&
    value.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
      p.x >= 0 && p.y >= 0 && p.x <= 1 && p.y <= 1);
}

/** Even-odd fill matches the saved SVG, including concave paths. */
export function insideOutline(points: CanvasPoint[], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if ((a.y > y) !== (b.y > y) && x < a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)) {
      inside = !inside;
    }
  }
  return inside;
}

/** Simplify in display pixels so narrow bends survive even on a wide page. */
function simplify(path: CanvasPoint[], w: number, h: number, tolerance: number) {
  const last = path.length - 1;
  const keep = new Uint8Array(path.length);
  keep[0] = keep[last] = 1;
  const work = [[0, last]];
  while (work.length) {
    const [start, end] = work.pop()!;
    const a = path[start];
    const dx = (path[end].x - a.x) * w;
    const dy = (path[end].y - a.y) * h;
    const len2 = dx * dx + dy * dy;
    let max = tolerance * tolerance;
    let pivot = -1;
    for (let i = start + 1; i < end; i++) {
      const x = (path[i].x - a.x) * w;
      const y = (path[i].y - a.y) * h;
      const t = len2 ? Math.min(1, Math.max(0, (x * dx + y * dy) / len2)) : 0;
      const distance = (x - t * dx) ** 2 + (y - t * dy) ** 2;
      if (distance > max) {
        pivot = i;
        max = distance;
      }
    }
    if (pivot >= 0) {
      keep[pivot] = 1;
      work.push([start, pivot], [pivot, end]);
    }
  }
  return path.filter((_, i) => keep[i]);
}

export function finishOutline(path: CanvasPoint[], w: number, h: number) {
  if (path.length < 3 || !(w > 0 && h > 0)) return null;
  let tolerance = 0.6;
  let points = simplify(path, w, h, tolerance);
  while (points.length > MAX_POINTS) {
    tolerance *= 1.5;
    points = simplify(path, w, h, tolerance);
  }
  points = points.map(({ x, y }) => ({ x: +x.toFixed(6), y: +y.toFixed(6) }));
  const last = points[points.length - 1];
  if (last.x === points[0].x && last.y === points[0].y) points.pop();
  if (!isOutline(points)) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(...xs) - x;
  const height = Math.max(...ys) - y;
  if (width * w < 3 || height * h < 3) return null;
  return { x, y, width, height, points };
}
