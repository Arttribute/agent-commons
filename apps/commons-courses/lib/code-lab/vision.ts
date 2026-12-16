import { z } from "zod";
import {
  bounds,
  resolved,
  simplifyPath,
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
  ).map(([x, y]) => ({ x: round(x + item.x), y: round(y + item.y) }));
  return simplifyPath(
    points,
    Math.max(1, Math.hypot(item.w, item.h) / 80),
    limit,
  ).map(({ x, y }) => [x, y] as [number, number]);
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
