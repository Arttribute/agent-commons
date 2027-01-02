import * as T from "three";
import type { ModelItem, Triple } from "../../lib/code-lab/model.ts";

const turn = Math.PI / 2,
  steel = "#bbcad6",
  black = "#172335",
  gold = "#edb455";
function rounded<S extends T.Path>(shape: S, w: number, h: number, r: number) {
  const x = w / 2,
    y = h / 2;
  r = Math.max(0.0001, Math.min(r, x * 0.98, y * 0.98));
  shape.moveTo(x - r, -y);
  shape.absarc(x - r, -y + r, r, -turn, 0, false);
  shape.absarc(x - r, y - r, r, 0, turn, false);
  shape.absarc(-x + r, y - r, r, turn, 2 * turn, false);
  shape.absarc(-x + r, -y + r, r, 2 * turn, 3 * turn, false);
  shape.closePath();
  return shape;
}
function opening(shape: T.Shape, x: number, y: number, r: number) {
  const p = new T.Path();
  p.absarc(x, y, r, 0, Math.PI * 2, true);
  shape.holes.push(p);
}
// Single solids with through openings. Dimensions follow the part, including
// after resizing. Purchased modules use separate visual envelopes.
function solid(p: ModelItem) {
  const [w, h, d] = p.size,
    form = p.detail;
  const axis =
    form === "sole"
      ? "y"
      : form === "sleeve" && w === 40 && h > 40
        ? "x"
        : form === "strut" && w < d
          ? "x"
          : "z";
  const a = axis === "x" ? d : w,
    b = axis === "y" ? d : h,
    t = axis === "y" ? h : axis === "x" ? w : d;
  const r = Math.min(p.bevel ?? 4, Math.min(a, b) * 0.45);
  const path = rounded(
    new T.Shape(),
    a,
    b,
    form === "strut" ? Math.min(a, b) * 0.45 : r,
  );
  if (form === "sleeve") {
    const wall = Math.min(2.6, a * 0.15, b * 0.15);
    path.holes.push(
      rounded(
        new T.Path(),
        a - 2 * wall,
        b - 2 * wall,
        Math.max(0.4, r - wall),
      ),
    );
  } else if (form === "mask") {
    opening(path, 0, (20 * b) / 84, 7.7 * Math.min(a / 100, b / 84));
    for (const x of [-13, 13])
      opening(
        path,
        (x * a) / 100,
        (-12 * b) / 84,
        8.6 * Math.min(a / 100, b / 84),
      );
  } else if (form === "strut") {
    const span = Math.min(a * 0.45, b * 0.27);
    for (const s of [-1, 1])
      opening(path, 0, s * (b / 2 - span), Math.min(a * 0.09, b * 0.07, 1.7));
  } else if (form === "plate" && Math.min(a, b) > 18) {
    const pad = Math.max(4.5, r * 0.56);
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        opening(path, x * (a / 2 - pad), y * (b / 2 - pad), 1.65);
  }
  const geo = new T.ExtrudeGeometry(path, {
    depth: t,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.translate(0, 0, -t / 2);
  if (axis === "y") geo.rotateX(-turn);
  if (axis === "x") geo.rotateY(turn);
  return geo;
}
export function addDetail(
  p: ModelItem,
  mesh: (
    geometry: T.BufferGeometry,
    color: string,
    pos?: Triple,
    metal?: number,
  ) => T.Mesh,
  block: (
    pos: Triple,
    size: Triple,
    tint: string,
    r?: number,
    metal?: number,
  ) => T.Mesh,
) {
  const [w, h, d] = p.size,
    c = p.color,
    f = p.detail;
  if (!f || p.shape !== "round") return false;
  const disk = (
    at: Triple,
    r: number,
    t: number,
    color: string,
    axis = "z",
    n = 28,
  ) => {
    const o = mesh(
      new T.CylinderGeometry(r, r, t, n),
      color,
      at,
      color === steel ? 0.46 : 0.16,
    );
    if (axis === "x") o.rotation.z = turn;
    if (axis === "z") o.rotation.x = turn;
    return o;
  };
  if (["plate", "mask", "strut", "sleeve", "sole"].includes(f)) {
    mesh(solid(p), c);
    return true;
  }
  if (f === "hub") {
    const a = w < h && w < d ? "x" : h < d ? "y" : "z",
      r = Math.min(...p.size.filter((_, i) => i !== "xyz".indexOf(a))) / 2,
      t = Math.min(w, h, d);
    const pt = (x: number, y: number, z: number): Triple =>
      a === "x" ? [z, x, y] : a === "y" ? [x, z, y] : [x, y, z];
    disk([0, 0, 0], r, 0.64 * t, c, a);
    for (const sign of [-1, 1]) {
      disk(pt(0, 0, sign * t * 0.4), r * 0.27, 0.2 * t, steel, a);
      for (let j = 0; j < 4; j++) {
        const x = r * Math.cos(j * turn + 0.785) * 0.67,
          y = r * Math.sin(j * turn + 0.785) * 0.67;
        disk(pt(x, y, sign * t * 0.39), r * 0.19, 0.2 * t, steel, a, 12);
        disk(pt(x, y, sign * t * 0.5), r * 0.08, 0.03 * t, black, a, 6);
      }
    }
    return true;
  }
  if (f === "grip") {
    block([0, 0, 0], p.size, c, 3);
    return true;
  }
  if (f === "range") {
    block([0, 0, -d * 0.43], [w, h, d * 0.14], c, 0.4);
    for (const s of [-1, 1]) {
      disk([s * w * 0.289, 0, d * 0.05], h * 0.39, d * 0.88, steel);
      disk([s * w * 0.289, 0, d * 0.49], h * 0.31, d * 0.02, black);
      disk([s * w * 0.289, 0, d * 0.5], h * 0.25, d * 0.012, "#4d5a6e");
    }
    return true;
  }
  if (f === "optic") {
    block([0, 0, -d * 0.4], [w, h, d * 0.2], c, 0.4);
    block([0, 0, -d * 0.08], [w * 0.56, h * 0.57, d * 0.47], black, 1);
    disk([0, 0, d * 0.28], w * 0.25, d * 0.44, black);
    disk([0, 0, d * 0.48], w * 0.17, d * 0.06, "#294266");
    disk([-w * 0.05, h * 0.05, d * 0.512], w * 0.046, d * 0.02, "#9ddffc");
    return true;
  }
  if (f === "battery") {
    block([0, 0, 0], p.size, c, 3);
    for (const s of [-1, 1])
      block([s * w * 0.3, 0, 0], [w * 0.12, h + 0.5, d + 0.5], black, 2);
    return true;
  }
  if (f === "pcb" || f === "processor") {
    block([0, 0, d * 0.32], [w, h, d * 0.12], c, 1);
    block([-w * 0.12, 0, 0], [w * 0.31, h * 0.49, d * 0.58], black, 0.6);
    for (let j = 0; j < 7; j++)
      block(
        [w * (j / 10 - 0.38), h * 0.4, d * 0.04],
        [w * 0.048, h * 0.09, d * 0.48],
        gold,
        0.03,
      );
    for (const sign of [-1, 1])
      block(
        [w * 0.35, sign * h * 0.205, -d * 0.097],
        [w * 0.258, h * 0.32, d * 0.79],
        steel,
        0.4,
      );
    if (f === "processor") {
      disk([-w * 0.14, -1, -d * 0.31], h * 0.23, d * 0.27, "#445164");
      disk([-w * 0.14, -1, -d * 0.45], h * 0.17, d * 0.05, black);
      for (let j = 0; j < 5; j++)
        block(
          [w * (-0.41 + j * 0.15), h * -0.42, d * 0.045],
          [w * 0.084, h * 0.13, d * 0.38],
          black,
          0.1,
        );
    }
    return true;
  }
  block([0, 0, 0], p.size, c, 2);
  for (const s of [-1, 1])
    block([0, s * h * 0.32, 0], [w + 0.2, 1, d + 0.2], "#465365", 0.4);
  return true;
}
