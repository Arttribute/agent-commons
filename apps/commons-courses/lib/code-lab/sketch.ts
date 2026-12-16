import { z } from "zod";

export const kinds = [
  "box",
  "diamond",
  "ellipse",
  "note",
  "text",
  "line",
  "arrow",
  "pen",
] as const;
export type SketchKind = (typeof kinds)[number];
export type XY = { x: number; y: number };
export const maxElements = 240;
const maxStrokePoints = 1600;
const id = z.string().regex(/^[a-zA-Z][\w-]{0,47}$/);
const coordinate = z.number().finite().min(-100000).max(100000);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
export const elementSchema = z
  .object({
    id,
    kind: z.enum(kinds),
    x: coordinate,
    y: coordinate,
    w: coordinate,
    h: coordinate,
    text: z.string().max(700).default(""),
    stroke: color.default("#243344"),
    fill: z.union([color, z.literal("none")]).default("none"),
    width: z.number().min(1).max(12).default(2),
    font: z.number().min(10).max(64).default(18),
    dashed: z.boolean().default(false),
    rough: z.boolean().default(true),
    from: id.nullable().optional(),
    to: id.nullable().optional(),
    points: z
      .array(z.tuple([coordinate, coordinate]))
      .min(2)
      .max(maxStrokePoints)
      .optional(),
  })
  .strict();
export type Element = z.infer<typeof elementSchema>;
export const isLink = (e: Element) => e.kind === "arrow" || e.kind === "line";
export const canConnect = (e: Element) => !isLink(e) && e.kind !== "pen";
export const sketchSchema = z
  .array(elementSchema)
  .max(maxElements)
  .refine((items) => {
    const nodes = new Set(items.filter(canConnect).map((e) => e.id));
    if (new Set(items.map((e) => e.id)).size !== items.length) return false;
    let points = 0;
    for (const e of items) {
      if ((e.kind === "pen") !== Boolean(e.points)) return false;
      points += e.points?.length ?? 0;
      if (isLink(e)) {
        if (e.from && (!nodes.has(e.from) || e.from === e.to)) return false;
        if (e.to && !nodes.has(e.to)) return false;
      } else if (e.from || e.to || e.w < 1 || e.h < 1) return false;
    }
    return points <= 9000 && JSON.stringify(items).length <= 128000;
  }, "Check the shape sizes, connectors and drawing limit.");
export type Sketch = z.infer<typeof sketchSchema>;
export function nextId(items: Sketch) {
  const ids = new Set(items.map((e) => e.id));
  let i = items.length + 1;
  while (ids.has("s" + i)) i++;
  return "s" + i;
}
export const center = (e: Element) => ({ x: e.x + e.w / 2, y: e.y + e.h / 2 });
export const round = (n: number) => Math.round(n * 10) / 10;

export function edge(shape: Element, target: XY): XY {
  const c = center(shape),
    dx = target.x - c.x,
    dy = target.y - c.y;
  const u = Math.abs((2 * dx) / shape.w),
    v = Math.abs((2 * dy) / shape.h);
  const scale =
    shape.kind === "ellipse"
      ? Math.hypot(u, v)
      : shape.kind === "diamond"
        ? u + v
        : Math.max(u, v);
  if (!scale) return { x: c.x + shape.w / 2, y: c.y };
  return { x: round(c.x + dx / scale), y: round(c.y + dy / scale) };
}
// Connected endpoints are calculated from the live outlines, even during a drag.
export function resolved(e: Element, items: Sketch): Element {
  if (!isLink(e)) return e;
  const a = items.find((n) => n.id === e.from),
    b = items.find((n) => n.id === e.to);
  const start = a ? center(a) : { x: e.x, y: e.y },
    end = b ? center(b) : { x: e.x + e.w, y: e.y + e.h };
  const p = a ? edge(a, end) : start,
    q = b ? edge(b, start) : end;
  return { ...e, ...p, w: round(q.x - p.x), h: round(q.y - p.y) };
}
export function bounds(items: Sketch, ids?: Set<string>) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const item of items) {
    if (ids && !ids.has(item.id)) continue;
    const e = resolved(item, items);
    x = Math.min(x, e.x, e.x + e.w);
    y = Math.min(y, e.y, e.y + e.h);
    right = Math.max(right, e.x, e.x + e.w);
    bottom = Math.max(bottom, e.y, e.y + e.h);
  }
  return Number.isFinite(x)
    ? { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) }
    : null;
}
export function removeItems(items: Sketch, ids: Set<string>): Sketch {
  return items
    .filter((e) => !ids.has(e.id))
    .map((e) => {
      if (!(e.from && ids.has(e.from)) && !(e.to && ids.has(e.to))) return e;
      return {
        ...resolved(e, items),
        from: e.from && ids.has(e.from) ? null : e.from,
        to: e.to && ids.has(e.to) ? null : e.to,
      };
    });
}
export function duplicateItems(items: Sketch, ids: Set<string>) {
  const map = new Map<string, string>(),
    result = items.slice();
  const chosen = items.filter((e) => ids.has(e.id));
  for (const e of chosen) {
    const id = nextId(result);
    map.set(e.id, id);
    const copy = resolved(e, items);
    result.push({ ...copy, id, x: copy.x + 24, y: copy.y + 24 });
  }
  for (const e of result.slice(items.length)) {
    if (e.from) e.from = map.get(e.from) ?? null;
    if (e.to) e.to = map.get(e.to) ?? null;
  }
  return result;
}
export function moveItems(
  items: Sketch,
  ids: Set<string>,
  dx: number,
  dy: number,
): Sketch {
  return items.map((e) => {
    if (!ids.has(e.id)) return e;
    if (!isLink(e)) return { ...e, x: round(e.x + dx), y: round(e.y + dy) };
    const r = resolved(e, items);
    const x = r.x + (r.from ? 0 : dx),
      y = r.y + (r.from ? 0 : dy);
    return {
      ...r,
      x: round(x),
      y: round(y),
      w: round(r.x + r.w + (r.to ? 0 : dx) - x),
      h: round(r.y + r.h + (r.to ? 0 : dy) - y),
    };
  });
}
// Keep the same corners when reducing a path for storage or for the copilot.
export function simplifyPath(
  points: XY[],
  threshold: number,
  limit = points.length,
) {
  if (points.length <= 2) return points;
  const keep = new Set([0, points.length - 1]);
  const pending = [[0, points.length - 1]];
  while (pending.length && keep.size < limit) {
    const [a, b] = pending.shift()!;
    const { x, y } = points[a],
      dx = points[b].x - x,
      dy = points[b].y - y;
    let best = threshold,
      split = -1;
    for (let j = a + 1; j < b; j++) {
      const u = points[j].x - x,
        v = points[j].y - y;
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

// Coalesced pen samples can arrive faster than the display refreshes.
// Reduce dense paths in screen units, always retaining the latest endpoint.
export function pencilPath(points: XY[], scale: number) {
  if (points.length === 1) return [points[0], points[0]];
  if (points.length <= 24) return points;
  const path = simplifyPath(points, 0.45 / scale);
  if (path.length <= maxStrokePoints) return path;
  return Array.from(
    { length: maxStrokePoints },
    (_, i) => path[Math.round((i * (path.length - 1)) / (maxStrokePoints - 1))],
  );
}

// Sample inside the eraser diameter so a quick swipe cannot jump a thin stroke.
export function sweepEraser(
  from: XY,
  to: XY,
  hit: (x: number, y: number) => void,
) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const steps = Math.ceil(Math.hypot(dx, dy) / 4);
  for (let i = 1; i <= steps; i++)
    hit(from.x + (dx * i) / steps, from.y + (dy * i) / steps);
}
export function freehand(
  id: string,
  points: XY[],
  style: Partial<Element>,
): Element {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return elementSchema.parse({
    ...style,
    kind: "pen",
    id,
    x,
    y,
    w: Math.max(1, Math.max(...xs) - x),
    h: Math.max(1, Math.max(...ys) - y),
    points: points.map((p) => [round(p.x - x), round(p.y - y)]),
  });
}
export function resizeItem(
  e: Element,
  x: number,
  y: number,
  w: number,
  h: number,
): Element {
  const points = e.points?.map(([a, b]): [number, number] => [
    round((a * w) / e.w),
    round((b * h) / e.h),
  ]);
  return { ...e, x, y, w, h, ...(points ? { points } : {}) };
}

export const sketchEdits = z
  .array(
    z.discriminatedUnion("op", [
      z.object({ op: z.literal("add"), item: elementSchema }).strict(),
      z
        .object({
          op: z.literal("edit"),
          id,
          patch: elementSchema.omit({ id: true }).partial(),
        })
        .strict(),
      z
        .object({ op: z.enum(["delete", "duplicate", "front", "back"]), id })
        .strict(),
    ]),
  )
  .min(1)
  .max(36);
export function editSketch(
  base: Sketch,
  edits: z.infer<typeof sketchEdits>,
): Sketch | undefined {
  let items = base;
  for (const command of edits) {
    if (command.op === "add") {
      items = [...items, command.item];
    } else {
      const e = items.find((e) => e.id === command.id);
      if (!e) return;
      const ids = new Set([command.id]);
      switch (command.op) {
        case "edit": {
          const patch = command.patch;
          const newItem = { ...e, ...patch };
          const scaled =
            e.points && !patch.points
              ? resizeItem(e, newItem.x, newItem.y, newItem.w, newItem.h)
              : e;
          items = items.map((n) => (n === e ? { ...scaled, ...patch } : n));
          break;
        }
        case "duplicate":
          items = duplicateItems(items, ids);
          break;
        case "delete":
          items = removeItems(items, ids);
          break;
        case "front":
          items = [...items.filter((n) => n !== e), e];
          break;
        case "back":
          items = [e, ...items.filter((n) => n !== e)];
          break;
      }
    }
    if (
      items.length > maxElements ||
      new Set(items.map((n) => n.id)).size !== items.length
    )
      return;
  }
  const parsed = sketchSchema.safeParse(items);
  return parsed.success ? parsed.data : undefined;
}
