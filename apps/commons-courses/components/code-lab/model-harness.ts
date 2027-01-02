import * as T from "three";
import { colors, type Wire } from "../../lib/code-lab/project.ts";
import {
  sourceIndex,
  type Model3D,
  type Triple,
} from "../../lib/code-lab/model.ts";
import type { Project } from "../../lib/code-lab/project.ts";
import type { makeObject } from "./model-objects";

type Node = ReturnType<typeof makeObject>;
type Socket = { index: number; offset: Triple };

// Follow mechanical parent links up to the nearest driven part or connector.
export function terminalOwner(model: Model3D, project: Project, index: number) {
  let item = model.items[index];
  while (item) {
    if (item.contacts?.length) return model.items.indexOf(item);
    if (item.motion) {
      const component = sourceIndex(project.components, item.motion);
      const owner = model.items.findIndex((p) =>
        p.contacts?.some((t) => t.id.startsWith(component + ".")),
      );
      if (owner >= 0) return owner;
    }
    if (!item.parent) break;
    item = model.items[item.parent - 1];
  }
  return -1;
}

// Partial cable breaks belong to 3D assemblies only. Arduino wires
// in board projects have no openPins metadata.
export function partialBreak(w: Wire) {
  return "openPins" in w && Array.isArray(w.openPins) && w.openPins.length > 0;
}
export function routes(model: Model3D, wires: Wire[]) {
  const sockets = new Map<string, Socket>();
  model.items.forEach((p, index) =>
    p.contacts?.forEach(({ id, offset }) => sockets.set(id, { index, offset })),
  );
  return wires.flatMap((w, i) => {
    const a = sockets.get(w.from),
      b = sockets.get(w.to);
    return a && b ? [{ a, b, w, i }] : [];
  });
}

// These curves are connection guides. Their length is not a cable cut length.
// Reuse the same meshes while the servos move.
export function harness(model: Model3D, nodes: Node[], wires: Wire[]) {
  const group = new T.Group();
  group.name = "Connection guides";
  const shape = new T.CylinderGeometry(0.83, 0.83, 1, 6);
  const up = new T.Vector3(0, 1, 0),
    delta = new T.Vector3();
  const white = new T.Color(0xffffff);
  const pin = new T.SphereGeometry(2.9, 14, 10);
  const ink = new T.MeshBasicMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const ends = [new T.Mesh(pin, ink), new T.Mesh(pin, ink)];
  for (const bead of ends) {
    bead.renderOrder = 12;
    bead.visible = false;
    group.add(bead);
  }
  const paths = routes(model, wires).map(({ a, b, w, i }) => {
    const open = partialBreak(w);
    const material = new T.MeshBasicMaterial({
      color: open ? "#ca643a" : colors[w.color ?? "yellow"],
    });
    const segments = Array.from({ length: 12 }, () => {
      const s = new T.Mesh(shape, material);
      group.add(s);
      return s;
    });
    const start = new T.Vector3(),
      end = new T.Vector3(),
      bend = new T.Vector3(),
      point = new T.Vector3(),
      last = new T.Vector3();
    const curve = new T.QuadraticBezierCurve3(start, bend, end);
    return (owner: number, trace?: Wire) => {
      const isolated = trace === w;
      const focus = trace
        ? isolated
        : owner === -1 || owner === a.index || owner === b.index;
      material.opacity = focus ? 1 : trace ? 0.045 : 0.11;
      const solid = focus && !isolated;
      if (material.transparent === solid) material.needsUpdate = true;
      material.transparent = !solid;
      material.depthWrite = solid;
      material.depthTest = !isolated;
      start.fromArray(a.offset).applyMatrix4(nodes[a.index].body.matrixWorld);
      end.fromArray(b.offset).applyMatrix4(nodes[b.index].body.matrixWorld);
      if (isolated) {
        ink.color.copy(material.color).lerp(white, 0.24);
        ends[0].position.copy(start);
        ends[1].position.copy(end);
        ends[0].visible = ends[1].visible = true;
      }
      const width = Math.min(1, start.distanceTo(end) / 50);
      bend.lerpVectors(start, end, 0.5);
      bend.x += ((i % 5) - 2) * 5 * width;
      bend.y -= width * (14 + (i % 4) * 4);
      bend.z -= width * (18 + (i % 3) * 9);
      last.copy(start);
      segments.forEach((s, k) => {
        curve.getPoint((k + 1) / segments.length, point);
        delta.subVectors(point, last);
        s.position.lerpVectors(last, point, 0.5);
        s.renderOrder = isolated ? 11 : 0;
        const thickness = isolated
          ? 1.85
          : focus
            ? owner >= 0
              ? 1.45
              : 1
            : 0.6;
        s.scale.set(thickness, delta.length() + 0.08, thickness);
        s.quaternion.setFromUnitVectors(up, delta.normalize());
        s.visible = delta.lengthSq() > 0 && (!open || k % 3 !== 1);
        last.copy(point);
      });
    };
  });
  return {
    group,
    update(owner: number, trace?: Wire) {
      ends[0].visible = ends[1].visible = false;
      paths.forEach((f) => f(owner, trace));
    },
  };
}

// Change just this part's meshes. Hiding a cover must never hide an attached
// actuator or mark that is parented under the cover.
export function shell(
  node: Node,
  inside: boolean,
  selected: boolean,
  connected: boolean,
) {
  const opacity =
    !inside || selected
      ? 1
      : node.part.layer === "cover"
        ? 0
        : connected && node.part.layer !== "equipment"
          ? 0.18
          : 1;
  const visit = (object: T.Object3D) => {
    if (object.userData.partIndex !== undefined) return;
    if (object instanceof T.Mesh) {
      object.visible = opacity > 0;
      object.castShadow = opacity === 1;
      if (object.material.transparent !== (opacity !== 1))
        object.material.needsUpdate = true;
      object.material.transparent = opacity !== 1;
      object.material.opacity = opacity;
      object.material.depthWrite = opacity === 1;
    }
    object.children.forEach(visit);
  };
  node.body.children.forEach(visit);
}
