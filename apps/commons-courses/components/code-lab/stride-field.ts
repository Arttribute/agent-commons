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

export function legAngles(body: Point, foot: Point, side: number) {
  const dx = foot.x - body.x - side * 36,
    dz = foot.z - body.z;
  const down = 297 + body.y - foot.y;
  const roll = Math.atan2(dx, down);
  const dy = Math.hypot(down, dx) - 93;
  const half = Math.acos(clamp(Math.hypot(dy, dz) / 204, 0, 1));
  const hip = -Math.atan2(dz, dy) - half;
  return [0, roll, hip, 2 * half, -hip - 2 * half, -roll].map(
    (v) => (v * 180) / Math.PI,
  );
}
export type Observation = { x: number; z: number };
export function football(startX = 120, startZ = 895) {
  const ball = at(startX, radius, startZ),
    velocity = at(),
    body = at(0, -15, 0);
  const feet = [at(36), at(-36)];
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
  const offset = (i: number) => (i === 0 ? 36 : -36);
  function plan(a: Observation) {
    if (kick < 0) kick = a.x >= 0 ? 0 : 1;
    const endX = a.x - offset(kick),
      endZ = a.z - 171;
    const anchor = feet[other(swing)];
    const from = { ...feet[swing] };
    const targetX = anchor.x - offset(other(swing));
    const to = at(
      clamp(endX, targetX - 23, targetX + 23) + offset(swing),
      0,
      clamp(endZ, anchor.z - 18, anchor.z + 69),
    );
    // Separate the feet during a side step. Move the leading leg first.
    if ((to.x - anchor.x) * Math.sign(offset(swing)) < 72)
      to.x = anchor.x + 2 * offset(swing);
    return { from, to, root: { ...body } };
  }
  function pose() {
    for (const i of [0, 1]) {
      const q = legAngles(body, feet[i], i === 0 ? 1 : -1);
      angles.splice(1 + i * 6, 6, ...q);
      const arm = 13 + i * 3;
      angles[arm] = clamp((feet[i].z - body.z) * 0.34, -33, 33);
      angles[arm + 1] = i === 0 ? 14 : -14;
      angles[arm + 2] = -19;
    }
  }
  pose();
  function interact(i: number, prev: Point, dt: number) {
    const f = feet[i];
    // Axis-aligned sole + pad in the level-foot IK solution.
    const x = ball.x - clamp(ball.x, f.x - 33, f.x + 33);
    const y = ball.y - clamp(ball.y, f.y, f.y + 11);
    const z = ball.z - clamp(ball.z, f.z - 42, f.z + 70);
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
    const prev = feet.map((f) => ({ ...f }));
    elapsed += dt;
    if (strike) {
      const f = feet[kick];
      const u = elapsed;
      // Pull back, swing forward, recover to the planted stance.
      const back = ease(clamp(u / 0.32, 0, 1)),
        sweep = ease(clamp((u - 0.32) / 0.157, 0, 1)),
        reset = ease(clamp((u - 0.477) / 0.48, 0, 1));
      f.z = strike.z - 54 * back + 166 * sweep - 112 * reset;
      f.y = 28 * back + 7 * sweep - 35 * reset;
      body.x = strike.x - offset(kick) - offset(kick) * 0.95 * (back - reset);
      body.y = -15 - 16 * (back - reset);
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
      foot.y = 23 * lift;
      foot.z = mix(from.z, to.z, p);
      body.x = mix(
        mix(root.x, (to.x + stance.x) / 2, p),
        stance.x,
        lift * 0.92,
      );
      body.z = mix(root.z, (to.z + stance.z) / 2, p);
      body.y = -15 + 4 * lift;
      if (t === 1) {
        step = undefined;
        swing = other(swing);
        elapsed = 0;
        s.steps++;
        const x = aim.x - offset(kick),
          z = aim.z - 171;
        if (
          feet.every(
            (f, i) =>
              Math.abs(f.z - z) < 9 && Math.abs(f.x - x - offset(i)) < 10,
          )
        )
          strike = { ...feet[kick] };
      }
    }
    for (const i of [0, 1]) interact(i, prev[i], dt);
    advanceBall(dt);
    pose();
  }
  let carry = 0;
  return {
    s,
    advance(dt: number, reading?: Observation, range = Infinity) {
      carry += dt;
      while (carry >= 1 / 240) {
        tick(1 / 240, reading, range);
        carry -= 1 / 240;
      }
      return s;
    },
  };
}
