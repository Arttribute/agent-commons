import {
  bounds,
  center,
  elementSchema,
  freehand,
  isLink,
  resolved,
  sketchSchema,
  round,
  type Element,
  type Sketch,
  type XY,
} from "./sketch.ts";
import { pathPoints } from "./vision.ts";
import { item, modelSchema, type ModelItem, type Model3D } from "./model.ts";
import { attach, worldMatrix } from "./assembly.ts";

const ink = "#20314a";
const palette = ["#20a799", "#f49857", "#5072c4", "#b671a5", "#a1c85d"];
const filled = (s: Element) => (s.fill === "none" ? s.stroke : s.fill);
// Prevent paint covering most of a drawing. Keep deliberate backgrounds
// behind the subject. Check overlap against ink, not the whole viewport.
export function coversInk(before: Sketch, after: Sketch) {
  const strokes = before.filter((e) => isLink(e) || e.kind === "pen");
  const box = bounds(strokes);
  if (!box || strokes.length < 2) return false;
  return after.some((s, i) => {
    if (
      !["ellipse", "box", "note", "diamond"].includes(s.kind) ||
      s.fill === "none" ||
      before.some(
        (n) =>
          n.id === s.id &&
          n.fill === s.fill &&
          n.w === s.w &&
          n.h === s.h &&
          n.x === s.x &&
          n.y === s.y,
      )
    )
      return false;
    const behind = strokes.filter((e) =>
      after.slice(0, i).some((n) => n.id === e.id),
    );
    if (behind.length < 2) return false;
    const dx = Math.max(
      0,
      Math.min(box.x + box.w, s.x + s.w) - Math.max(box.x, s.x),
    );
    const dy = Math.max(
      0,
      Math.min(box.y + box.h, s.y + s.h) - Math.max(box.y, s.y),
    );
    return dx * dy > box.w * box.h * 0.44;
  });
}
function loop(s: Element) {
  if (s.kind !== "pen" || !s.points || s.points.length < 5) return false;
  const [x, y] = s.points[0],
    [a, b] = s.points.at(-1)!;
  return (
    Math.min(s.w, s.h) > 7 &&
    Math.hypot(a - x, b - y) < 0.27 * Math.hypot(s.w, s.h)
  );
}
function poly(s: Element) {
  return pathPoints(s, 22).map(([x, y]) => ({ x, y }));
}
// A local, reversible clean-up when the model returns prose or an obscuring
// operation twice. Reuse the actual pose, paths and IDs, including bindings.
export function refineSketch(source: Sketch) {
  if (!source.length) return source;
  const base = source.filter(
    (s, i) =>
      !(
        s.kind === "ellipse" &&
        s.fill !== "none" &&
        /^body$/i.test(s.text.trim()) &&
        coversInk(source.slice(0, i), source.slice(0, i + 1))
      ),
  );
  const box = bounds(base)!;
  const top = base.find(
    (e) =>
      (loop(e) || e.kind === "ellipse") &&
      center(e).y < box.y + 0.31 * box.h &&
      e.w / e.h > 0.45 &&
      e.w / e.h < 2 &&
      e.h < box.h * 0.55,
  );
  const strokes = base.filter(
    (s) => (s.kind === "line" || s.kind === "pen") && !loop(s),
  );
  const figure =
    top &&
    !top.text &&
    !base.some((e) => e.id === "smile") &&
    strokes.length >= 3 &&
    strokes.some((s) => s.y + s.h > box.y + 0.76 * box.h)
      ? top
      : undefined;
  const out: Sketch = [];
  let serial = 0;
  const add = (
    kind: Element["kind"],
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    stroke = ink,
  ) => {
    let id: string;
    do {
      id = "detail" + ++serial;
    } while (source.some((e) => e.id === id));
    out.push(
      elementSchema.parse({
        kind,
        id,
        x: round(x),
        y: round(y),
        w: Math.max(1, round(w)),
        h: Math.max(1, round(h)),
        fill,
        stroke,
        width: 1.8,
        rough: false,
      }),
    );
  };
  for (const [i, e] of base.entries()) {
    const color = palette[i % palette.length];
    if (e === figure) continue;
    if (e.kind === "pen" && e.points) {
      const path = poly(e);
      if (loop(e)) {
        const ratio = e.w / e.h;
        out.push(
          elementSchema.parse({
            ...e,
            kind: ratio > 0.55 && ratio < 1.75 ? "ellipse" : "box",
            points: undefined,
            rough: false,
            stroke: ink,
            fill: e.fill === "none" ? color : e.fill,
          }),
        );
      } else {
        out.push(
          freehand(e.id, path, {
            ...e,
            rough: false,
            stroke: figure
              ? center(e).y > box.y + box.h * 0.65
                ? ink
                : "#138f89"
              : e.stroke,
            width: Math.min(12, Math.max(figure ? 7 : 3, e.width)),
          }),
        );
      }
    } else
      out.push({
        ...e,
        rough: false,
        width: Math.max(
          e.width,
          figure && e.kind === "line"
            ? Math.min(12, Math.max(4, figure.w * 0.095))
            : 2.4,
        ),
        stroke:
          figure && e.kind === "line"
            ? center(e).y > box.y + box.h * 0.65
              ? ink
              : "#138f89"
            : e.stroke,
        fill:
          !isLink(e) && e.kind !== "text" && e.fill === "none"
            ? "#e5f4ef"
            : e.fill,
      });
  }
  if (figure) {
    const { x, y, w, h } = figure;
    out.push(
      elementSchema.parse({
        ...figure,
        kind: "ellipse",
        points: undefined,
        fill: "#ffcf96",
        stroke: ink,
        width: 2.8,
        rough: false,
      }),
    );
    for (const fx of [0.28, 0.63]) {
      add("ellipse", x + fx * w, y + 0.37 * h, w * 0.095, h * 0.135, ink);
      if (w > 40)
        add(
          "ellipse",
          x + (fx + 0.018) * w,
          y + 0.396 * h,
          w * 0.024,
          h * 0.032,
          "#ffffff",
          "#ffffff",
        );
      add(
        "ellipse",
        x + (fx < 0.5 ? 0.14 : 0.73) * w,
        y + 0.56 * h,
        w * 0.13,
        h * 0.058,
        "#f28e72",
        "#f28e72",
      );
    }
    const mouth = [0.3, 0.4, 0.5, 0.6, 0.7].map((t) => ({
      x: x + w * t,
      y: y + h * (0.74 - 2.25 * (t - 0.5) ** 2),
    }));
    const face = freehand("smile", mouth, {
      stroke: ink,
      width: 2.6,
      rough: false,
    });
    while ([...source, ...out].some((e) => e.id === face.id))
      face.id = "arc" + ++serial;
    out.push(face);
    const ends: XY[] = [];
    for (const s of strokes) {
      const path = poly(s);
      for (const p of [path[0], path.at(-1)!]) {
        if (ends.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < w * 0.22))
          continue;
        const lower = p.y > box.y + box.h * 0.85;
        if (!lower && Math.abs(p.x - center(figure).x) < w * 0.63) continue;
        ends.push(p);
        const r = Math.max(3, Math.min(12, w * 0.114));
        add(
          "ellipse",
          p.x - r * (lower ? 1.52 : 1),
          p.y - r,
          lower ? r * 3 : r * 2,
          r * 2,
          lower ? "#ec7445" : "#ffcf96",
        );
      }
    }
  }
  const result = sketchSchema.safeParse(out);
  return result.success ? result.data : source;
}

function segments(e: Element): XY[] {
  return e.kind === "pen"
    ? poly(e)
    : [
        { x: e.x, y: e.y },
        { x: e.x + e.w, y: e.y + e.h },
      ];
}
// Normalize the drawing in one coordinate system, with Y up in the model.
export function relief(sketch: Sketch, name: string): Model3D {
  const b = bounds(sketch);
  if (!b) throw Error("Draw a shape first.");
  const s = 146 / Math.max(1, b.w, b.h),
    model: ModelItem[] = [];
  // Layer details on the face of the solid underneath. Mount them in that
  // solid's coordinate frame so later movement preserves the composition.
  const plates: {
    x: number;
    y: number;
    w: number;
    h: number;
    front: number;
    i: number;
  }[] = [];
  const mounts: { i: number; parent: number }[] = [];
  function place(part: ModelItem) {
    const [x, y] = part.position,
      [w, h, d] = part.size;
    const surface = plates.findLast(
      (p) =>
        Math.abs(p.x - x) + w * 0.35 <= p.w * 0.51 &&
        Math.abs(p.y - y) + h * 0.35 <= p.h * 0.51 &&
        p.w * p.h > w * h * 1.6,
    );
    if (surface) {
      part.position[2] = Math.min(220, surface.front + d * 0.2);
      mounts.push({ i: model.length, parent: surface.i + 1 });
    }
    if (part.shape === "ball" || part.size[2] !== part.size[1])
      plates.push({
        x,
        y,
        w,
        h,
        front: part.position[2] + d * 0.5,
        i: model.length,
      });
    model.push(part);
  }
  const figure = sketch.some(
    (e) =>
      (loop(e) || e.kind === "ellipse") &&
      center(e).y < b.y + 0.33 * b.h &&
      e.w > b.w * 0.12 &&
      e.h < b.h * 0.52,
  );
  const pivots: { index: number; tip: XY }[] = [];
  const pt = (p: XY) => ({
    x: (p.x - b.x - b.w / 2) * s,
    y: (b.y + b.h - p.y) * s,
  });
  for (const [i, raw] of sketch.entries()) {
    const e = resolved(raw, sketch),
      label = (e.text.trim() || e.kind + " " + (i + 1)).slice(0, 40);
    const tint = filled(e),
      z = Math.min(20, i * 0.22);
    if (isLink(e) || e.kind === "pen") {
      const path = segments(e).map(pt);
      for (let j = 1; j < path.length; j++) {
        const a = path[j - 1],
          c = path[j],
          d = Math.max(1.6, Math.min(9, e.width * s * 1.5)),
          length = Math.hypot(c.x - a.x, c.y - a.y);
        if (length < 0.1) continue;
        const bar = item(
          "round",
          label + "·" + j,
          [(a.x + c.x) / 2, (a.y + c.y) / 2, z],
          [length + d * 0.7, d, d],
          e.stroke,
          undefined,
          [0, 0, (Math.atan2(c.y - a.y, c.x - a.x) * 180) / Math.PI],
        );
        // Upright figures can have separate angled strokes for legs. Use the
        // upper endpoint as their hinge, leaving it editable in the assembly.
        if (
          figure &&
          path.length === 2 &&
          Math.min(a.y, c.y) < 18 &&
          Math.max(a.y, c.y) > 24 &&
          Math.max(a.y, c.y) < 82 &&
          !e.text
        ) {
          const tip = a.y < c.y ? a : c;
          bar.name = (tip.x < 0 ? "Left" : "Right") + " leg ·" + (i + 1);
          bar.pivot = [a.y > c.y ? -length / 2 : length / 2, 0, 0];
          pivots.push({ index: model.length, tip });
        }
        place(bar);
      }
    } else {
      const { x, y } = pt(center(e)),
        w = Math.max(1, e.w * s),
        h = Math.max(1, e.h * s);
      const pivot = pivots.find(
        ({ tip }) => Math.hypot(x - tip.x, y - tip.y) < Math.max(w, h) * 0.52,
      );
      if (pivot) mounts.push({ i: model.length, parent: pivot.index + 1 });
      place(
        item(
          e.kind === "ellipse" ? "ball" : "round",
          label,
          [x, y, z],
          [w, h, Math.max(2, Math.min(38, Math.min(w, h) * 0.52))],
          tint,
          undefined,
          [0, 0, e.kind === "diamond" ? 45 : 0],
        ),
      );
    }
  }
  if (!model.length || model.length > 200)
    throw Error(
      "Select a simpler outline for the 3D workplane (up to 200 pieces).",
    );
  let result = { name: name.slice(0, 50), items: model };
  for (const mount of mounts) {
    const linked = attach(result, mount.i, mount.parent);
    if (modelSchema.safeParse(linked).success) result = linked;
  }
  return modelSchema.parse(result);
}
export function frontSketch(model: Model3D) {
  const visible = model.items
    .map((part, i) => ({ part, transform: worldMatrix(model, i), i }))
    .filter(({ part }) => !part.opened);
  return sketchSchema.parse(
    visible
      .sort((a, b) => a.transform.elements[14] - b.transform.elements[14])
      .map(({ part, transform, i }) => {
        const m = transform.elements,
          [w, h, d] = part.size;
        // A thin bar projects to its own axis. A bounding rectangle would
        // paint over the space between angled limbs and curved strokes.
        if (
          part.shape === "round" &&
          w > h * 1.25 &&
          (h * 3 <= 12 || /·\d+$/.test(part.name))
        ) {
          const dx = m[0] * w * 3,
            dy = -m[1] * w * 3;
          return {
            kind: "line",
            id: "part" + (i + 1),
            x: round(m[12] * 3 - dx / 2),
            y: round(-m[13] * 3 - dy / 2),
            w: round(dx),
            h: round(dy),
            width: Math.max(1, Math.min(12, h * 3)),
            stroke: part.color,
            rough: false,
          };
        }
        const width =
          (Math.abs(m[0]) * w + Math.abs(m[4]) * h + Math.abs(m[8]) * d) * 3;
        const height =
          (Math.abs(m[1]) * w + Math.abs(m[5]) * h + Math.abs(m[9]) * d) * 3;
        return {
          kind: ["ball", "ring", "lens"].includes(part.shape)
            ? "ellipse"
            : "box",
          id: "part" + (i + 1),
          x: round(m[12] * 3 - width / 2),
          y: round(-m[13] * 3 - height / 2),
          w: Math.max(1, round(width)),
          h: Math.max(1, round(height)),
          fill: part.color,
          rough: false,
          stroke: ink,
        };
      }),
  );
}
