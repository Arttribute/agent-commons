import * as T from "three";
import { makeObject, disposeObject } from "./model-objects";
import { remoteParts } from "./flight-dynamics";
import type { Model3D } from "../../lib/code-lab/model";
import { cells, nx, ny, nz, sliceSize } from "./tunnel-grid";

// Work in grid units with X along the flow. The aircraft nose (+Z in
// Studio) points upstream, with a positive incidence rotating it up.
export function tunnelModel(model: Model3D, angle: number) {
  const skip = remoteParts(model);
  const root = new T.Group();
  const parts = model.items.map((part, i) =>
    skip.has(i) || part.opened ? undefined : makeObject(part),
  );
  parts.forEach((p) => {
    if (p)
      (p.part.parent ? (parts[p.part.parent - 1]?.body ?? root) : root).add(
        p.root,
      );
  });
  root.rotation.set(0, -Math.PI / 2, (-angle * Math.PI) / 180, "ZYX");
  const bounds = new T.Box3().setFromObject(root, true);
  if (bounds.isEmpty()) {
    disposeObject(root);
    throw Error("No closed part to test.");
  }
  const size = bounds.getSize(new T.Vector3());
  const scale = Math.min(36 / size.x, 13 / size.y, 30 / size.z);
  root.scale.setScalar(scale);
  root.position
    .set(32, ny * 0.5 - 0.5, nz * 0.5 - 0.5)
    .addScaledVector(bounds.getCenter(new T.Vector3()), -scale);
  root.updateMatrixWorld(true);
  const mask = new Uint8Array(cells);
  const a = new T.Vector3(),
    ab = new T.Vector3(),
    ac = new T.Vector3(),
    p = new T.Vector3();
  // Conservative surface sampling preserves thin wings and plates.
  root.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return;
    const { index } = mesh.geometry,
      positions = mesh.geometry.getAttribute("position");
    function vertex(i: number, v: T.Vector3) {
      return v
        .fromBufferAttribute(positions, index ? index.getX(i) : i)
        .applyMatrix4(mesh.matrixWorld);
    }
    for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
      vertex(i, a);
      vertex(i + 1, ab).sub(a);
      vertex(i + 2, ac).sub(a);
      const n = Math.max(
        1,
        Math.ceil(Math.max(ab.length(), ac.length(), ac.distanceTo(ab)) * 2.3),
      );
      for (let j = 0; j <= n; j++)
        for (let k = 0; k <= n - j; k++) {
          p.copy(a)
            .addScaledVector(ab, j / n)
            .addScaledVector(ac, k / n);
          mask[
            Math.round(p.x) + Math.round(p.y) * nx + Math.round(p.z) * sliceSize
          ] = 1;
        }
    }
  });
  // Mark exterior air, then fill only enclosed regions. Open channels
  // between components stay fluid and can convey a wake.
  const work = new Int32Array(cells);
  let read = 0,
    used = 1;
  mask[0] = 2;
  function visit(i: number) {
    if (mask[i] === 0) {
      work[used++] = i;
      mask[i] = 2;
    }
  }
  while (read < used) {
    const i = work[read++];
    const x = i % nx,
      y = Math.floor(i / nx) % ny;
    if (x > 0) visit(i - 1);
    if (x < nx - 1) visit(i + 1);
    if (y > 0) visit(i - nx);
    if (y < ny - 1) visit(i + nx);
    if (i >= sliceSize) visit(i - sliceSize);
    if (i < cells - sliceSize) visit(i + sliceSize);
  }
  for (let i = 0; i < cells; i++) mask[i] = mask[i] === 2 ? 0 : 1;
  return { root, mask, chord: size.x * scale, spacing: 1 / scale };
}
