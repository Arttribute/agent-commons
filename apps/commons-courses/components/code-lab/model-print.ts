import * as T from "three";
import type { Model3D, ModelItem, Triple } from "../../lib/code-lab/model.ts";
import { makeObject, disposeObject } from "./model-objects.ts";
import { worldMatrix } from "../../lib/code-lab/assembly.ts";

export type Solid = {
  vertices: Triple[];
  triangles: Triple[];
  color: string;
  name: string;
};
export type Piece = {
  index: number;
  part: ModelItem;
  solids: Solid[];
  size: Triple;
  material: string;
};
export function material(part: ModelItem) {
  if (part.layer === "equipment" || part.layer === "fixture") return "Hardware";
  if (part.detail === "sole" && part.size[1] <= 3) return "TPU";
  return "PETG";
}
// Nominal gauge from the authored primitive. Detailed holes and local
// constrictions still need inspection in section and in a slicer.
export function nominalGauge(p: ModelItem) {
  const [w, h, d] = p.size;
  if (p.detail === "sleeve")
    return Math.min(2.6, (w === 40 && h > 40 ? d : w) * 0.15, h * 0.15);
  if (p.shape === "tube") return Math.min(h, p.wallMm ?? 0.15 * Math.min(w, d));
  if (p.shape === "ring") return Math.min(0.2 * w, h, 0.2 * d);
  return p.wallMm ?? Math.min(w, h, d);
}
// Use a fresh local mesh so viewport state, attached children and animated
// joints cannot accidentally enter the print files. Numbers in mm, Z up.
export function geometry(
  model: Model3D,
  index: number,
  assembled = false,
): Piece {
  const part = model.items[index];
  const obj = makeObject({
    ...part,
    parent: undefined,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
  });
  const m = new T.Matrix4().makeRotationX(Math.PI / 2);
  if (assembled) m.multiply(worldMatrix(model, index));
  const box = new T.Box3(),
    solids: Solid[] = [];
  const point = new T.Vector3();
  obj.root.updateMatrixWorld(true);
  try {
    obj.root.traverse((mesh) => {
      if (!(mesh instanceof T.Mesh)) return;
      const combined = m.clone().multiply(mesh.matrixWorld);
      const attr = mesh.geometry.getAttribute("position");
      const idx = mesh.geometry.getIndex();
      const points = new Map<string, number>(),
        vertices: Triple[] = [],
        triangles: Triple[] = [];
      const vertex = (i: number) => {
        point
          .fromBufferAttribute(attr, idx ? idx.getX(i) : i)
          .applyMatrix4(combined);
        const xyz = point.toArray().map((v) => +v.toFixed(5)) as Triple;
        const key = xyz.join(","),
          known = points.get(key);
        if (known !== undefined) return known;
        box.expandByPoint(point);
        points.set(key, vertices.length);
        vertices.push(xyz);
        return vertices.length - 1;
      };
      for (let i = 0; i < (idx?.count ?? attr.count); i += 3) {
        const a = vertex(i),
          b = vertex(i + 1),
          c = vertex(i + 2);
        if (a !== b && a !== c && b !== c) triangles.push([a, b, c]);
      }
      if (triangles.length)
        solids.push({
          name: part.name,
          vertices,
          triangles,
          color: "#" + mesh.material.color.getHexString(),
        });
    });
  } finally {
    disposeObject(obj.root);
  }
  const size = box
    .getSize(point)
    .toArray()
    .map((n) => +n.toFixed(4)) as Triple;
  if (!assembled) {
    // Put the broadest face on the plate using only orientation-preserving rotations.
    const thin = size.indexOf(Math.min(...size));
    const low = box.min.toArray();
    for (const s of solids)
      for (const v of s.vertices) {
        const [x, y, z] = v.map((n, i) => +(n - low[i]).toFixed(4));
        if (thin === 0) v.splice(0, 3, y, z, x);
        else if (thin === 1) v.splice(0, 3, z, x, y);
        else v.splice(0, 3, x, y, z);
      }
    if (thin === 0) size.push(size.shift()!);
    if (thin === 1) size.unshift(size.pop()!);
  }
  return { index, part, solids, size, material: material(part) };
}

export type Placement = { piece: Piece; x: number; y: number };
export type Plate = { material: string; rows: Placement[]; width: number };
export function plates(parts: Piece[], width = 256, byColor = false) {
  const list: Plate[] = [];
  const ordered = parts.slice().sort((a, b) => b.size[1] - a.size[1]);
  const padding = 5;
  for (const piece of ordered) {
    if (piece.material === "Hardware" || !piece.solids.length) continue;
    const [w, h, z] = piece.size;
    if (Math.max(w, h) + padding * 2 > width || z > width)
      throw Error(piece.part.name + " exceeds the selected print volume.");
    const stock = piece.material + (byColor ? " " + piece.part.color : "");
    let placed = false;
    for (const sheet of list) {
      if (stock !== sheet.material) continue;
      const slots = [
        padding,
        ...sheet.rows.map(({ y, piece: p }) => y + p.size[1] + padding),
      ];
      for (const y of slots) {
        if (y + h + padding > width) continue;
        const x = Math.max(
          padding,
          ...sheet.rows
            .filter(
              (s) =>
                s.y < y + h + padding && s.y + s.piece.size[1] + padding > y,
            )
            .map((s) => s.x + s.piece.size[0] + padding),
        );
        if (x + w + padding <= width) {
          sheet.rows.push({ x, y, piece });
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
    if (!placed)
      list.push({
        material: stock,
        width,
        rows: [{ x: padding, y: padding, piece }],
      });
  }
  return list;
}
