import { z } from "zod";
import {
  bounds,
  resolved,
  round,
  type Element,
  type Sketch,
} from "./sketch.ts";
import type { Room } from "./project.ts";

// Only stills encoded by the browser, never remote URLs supplied by a user.
const frame = z
  .string()
  .max(490000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/);
export const visualSchema = z
  .object({
    surface: z.string().max(80),
    previewText: z.string().max(900).optional(),
    viewport: z.string().max(180).optional(),
    selection: z.array(z.string().max(80)).max(240).optional(),
    frame: frame.optional(),
    overview: frame.optional(),
    screen: frame.optional(),
  })
  .strict();
export type Visual = z.infer<typeof visualSchema>;
export function canSee(room?: Room) {
  return (
    !room ||
    room.manages ||
    (room.vision !== false && room.settings.tools?.vision !== false)
  );
}
export function canAttach(room?: Room) {
  return (
    canSee(room) &&
    (!room || room.manages || room.settings.tools?.screen === true)
  );
}

// Ramer–Douglas–Peucker with a bounded output, in absolute board units.
export function pathPoints(item: Element, limit = 20) {
  const points = (
    item.points ?? [
      [0, 0],
      [item.w, item.h],
    ]
  ).map(([x, y]) => [round(x + item.x), round(y + item.y)] as [number, number]);
  if (points.length <= 2) return points;
  const keep = new Set([0, points.length - 1]);
  const pending = [[0, points.length - 1]];
  const threshold = Math.max(1, Math.hypot(item.w, item.h) / 80);
  while (pending.length && keep.size < limit) {
    const [a, b] = pending.shift()!;
    const [x, y] = points[a],
      dx = points[b][0] - x,
      dy = points[b][1] - y;
    let best = threshold,
      split = -1;
    for (let j = a + 1; j < b; j++) {
      const u = points[j][0] - x,
        v = points[j][1] - y;
      const t = Math.max(
        0,
        Math.min(1, (u * dx + v * dy) / (dx * dx + dy * dy || 1)),
      );
      const d = Math.hypot(u - t * dx, v - t * dy);
      if (d > best) {
        best = d;
        split = j;
      }
    }
    if (split > 0) {
      keep.add(split);
      pending.push([a, split], [split, b]);
    }
  }
  return points.filter((_, i) => keep.has(i));
}
export function describeSketch(items?: Sketch) {
  if (!items?.length) return;
  return {
    bounds: bounds(items),
    axes: "absolute board units, x right and y down, ordered back to front",
    objects: items.map((e) => {
      const { id, kind, text, x, y, w, h, stroke, fill, from, to, width } =
        resolved(e, items);
      return {
        id,
        kind,
        x,
        y,
        w,
        h,
        stroke,
        fill,
        width,
        from,
        to,
        text: text?.slice(0, 230) || undefined,
        absolutePath: e.points
          ? pathPoints(e, items.length > 60 ? 6 : 20)
          : undefined,
      };
    }),
  };
}
