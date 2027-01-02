import * as T from "three";
import type { makeObject } from "./model-objects";
import { shell } from "./model-harness";
type Node = ReturnType<typeof makeObject>;
export type Inspection = {
  transparent?: number;
  spread?: number;
  isolate?: number;
  hidden?: number[];
  angles?: number[];
};

export function appearance(
  nodes: Node[],
  selected: number,
  inside: boolean,
  settings: Inspection,
) {
  const wired = nodes.some((n) => n.part.contacts?.length);
  const { isolate = -1, hidden = [], transparent, spread = 0 } = settings;
  const roots = nodes.filter((n) => !n.part.parent);
  const origin = new T.Box3()
    .setFromPoints(roots.map((n) => new T.Vector3(...n.part.position)))
    .getCenter(new T.Vector3());
  for (const [i, n] of nodes.entries()) {
    const p = n.part;
    shell(n, inside, i === selected, wired);
    const hide = (isolate >= 0 && isolate !== i) || hidden.includes(i);
    const preview = !hide && transparent !== undefined;
    const visit = (object: T.Object3D) => {
      if (object.userData.partIndex !== undefined) return;
      if (object instanceof T.Mesh) {
        const basic = object.material as T.MeshStandardMaterial;
        if (hide) object.visible = false;
        if (preview && object.visible) {
          basic.transparent = true;
          basic.depthWrite = false;
          basic.opacity =
            i === selected
              ? 0.94
              : p.layer === "equipment"
                ? Math.min(1, 0.45 + transparent)
                : transparent;
          object.castShadow = false;
        }
        let edge = object.children.find((c) => c.name === "Outline") as
          | T.LineSegments
          | undefined;
        if (!edge && preview && object.visible && Math.max(...p.size) > 9) {
          edge = new T.LineSegments(
            new T.EdgesGeometry(object.geometry, 34),
            new T.LineBasicMaterial({ transparent: true, depthWrite: false }),
          );
          edge.name = "Outline";
          edge.raycast = () => {};
          edge.renderOrder = 5;
          object.add(edge);
        }
        if (edge) {
          edge.visible = preview && object.visible;
          const mat = edge.material as T.LineBasicMaterial;
          mat.color.set(i === selected ? 0xf4773a : 0x528a9d);
          mat.opacity = i === selected ? 0.94 : 0.45;
        }
        return;
      }
      object.children.forEach(visit);
    };
    n.body.children.forEach(visit);
    n.root.position.fromArray(p.position);
    if (spread && (p.parent || roots.length > 1)) {
      // Assemblies can also be flat, with independent top-level parts.
      const v = n.root.position;
      if (!p.parent) v.sub(origin);
      // Move each child along its local mounting direction. Coincident
      // centres (e.g. a motor in a housing) separate along the depth axis.
      if (v.lengthSq() < 0.01) {
        const angle = i * 2.39996;
        v.set(0.6 * Math.cos(angle), 0.6 * Math.sin(angle), i % 2 ? 1 : -1);
      }
      v.setLength(
        v.length() + spread * (Math.min(60, Math.max(...p.size) * 0.5) + 12),
      );
      if (!p.parent) v.add(origin);
    }
  }
}

export const postures = {
  Stand: {},
  Wave: { 13: -89, 14: 41, 15: -75, 16: -12, 17: 8 },
  Squat: { 3: -32, 4: 64, 5: -32, 9: -32, 10: 64, 11: -32, 13: -69, 16: -69 },
  Kick: { 3: -48, 4: 13, 5: 18, 9: 0, 13: 26, 16: -53, 14: -22, 17: 22 },
  Grasp: { 13: -31, 15: -58, 16: -31, 18: -58, 19: 24, 20: -24 },
} satisfies Record<string, Record<number, number>>;
export function poseAngles(name: keyof typeof postures) {
  const targets: Record<number, number> = postures[name];
  return Array.from({ length: 21 }, (_, id) => targets[id] ?? 0);
}
export function articulate(
  nodes: Node[],
  angles: number[] | undefined,
  dt: number,
  reduce: boolean,
) {
  let moving = false;
  for (const node of nodes) {
    const h = node.part.hinge;
    if (!h) continue;
    const value = (angles?.[h.id] ?? 0) * (h.gain ?? 1);
    if (h.effect === "spin" && angles && value) {
      if (!reduce) {
        node.joint.rotation[h.axis] =
          (node.joint.rotation[h.axis] + dt * value * 0.16) % (Math.PI * 2);
        moving = true;
      }
      continue;
    }
    const slide = h.effect === "slide";
    const dest = slide
      ? node.rest[h.axis] + value
      : T.MathUtils.degToRad(value);
    const prev = slide
      ? node.joint.position[h.axis]
      : node.joint.rotation[h.axis];
    const next = reduce ? dest : T.MathUtils.damp(prev, dest, 8, dt);
    const done = Math.abs(next - dest) < 0.0009;
    if (slide) node.joint.position[h.axis] = done ? dest : next;
    else node.joint.rotation[h.axis] = done ? dest : next;
    moving ||= !done;
  }
  return moving;
}
