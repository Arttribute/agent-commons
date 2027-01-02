import {
  pivotOf,
  type Model3D,
  type ModelItem,
} from "../../lib/code-lab/model.ts";
import { contactSweep } from "./model-contact.ts";
// Millimetres, seconds and radians. The gait is position controlled. The
// ball is a free body, advanced at fixed steps independently of rendering.
export type Point = { x: number; y: number; z: number };
const at = (x = 0, y = 0, z = 0) => ({ x, y, z });
const clamp = (x: number, min: number, max: number) =>
  Math.max(min, Math.min(max, x));
const ease = (u: number) => u * u * (3 - 2 * u);
const mix = (x: number, y: number, t: number) => x + (y - x) * t;
export const radius = 52;
export const goalZ = 1980;
export const cameraTilt = (47 * Math.PI) / 180;
export const fieldOfView = 67;
export const frameWidth = 192,
  frameHeight = 108;
const focal = frameHeight / 2 / Math.tan((fieldOfView * Math.PI) / 360);
const pitchCos = Math.cos(cameraTilt),
  pitchSin = Math.sin(cameraTilt);

// Read bottom-up RGBA camera pixels. Estimate range by intersecting the
// orange silhouette centre ray with the known ball-centre height plane.
export function locateBall(pixels: Uint8Array, eye: Point) {
  let sx = 0,
    sy = 0,
    n = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    if (r < 110 || r < 1.55 * g || g < b * 1.55 || g < 22) continue;
    const j = i / 4;
    sx += (j % frameWidth) + 0.5;
    sy += Math.floor(j / frameWidth) + 0.5;
    n++;
  }
  if (n < 14) return;
  const u = sx / n,
    v = sy / n;
  const dy = (v - frameHeight / 2) / focal;
  const d = (eye.y - radius) / (pitchSin - dy * pitchCos);
  if (d < 0 || d > 3000) return;
  return {
    x: eye.x - (d * (u - frameWidth / 2)) / focal,
    z: eye.z + d * (pitchCos + dy * pitchSin),
    u,
    v: frameHeight - v,
  };
}

// Measure the neutral skeleton in model coordinates. A supported biped has
// two upright six-axis legs, with a level sole below the final roll joint.
// Unsupported axes and broken chains cannot produce a meaningful gait.
export function measureLegs(model: Model3D) {
  const { items } = model;
  const ancestors = (p: ModelItem) => {
    const path = [p];
    while (p.parent) {
      p = items[p.parent - 1];
      path.push(p);
    }
    return path;
  };
  function center(p: ModelItem) {
    const xyz = at();
    for (const q of ancestors(p)) {
      xyz.x += q.position[0];
      xyz.y += q.position[1];
      xyz.z += q.position[2];
    }
    return xyz;
  }
  function measure(start: number) {
    const chain = Array.from({ length: 6 }, (_, i) =>
      items.filter((p) => p.hinge?.id === start + i),
    );
    if (
      chain.some(
        (parts, i) =>
          parts.length !== 1 || parts[0].hinge!.axis !== "yzxxxz"[i],
      )
    )
      return;
    const joints = chain.map((v) => v[0]),
      last = joints[5];
    const path = ancestors(last);
    if (
      path.some(
        (p) =>
          p.rotation.some((x) => x !== 0) ||
          p.motion ||
          (p.hinge &&
            (!joints.includes(p) ||
              (p.hinge.effect && p.hinge.effect !== "turn") ||
              !(p.hinge.gain ?? 1))),
      )
    )
      return;
    if (
      path
        .filter((p) => p.hinge)
        .reverse()
        .some((p, i) => p !== joints[i]) ||
      joints.some((p) => !path.includes(p))
    )
      return;
    const pivots = joints.map((p) => {
      const c = center(p),
        [x, y, z] = pivotOf(p);
      return at(c.x + x, c.y + y, c.z + z);
    });
    const [, roll, hip, knee, ankle, end] = pivots;
    if (
      pivots.some(
        (p, i) =>
          Math.abs(p.x - roll.x) > 0.01 ||
          Math.abs(p.z - roll.z) > 0.01 ||
          (i > 0 && p.y >= pivots[i - 1].y),
      )
    )
      return;
    const pads = items.filter(
      (p) => p.detail === "sole" && ancestors(p).includes(last),
    );
    if (
      !pads.length ||
      pads.some((p) =>
        ancestors(p).some(
          (q) =>
            q.rotation.some((x) => x !== 0) ||
            q.motion ||
            (q.hinge && !joints.includes(q)),
        ),
      )
    )
      return;
    const low = at(Infinity, Infinity, Infinity),
      high = at(-Infinity, -Infinity, -Infinity);
    for (const p of pads) {
      const c = center(p);
      (["x", "y", "z"] as const).forEach((k, i) => {
        low[k] = Math.min(low[k], c[k] - p.size[i] / 2);
        high[k] = Math.max(high[k], c[k] + p.size[i] / 2);
      });
    }
    if (
      high.y >= end.y ||
      Math.abs(low.y) > 0.01 ||
      low.x >= end.x ||
      high.x <= end.x ||
      low.z > end.z ||
      high.z < end.z
    )
      return;
    return {
      x: roll.x,
      z: roll.z,
      thigh: hip.y - knee.y,
      shin: knee.y - ankle.y,
      down: roll.y - end.y,
      fixed: roll.y - hip.y + ankle.y - end.y,
      left: low.x - end.x,
      right: high.x - end.x,
      heel: low.z - end.z,
      toe: high.z - end.z,
      height: high.y - low.y,
    };
  }
  const a = measure(1),
    b = measure(7);
  if (!a || !b || a.x + a.left <= b.x + b.right || Math.abs(a.z - b.z) > 0.01)
    return;
  return [a, b];
}
type Leg = NonNullable<ReturnType<typeof measureLegs>>[number];

export function legAngles(body: Point, foot: Point, leg: Leg) {
  const dx = foot.x - body.x - leg.x,
    dz = foot.z - body.z - leg.z;
  const down = leg.down + body.y - foot.y;
  const roll = Math.atan2(dx, down);
  const dy = Math.hypot(down, dx) - leg.fixed;
  const reach = Math.hypot(dy, dz),
    a = leg.thigh,
    b = leg.shin;
  if (dy <= 0 || reach > a + b + 1e-6 || reach <= Math.abs(a - b)) return;
  const bend = Math.acos(
    clamp((reach * reach - a * a - b * b) / (2 * a * b), -1, 1),
  );
  const hip =
    -Math.atan2(dz, dy) -
    Math.atan2(b * Math.sin(bend), a + b * Math.cos(bend));
  return [0, roll, hip, bend, -hip - bend, -roll].map(
    (v) => (v * 180) / Math.PI,
  );
}
export type Observation = { x: number; z: number };
export function football(model: Model3D, startX = 120, startZ = 895) {
  const measured = measureLegs(model);
  if (!measured)
    throw new Error(
      "Check the hip, knee and ankle axes and level sole geometry.",
    );
  const legs = measured;
  const stride = Math.min(...legs.map((l) => l.thigh + l.shin));
  const scale = stride / 204;
  const sweep = contactSweep(model.items);
  let accepted: number[] = [];
  const inset = legs[0].x - legs[1].x;
  const ball = at(startX, radius, startZ),
    velocity = at(),
    body = at(0, -15 * scale, 0);
  const feet = legs.map((l) => at(l.x, 0, l.z));
  const angles = Array<number>(21).fill(0);
  const s = {
    ball,
    velocity,
    body,
    feet,
    angles,
    steps: 0,
    contact: false,
    scored: false,
    peak: 0,
    clock: 0,
    phase: "Looking for ball",
    done: false,
    range: Infinity,
  };
  let aim: Observation | undefined;
  let swing = 0,
    elapsed = 0,
    step: ReturnType<typeof plan> | undefined;
  let kick = -1,
    coast = 0,
    seen = 0;
  const other = (i: number) => 1 - i;
  const offset = (i: number) => legs[i].x;
  const approach = (i: number) => radius + legs[i].toe + 49 * scale;
  function plan(a: Observation) {
    if (kick < 0) kick = a.x >= 0 ? 0 : 1;
    const endX = a.x - offset(kick),
      endZ = a.z - approach(kick);
    const anchor = feet[other(swing)];
    const from = { ...feet[swing] };
    const targetX = anchor.x - offset(other(swing));
    const to = at(
      clamp(endX, targetX - 23 * scale, targetX + 23 * scale) + offset(swing),
      0,
      clamp(endZ, anchor.z - 18 * scale, anchor.z + 69 * scale),
    );
    // Separate the feet during a side step. Move the leading leg first.
    if ((to.x - anchor.x) * (swing === 0 ? 1 : -1) < inset)
      to.x = anchor.x + offset(swing) - offset(other(swing));
    return { from, to, root: { ...body } };
  }
  function pose() {
    for (const i of [0, 1]) {
      const q = legAngles(body, feet[i], legs[i]);
      if (!q) return "Outside leg reach";
      angles.splice(1 + i * 6, 6, ...q);
      const arm = 13 + i * 3;
      angles[arm] = clamp(
        ((feet[i].z - body.z - legs[i].z) * 0.34) / scale,
        -33,
        33,
      );
      angles[arm + 1] = i === 0 ? 14 : -14;
      angles[arm + 2] = -19;
    }
    for (const { hinge: h } of model.items) {
      if (!h) continue;
      // Invert the joint gear ratio so commanded and rendered angles agree.
      const input = angles[h.id] / (h.gain ?? 1);
      if (!Number.isFinite(input) || Math.abs(input) > (h.limit ?? 180))
        return "Joint limit · " + (h.label || h.id);
      angles[h.id] = input;
    }
    const next = model.items.map(({ hinge: h }) =>
      h ? (angles[h.id] * (h.gain ?? 1) * Math.PI) / 180 : 0,
    );
    const hit = sweep(accepted, next);
    if (hit)
      return (
        "Contact · " + model.items[hit.a].name + " · " + model.items[hit.b].name
      );
    accepted = next;
  }
  const issue = pose();
  if (issue) {
    s.phase = issue;
    s.done = true;
    angles.fill(0);
    body.y = 0;
  }
  function interact(i: number, prev: Point, dt: number) {
    const f = feet[i],
      pad = legs[i];
    // Axis-aligned sole + pad in the level-foot IK solution.
    const x = ball.x - clamp(ball.x, f.x + pad.left, f.x + pad.right);
    const y = ball.y - clamp(ball.y, f.y, f.y + pad.height);
    const z = ball.z - clamp(ball.z, f.z + pad.heel, f.z + pad.toe);
    const len = Math.hypot(x, y, z);
    if (len >= radius || len < 0.001) return;
    const closing =
      ((f.x - prev.x) * x + (f.y - prev.y) * y + (f.z - prev.z) * z) / dt -
      (velocity.x * x + velocity.y * y + velocity.z * z);
    const impulse = (Math.max(0, closing) * 1.52) / (len * len);
    velocity.x += x * impulse;
    velocity.y += y * impulse;
    velocity.z += z * impulse;
    const sep = radius / len - 1;
    ball.x += x * sep;
    ball.y += y * sep;
    ball.z += z * sep;
    if (impulse > 0) s.contact = true;
  }
  function advanceBall(dt: number) {
    velocity.y -= 9810 * dt;
    ball.x += velocity.x * dt;
    ball.y += velocity.y * dt;
    ball.z += velocity.z * dt;
    if (ball.y <= radius) {
      ball.y = radius;
      velocity.y = velocity.y < -75 ? -velocity.y * 0.48 : 0;
      const decay = Math.max(
        0,
        1 - (430 * dt) / Math.max(1, Math.hypot(velocity.z, velocity.x)),
      );
      velocity.x *= decay;
      velocity.z *= decay;
    }
    if (Math.abs(ball.x) > 900 - radius) {
      ball.x = Math.sign(ball.x) * (900 - radius);
      velocity.x *= -0.5;
    }
    if (
      ball.z > goalZ + radius &&
      Math.abs(ball.x) < 360 - radius &&
      ball.y < 360 - radius
    )
      s.scored = true;
    const end = s.scored ? goalZ + 255 : goalZ + 360;
    if (ball.z > end - radius) {
      ball.z = end - radius;
      velocity.z *= -0.22;
    }
    if (s.scored && ball.z < goalZ + radius) {
      ball.z = goalZ + radius;
      velocity.z = 0;
    }
    s.peak = Math.max(s.peak, Math.hypot(velocity.x, velocity.y, velocity.z));
  }
  let strike: Point | undefined;
  function tick(dt: number, reading: Observation | undefined, range: number) {
    if (s.done) return;
    s.clock += dt;
    s.range = range;
    if (!strike) {
      if (range < 500) {
        s.phase = "Obstacle · holding";
        return;
      }
      if (reading) {
        aim = reading;
        seen = s.clock;
      }
      if (!aim || s.clock - seen > 0.32) {
        s.phase = "Looking for ball";
        return;
      }
      if (aim.z < body.z + 115 || Math.abs(aim.x) > 635 || aim.z > 1800) {
        s.phase = "Outside reach";
        return;
      }
    }
    const prev = feet.map((f) => ({ ...f })),
      oldBody = { ...body },
      oldAngles = angles.slice();
    elapsed += dt * pace;
    if (strike) {
      const f = feet[kick];
      const u = elapsed;
      // Pull back, swing forward, recover to the planted stance.
      const back = ease(clamp(u / 0.32, 0, 1)),
        sweep = ease(clamp((u - 0.32) / 0.157, 0, 1)),
        reset = ease(clamp((u - 0.477) / 0.48, 0, 1));
      f.z = strike.z + scale * (-54 * back + 166 * sweep - 112 * reset);
      f.y = scale * (28 * back + 7 * sweep - 35 * reset);
      body.x = strike.x - offset(kick) - offset(kick) * 0.95 * (back - reset);
      body.y = scale * (-15 - 16 * (back - reset));
      s.phase =
        u < 0.32
          ? "Planting"
          : u < 0.96
            ? "Kicking"
            : s.scored
              ? "Goal"
              : s.contact
                ? "Ball in play"
                : "Miss";
      if (u >= 0.96) {
        coast += dt;
        if (coast > 4 || Math.hypot(velocity.x, velocity.y, velocity.z) < 2) {
          s.done = true;
          if (!s.scored && s.contact) s.phase = "Shot stopped";
        }
      }
    } else if (aim) {
      s.phase = "Walking";
      if (!step) step = plan(aim);
      const { from, to, root } = step;
      const t = clamp(elapsed / 0.43, 0, 1),
        p = ease(t),
        lift = Math.sin(Math.PI * t) ** 2;
      const foot = feet[swing],
        stance = feet[other(swing)];
      foot.x = mix(from.x, to.x, p);
      foot.y = 23 * lift * scale;
      foot.z = mix(from.z, to.z, p);
      body.x = mix(
        mix(root.x, (to.x + stance.x - legs[0].x - legs[1].x) / 2, p),
        stance.x,
        lift * 0.92,
      );
      body.z = mix(root.z, (to.z + stance.z) / 2 - legs[0].z, p);
      body.y = scale * (-15 + 4 * lift);
      if (t === 1) {
        step = undefined;
        swing = other(swing);
        elapsed = 0;
        s.steps++;
        const x = aim.x - offset(kick),
          z = aim.z - approach(kick);
        if (
          feet.every(
            (f, i) =>
              Math.abs(f.z - z) < 9 && Math.abs(f.x - x - offset(i)) < 10,
          )
        )
          strike = { ...feet[kick] };
      }
    }
    const blocked = pose();
    if (blocked) {
      s.phase = blocked;
      s.done = true;
      Object.assign(body, oldBody);
      feet.forEach((f, i) => Object.assign(f, prev[i]));
      angles.splice(0, angles.length, ...oldAngles);
      return;
    }
    for (const i of [0, 1]) interact(i, prev[i], dt);
    advanceBall(dt);
  }
  let carry = 0,
    pace = 1;
  return {
    s,
    advance(dt: number, reading?: Observation, range = Infinity, rate = 1) {
      pace = clamp(rate, 0.25, 1.5);
      carry += dt;
      while (carry >= 1 / 240) {
        tick(1 / 240, reading, range);
        carry -= 1 / 240;
      }
      return s;
    },
  };
}
