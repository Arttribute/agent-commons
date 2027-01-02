import * as T from "three";
import { pivotOf, type ModelItem } from "../../lib/code-lab/model.ts";
import type { makeObject } from "./model-objects.ts";

type Node = ReturnType<typeof makeObject>;
type Frame = {
  matrix: T.Matrix4;
  center: T.Vector3;
  axes: T.Vector3[];
};
function frame(): Frame {
  return {
    matrix: new T.Matrix4(),
    center: new T.Vector3(),
    axes: [new T.Vector3(), new T.Vector3(), new T.Vector3()],
  };
}

// A shape's local support distance along a world axis. Keep the full
// envelope around purchased modules, cutouts and hollow housings.
function collider(item: ModelItem, index: number) {
  const half = new T.Vector3(...item.size).multiplyScalar(0.5);
  const { x, y, z } = half;
  const round =
    item.shape === "round" && !item.detail
      ? Math.min(
          item.bevel ?? Math.min(x, y, z) * 0.44,
          Math.min(x, y, z) * 0.96,
        )
      : 0;
  const circular =
    !item.detail &&
    (item.shape === "wheel" && y === z
      ? 0
      : (item.shape === "cylinder" ||
            item.shape === "tube" ||
            item.shape === "ring") &&
          x === z
        ? 1
        : -1);
  const core = half.clone().subScalar(round);
  const axis = new T.Vector3();
  const actuator =
    item.motion?.effect !== "glow" && item.motion ? item.motion : item.hinge;
  if (actuator) axis[actuator.axis] = 1;
  const slide = actuator?.effect === "slide";
  const pivot = new T.Vector3(...pivotOf(item));
  const anchor = new T.Vector3(...item.position);
  const rotation = new T.Matrix4().makeRotationFromEuler(
    new T.Euler(...item.rotation.map(T.MathUtils.degToRad)),
  );
  anchor.add(pivot.clone().applyMatrix4(rotation));
  function extent(f: Frame, normal: T.Vector3) {
    const a = Math.abs(f.axes[0].dot(normal)),
      b = Math.abs(f.axes[1].dot(normal)),
      c = Math.abs(f.axes[2].dot(normal));
    if (item.detail === "hub") {
      if (x < y && x < z) return x * a + Math.sqrt((y * b) ** 2 + (z * c) ** 2);
      if (y < z) return y * b + Math.sqrt((x * a) ** 2 + (z * c) ** 2);
      return z * c + Math.sqrt((x * a) ** 2 + (y * b) ** 2);
    }
    if (!item.detail) {
      if (item.shape === "wheel") return x * a + Math.hypot(y * b, z * c);
      if (item.shape === "ball" || item.shape === "lens")
        return Math.sqrt((x * a) ** 2 + (y * b) ** 2 + (z * c) ** 2);
      if (
        item.shape === "cylinder" ||
        item.shape === "tube" ||
        item.shape === "cone"
      )
        return y * b + Math.sqrt((x * a) ** 2 + (z * c) ** 2);
    }
    return (x - round) * a + (y - round) * b + (z - round) * c + round;
  }
  return {
    item,
    index,
    pivot,
    anchor,
    rotation,
    axis,
    slide,
    actuator,
    extent,
    circular,
    core,
    radius: half.length(),
    path: [] as number[],
    omega: 0,
    curvature: 0,
    error: 0,
  };
}
type Body = ReturnType<typeof collider>;
const cross = new T.Vector3(),
  delta = new T.Vector3();
function gap(a: Body, b: Body, f: Frame[], g: Frame[], tolerance: number) {
  const i = a.index,
    j = b.index;
  // Both endpoints must be separated on the SAME side of a fixed axis.
  function clear(n: T.Vector3) {
    const d = delta.subVectors(f[i].center, f[j].center).dot(n);
    if (Math.abs(d) < a.extent(f[i], n) + b.extent(f[j], n) + tolerance)
      return false;
    const end = delta.subVectors(g[i].center, g[j].center).dot(n);
    return (
      (d < 0 ? -end : end) >= a.extent(g[i], n) + b.extent(g[j], n) + tolerance
    );
  }
  for (const n of f[i].axes) if (clear(n)) return true;
  for (const n of f[j].axes) if (clear(n)) return true;
  for (const u of f[i].axes)
    for (const v of f[j].axes) {
      cross.crossVectors(u, v);
      if (cross.lengthSq() > 1e-12 && clear(cross.normalize())) return true;
    }
  // An ellipsoid approaching a rounded edge can be separated even when
  // all box axes overlap. A candidate normal from the nearest core point
  // still has to pass the same swept support test as every other axis.
  function closest(body: Body, other: Body) {
    const { center, axes } = f[body.index];
    cross.subVectors(f[other.index].center, center);
    for (let k = 0; k < 3; k++) {
      const r = body.core.getComponent(k);
      cross.addScaledVector(
        axes[k],
        -T.MathUtils.clamp(cross.dot(axes[k]), -r, r),
      );
    }
    return cross.lengthSq() > 1e-12 && clear(cross.normalize());
  }
  return closest(a, b) || closest(b, a);
}

export type Contact = {
  a: number;
  b: number;
  fraction: number;
  relative: number[];
  overlap?: boolean;
};
type Pair = { a: Body; b: Body; relative: number[]; preload?: number };
const epsilon = 0.002; // mm, numerical contact tolerance

// Values are local rotations (radians, unwrapped) or carriage travel (mm).
// This solver is independent of the camera, presentation offsets and visibility.
export function contactSweep(items: ModelItem[]) {
  const bodies = items.map(collider);
  const order: Body[] = [];
  const visited = new Set<Body>();
  function visit(b: Body) {
    if (visited.has(b)) return;
    const parent = b.item.parent && bodies[b.item.parent - 1];
    if (parent) {
      visit(parent);
      b.path = parent.path.slice();
    }
    if (b.actuator) b.path.push(b.index);
    visited.add(b);
    order.push(b);
  }
  bodies.forEach(visit);
  const previous = bodies.map(() => 0),
    travel = previous.slice();
  const pool: Frame[][] = [];
  const offset = new T.Vector3(),
    turn = new T.Matrix4();
  function at(t: number, depth: number) {
    const frames = (pool[depth] ??= bodies.map(frame));
    for (const b of order) {
      const { index: i, pivot, axis, rotation, anchor, slide, item } = b;
      const v = previous[i] + travel[i] * t;
      const { matrix, center, axes } = frames[i];
      matrix.copy(rotation);
      if (!slide && v) matrix.multiply(turn.makeRotationAxis(axis, v));
      offset.copy(pivot).negate();
      if (slide) offset.addScaledVector(axis, v);
      matrix.setPosition(offset.applyMatrix4(matrix).add(anchor));
      if (item.parent) matrix.premultiply(frames[item.parent - 1].matrix);
      center.setFromMatrixPosition(matrix);
      matrix.extractBasis(axes[0], axes[1], axes[2]);
    }
    return frames;
  }
  const pairs: Pair[] = [],
    overlaps: Pair[] = [];
  const rest = at(0, 0);
  for (const a of bodies)
    for (const b of bodies) {
      if (a.index <= b.index || a.item.opened || b.item.opened) continue;
      let k = 0;
      while (k < a.path.length && a.path[k] === b.path[k]) k++;
      const relative = a.path.slice(k).concat(b.path.slice(k));
      if (!relative.length) continue;
      if (relative.length === 1) {
        // Rotation about this joint cannot change either interval along
        // its axis. In particular, flush shaft ends stay flush throughout.
        const joint = bodies[relative[0]];
        if (!joint.slide) {
          const axis = joint.axis
            .clone()
            .transformDirection(rest[joint.index].matrix);
          const d = delta
            .subVectors(rest[a.index].center, rest[b.index].center)
            .dot(axis);
          if (
            Math.abs(d) >=
            a.extent(rest[a.index], axis) +
              b.extent(rest[b.index], axis) -
              epsilon
          )
            continue;
        }
      }
      // Interlocking fittings (shaft in bearing, hinge in socket) are
      // already engaged at rest. Do not exempt a whole parent or subtree.
      if (!gap(a, b, rest, rest, -epsilon)) {
        // A bearing may engage a shaft at the rotation axis. Other
        // intersections make the moving mechanism invalid at the outset.
        const joint = bodies[relative[0]];
        if (relative.length === 1 && !joint.slide) {
          const axis = joint.axis
            .clone()
            .transformDirection(rest[joint.index].matrix);
          const pivot = joint.pivot
            .clone()
            .applyMatrix4(rest[joint.index].matrix);
          const mounted = (n: Body) => {
            const radial = rest[n.index].center.clone().sub(pivot);
            radial.addScaledVector(axis, -axis.dot(radial));
            const distance = radial.length();
            return (
              distance <= n.extent(rest[n.index], radial.normalize()) + epsilon
            );
          };
          if (mounted(a) && mounted(b)) continue;
          // An axially symmetric solid rotating about its own centreline
          // occupies exactly the same volume throughout the rotation.
          const invariant = (n: Body) => {
            if (n.circular === false || n.circular < 0) return false;
            const radial = rest[n.index].center.clone().sub(pivot);
            radial.addScaledVector(axis, -axis.dot(radial));
            return (
              radial.length() <= epsilon &&
              Math.abs(axis.dot(rest[n.index].axes[n.circular])) > 1 - 1e-10
            );
          };
          if (invariant(a) || invariant(b)) continue;
        } else if (
          relative.length > 1 &&
          relative.every((i) => !bodies[i].slide)
        ) {
          // Concentric gimbal stages rotate about one fixed point.
          const centerOf = (n: Body) =>
            n.pivot.clone().applyMatrix4(rest[n.index].matrix);
          const pivot = centerOf(joint);
          const seated = (n: Body) => {
            const local = pivot
              .clone()
              .applyMatrix4(rest[n.index].matrix.clone().invert());
            return n.item.size.every(
              (s, k) => Math.abs(local.getComponent(k)) <= s / 2 + epsilon,
            );
          };
          if (
            seated(a) &&
            seated(b) &&
            relative.every(
              (i) => centerOf(bodies[i]).distanceTo(pivot) <= epsilon,
            )
          )
            continue;
        }
        // A gripped test ball may start with a small pad preload. Keep the
        // existing seat depth as a hard limit, never permit further closure.
        const ball = [a, b].find(
          (n) => n.item.layer === "fixture" && n.item.shape === "ball",
        );
        if (ball) {
          let lo = 0,
            hi = Math.min(...ball.item.size) * 0.025;
          if (gap(a, b, rest, rest, -hi - epsilon)) {
            for (let n = 0; n < 14; n++) {
              const mid = (lo + hi) / 2;
              if (gap(a, b, rest, rest, -mid)) hi = mid;
              else lo = mid;
            }
            pairs.push({ a, b, relative, preload: hi });
            continue;
          }
        }
        overlaps.push({ a, b, relative });
        continue;
      }
      pairs.push({ a, b, relative });
    }
  function sweep(from: number[], to: number[]): Contact | undefined {
    let moved = false;
    for (const b of order) {
      const i = b.index;
      previous[i] = from[i] ?? 0;
      travel[i] = (to[i] ?? 0) - previous[i];
      moved ||= travel[i] !== 0;
      const p = b.item.parent ? bodies[b.item.parent - 1] : undefined;
      const w = p?.omega ?? 0;
      const slide = b.slide
        ? Math.max(Math.abs(previous[i]), Math.abs(to[i] ?? 0))
        : 0;
      b.omega = w + (b.slide ? 0 : Math.abs(travel[i]));
      // Bound the second derivative of every point in this rigid body
      // through the complete chain, including rotating slider axes.
      b.curvature =
        (p?.curvature ?? 0) +
        w * w * (b.anchor.length() + slide) +
        (b.slide ? 2 * w * Math.abs(travel[i]) : 0) +
        b.omega * b.omega * b.pivot.length();
      // Linear interpolation on [0,1] deviates by at most max |x''| / 8.
      b.error = (b.curvature + b.omega * b.omega * b.radius) / 8;
    }
    if (!moved) return;
    for (const { a, b, relative } of overlaps)
      if (relative.some((i) => travel[i] !== 0)) {
        return { a: a.index, b: b.index, fraction: 0, relative, overlap: true };
      }
    let hit: Contact | undefined;
    function check(
      start: number,
      end: number,
      f: Frame[],
      g: Frame[],
      list: Pair[],
      depth: number,
    ): boolean {
      const candidates: Pair[] = [];
      for (const pair of list) {
        const { a, b } = pair;
        if (depth === 2 && !pair.relative.some((i) => travel[i] !== 0))
          continue;
        const extra = (a.error + b.error) * (end - start) ** 2;
        const max = a.radius + b.radius + extra;
        if (
          f[a.index].center.distanceToSquared(f[b.index].center) > max * max &&
          delta
            .subVectors(f[a.index].center, f[b.index].center)
            .dot(cross.subVectors(g[a.index].center, g[b.index].center)) >
            max * delta.length()
        )
          continue;
        if (!gap(a, b, f, g, extra - epsilon - (pair.preload ?? 0)))
          candidates.push(pair);
      }
      if (!candidates.length) return false;
      if (depth >= 21) {
        const { a, b, relative } = candidates[0];
        hit = { a: a.index, b: b.index, fraction: start, relative };
        return true;
      }
      const mid = (start + end) / 2;
      const m = at(mid, depth);
      return (
        check(start, mid, f, m, candidates, depth + 1) ||
        check(mid, end, m, g, candidates, depth + 1)
      );
    }
    check(0, 1, at(0, 0), at(1, 1), pairs, 2);
    return hit;
  }
  return sweep;
}

export function jointGuard(nodes: Node[]) {
  const items = nodes.map((n) => n.part);
  const sweep = contactSweep(items);
  const held = nodes.map(() => 0);
  const drives = items.map(({ hinge, motion }, i) =>
    motion
      ? motion.signal + ":" + motion.channel
      : hinge
        ? "hinge:" + hinge.id
        : "fixed:" + i,
  );
  const joints = nodes.map((n) => {
    const m = n.part.motion;
    const h = m && m.effect !== "glow" ? m : n.part.hinge;
    if (!h) return;
    const axis = h.axis,
      slide = h.effect === "slide";
    const read = () =>
      slide ? n.joint.position[axis] - n.rest[axis] : n.joint.rotation[axis];
    const write = (v: number) => {
      if (slide) n.joint.position[axis] = v + n.rest[axis];
      else n.joint.rotation[axis] = v;
      if (m?.effect === "spin") n.angle = v;
    };
    return { read, write };
  });
  // Position-controlled mechanisms. Resolve impact along the commanded
  // path, then damp the return velocity. A slow approach simply stalls.
  // Both the approach and recoil are swept, even in reduced motion mode.
  let kick = nodes.map(() => 0);
  let last: Contact | undefined;
  return (dt: number, reduce = false) => {
    const next = joints.map((j, i) => {
      if (!j) return 0;
      if (!kick[i] || reduce) return j.read();
      const v = kick[i];
      const decay = Math.exp(-dt / 0.045);
      kick[i] = Math.abs(v * decay) < 0.02 ? 0 : v * decay;
      return held[i] + v * 0.045 * (1 - decay);
    });
    const targets = new Map<number, number>();
    let first: Contact | undefined;
    // Only the chain that struck something stops. Sweep the other axes
    // again from the contact pose, including any newly stationary bodies.
    for (;;) {
      const hit = sweep(held, next);
      first ??= hit;
      const fraction = hit?.fraction ?? 1;
      const stopped = new Set(
        hit?.relative.filter((i) => next[i] !== held[i]).map((i) => drives[i]),
      );
      const rebound = hit && !reduce && (hit.a !== last?.a || hit.b !== last.b);
      for (let i = 0; i < held.length; i++) {
        const dx = next[i] - held[i];
        held[i] += dx * fraction;
        const h = items[i].hinge;
        if (hit && stopped.has(drives[i])) {
          next[i] = held[i];
          const speed = dx / Math.max(dt, 0.001);
          const slide = (items[i].motion ?? h)?.effect === "slide";
          const max = slide ? 180 : 8;
          kick[i] =
            rebound && Math.abs(speed) > max * 0.04
              ? -0.22 * T.MathUtils.clamp(speed, -max, max)
              : 0;
          if (h && h.effect !== "spin" && h.gain !== 0 && dx !== 0) {
            const v =
              (slide ? held[i] : T.MathUtils.radToDeg(held[i])) / (h.gain ?? 1);
            // Round toward the last safe side of contact for slider readback.
            targets.set(
              h.id,
              (dx * (h.gain ?? 1) > 0
                ? Math.floor(v * 100)
                : Math.ceil(v * 100)) / 100,
            );
          }
        }
        joints[i]?.write(held[i]);
      }
      if (!hit) break;
    }
    const hit = first;
    const bouncing = kick.some((v) => v !== 0);
    if (hit || !bouncing) last = hit;
    return { hit, bouncing, targets };
  };
}
