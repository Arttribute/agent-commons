import { addDetail } from "./model-detail.ts";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { ModelItem, Triple } from "../../lib/code-lab/model.ts";

import { assemblies, pivotOf } from "../../lib/code-lab/model.ts";
import { pieces } from "../../lib/code-lab/assembly.ts";
const quarter = Math.PI / 2;

// All geometry is authored in millimeters. The outer node holds the editable
// transform, while moving parts turn about a separate physical joint.
export function makeObject(part: ModelItem) {
  const root = new T.Group(),
    joint = new T.Group(),
    body = new T.Group();
  root.name = part.name;
  root.position.fromArray(part.position);
  root.rotation.set(...(part.rotation.map(T.MathUtils.degToRad) as Triple));
  root.add(joint);
  joint.add(body);
  const [w, h, d] = part.size,
    color = part.color;
  joint.position.fromArray(pivotOf(part));
  body.position.copy(joint.position).negate();
  const lights: T.MeshStandardMaterial[] = [];
  const materials = new Map<string, T.MeshStandardMaterial>();
  function mesh(
    geo: T.BufferGeometry,
    tint: string,
    pos: Triple = [0, 0, 0],
    metal = 0.08,
    light = false,
  ) {
    metal = part.metal ?? metal;
    const key = tint + metal + light;
    let mat = materials.get(key);
    if (!mat) {
      mat = new T.MeshStandardMaterial({
        color: tint,
        metalness: metal,
        roughness: metal > 0.25 ? 0.27 : 0.44,
      });
      if (part.luminous) mat.emissive.set(tint).multiplyScalar(0.85);
      materials.set(key, mat);
      if (light) lights.push(mat);
    }
    const obj = new T.Mesh(geo, mat);
    obj.position.fromArray(pos);
    obj.castShadow = obj.receiveShadow = true;
    body.add(obj);
    return obj;
  }
  function block(
    pos: Triple,
    size: Triple,
    tint: string,
    r = 1.5,
    metal = 0.08,
  ) {
    return mesh(
      // A radius of exactly half a thin edge collapses coplanar faces in STL.
      r
        ? new RoundedBoxGeometry(
            ...size,
            2,
            Math.min(r, Math.min(...size) * 0.48),
          )
        : new T.BoxGeometry(...size),
      tint,
      pos,
      metal,
    );
  }
  function profile(shape: T.Shape, height: number) {
    const geo = new T.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: false,
      curveSegments: 32,
    });
    geo.rotateX(-quarter);
    geo.translate(0, -height / 2, 0);
    return mesh(geo, color);
  }

  if (addDetail(part, mesh, block)) {
    // The component owns its detailed geometry.
  } else if (assemblies.includes(part.shape)) {
    for (const piece of pieces(part)) {
      const child = makeObject(piece);
      body.add(child.root);
      if (part.motion?.effect === "glow")
        child.root.traverse((mesh) => {
          if (mesh instanceof T.Mesh) lights.push(mesh.material);
        });
    }
  } else
    switch (part.shape) {
      case "dome": {
        // Revolve a closed half-section, including the flat face at -h/2.
        const wall = part.wallMm;
        // A shell has a concentric inner face and a flat annular rim.
        const section = [
          new T.Vector2(wall === undefined ? 0 : 0.5 - wall / w, -h / 2),
        ];
        for (let i = 0; i <= 24; i++) {
          const a = (i * quarter) / 24;
          section.push(
            new T.Vector2(
              i === 24 ? 0 : Math.cos(a) / 2,
              h * (Math.sin(a) - 0.5),
            ),
          );
        }
        if (wall !== undefined) {
          for (let i = 24; i >= 0; i--) {
            const a = (i * quarter) / 24;
            section.push(
              new T.Vector2(
                i === 24 ? 0 : (0.5 - wall / w) * Math.cos(a),
                (h - wall) * Math.sin(a) - h / 2,
              ),
            );
          }
        }
        const surface = new T.LatheGeometry(section, 64);
        // At either pole, one triangle of each lathe quad collapses onto
        // the axis. Keep only triangles with three distinct vertices.
        const faces = surface.getIndex()!;
        const ring = section.length;
        const solid: number[] = [];
        const axis = (v: number) => section[v % ring].x === 0;
        for (let i = 0; i < faces.count; i += 3) {
          const a = faces.getX(i),
            b = faces.getX(i + 1),
            c = faces.getX(i + 2);
          if ([a, b, c].filter(axis).length < 2) solid.push(a, b, c);
        }
        surface.setIndex(solid);
        mesh(surface, color).scale.set(w, 1, d);
        break;
      }
      case "extrusion": {
        const path = part.outline ?? [
          [0, 0],
          [1, 0],
          [0, 1],
        ];
        const xs = path.map((p) => p[0]),
          zs = path.map((p) => p[1]);
        const x0 = Math.min(...xs),
          z0 = Math.min(...zs);
        const spanX = Math.max(...xs) - x0,
          spanZ = Math.max(...zs) - z0;
        if (!spanX || !spanZ) break;
        const polygon = path.map(
          ([x, z]) =>
            new T.Vector2(
              ((x - x0) / spanX - 0.5) * w,
              (0.5 - (z - z0) / spanZ) * d,
            ),
        );
        profile(new T.Shape(polygon), h);
        break;
      }
      case "tag": {
        const radius = Math.min(w, d) * 0.2,
          a = w / 2,
          b = d / 2;
        const outline = new T.Shape();
        outline.moveTo(-a + radius, -b);
        outline.lineTo(a - radius, -b);
        outline.absarc(a - radius, -b + radius, radius, -quarter, 0, false);
        outline.absarc(a - radius, b - radius, radius, 0, quarter, false);
        outline.absarc(
          -a + radius,
          b - radius,
          radius,
          quarter,
          Math.PI,
          false,
        );
        outline.absarc(
          -a + radius,
          -b + radius,
          radius,
          Math.PI,
          Math.PI + quarter,
          false,
        );
        const hole = new T.Path();
        hole.absarc(
          -a + Math.min(w, d) * 0.3,
          0,
          Math.min(w, d) * 0.11,
          0,
          Math.PI * 2,
          true,
        );
        outline.holes.push(hole);
        profile(outline, h);
        break;
      }
      case "tube": {
        const outer = new T.Shape(),
          inner = new T.Path();
        outer.absellipse(0, 0, w / 2, d / 2, 0, Math.PI * 2, false, 0);
        inner.absellipse(
          0,
          0,
          w / 2 - (part.wallMm ?? w * 0.15),
          d / 2 - (part.wallMm ?? d * 0.15),
          0,
          Math.PI * 2,
          true,
          0,
        );
        outer.holes.push(inner);
        profile(outer, h);
        break;
      }
      case "ring": {
        const geo = new T.TorusGeometry(0.4, 0.1, 20, 64);
        geo.rotateX(quarter);
        mesh(geo, color).scale.set(w, 5 * h, d);
        break;
      }
      case "lens":
      case "ball":
        mesh(
          new T.SphereGeometry(0.5, 40, 28),
          color,
          [0, 0, 0],
          0.12,
          true,
        ).scale.fromArray(part.size);
        break;
      case "cylinder":
      case "cone":
        mesh(
          new T.CylinderGeometry(part.shape === "cone" ? 0 : 0.5, 0.5, 1, 48),
          color,
        ).scale.fromArray(part.size);
        break;
      default:
        block(
          [0, 0, 0],
          part.size,
          color,
          part.shape === "box"
            ? 0
            : (part.bevel ?? Math.min(...part.size) * 0.22),
        );
    }
  if (part.motion?.effect === "glow" && !lights.length) {
    for (const mat of materials.values()) lights.push(mat);
  }
  return {
    root,
    joint,
    body,
    lights,
    part,
    rest: joint.position.clone(),
    angle: 0,
  };
}

export function disposeObject(object: T.Object3D) {
  object.traverse((node) => {
    if (
      node instanceof T.Mesh ||
      node instanceof T.Line ||
      node instanceof T.LineSegments
    ) {
      node.geometry.dispose();
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];
      for (const mat of materials) mat.dispose();
    }
  });
}
