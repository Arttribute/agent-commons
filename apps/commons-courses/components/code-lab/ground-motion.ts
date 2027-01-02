// Flat-ground test stand. Lengths in mm, angles in radians, time in s.
// The bicycle model constrains the rear axle to roll along its heading.
// Contact is tested against the full, rotated vehicle envelope before each
// step. No motor torque, tyre slip, vertical suspension or impact loads.
export type Pose = { x: number; z: number; yaw: number };
export type Block = Pose & {
  name: string;
  halfX: number;
  halfZ: number;
  round?: boolean;
};
export type Terrain = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocks: Block[];
  grip: number;
};
export type Car = {
  width: number;
  length: number;
  base: number;
  radius: number;
};
export type Driver = {
  throttle: number;
  steer: number;
  rpm: number;
  assist: boolean;
  steerLimit?: number; // degrees, zero if the steering actuator is offline
};
const clamp = (n: number, m: number) => Math.max(-m, Math.min(m, n));
const step = 1 / 180;
const rad = Math.PI / 180;
const corner = (angle: number) => [Math.sin(angle), Math.cos(angle)] as const;

export function contact(p: Pose, car: Car, world: Terrain) {
  const [s, c] = corner(p.yaw),
    w = car.width / 2,
    l = car.length / 2;
  const dx = Math.abs(c) * w + Math.abs(s) * l,
    dz = Math.abs(s) * w + Math.abs(c) * l;
  if (
    p.x - dx < world.minX ||
    p.x + dx > world.maxX ||
    p.z - dz < world.minZ ||
    p.z + dz > world.maxZ
  )
    return "Edge stop";
  for (const b of world.blocks) {
    const x = b.x - p.x,
      z = b.z - p.z;
    if (
      Math.abs(x) > dx + b.halfX + b.halfZ ||
      Math.abs(z) > dz + b.halfX + b.halfZ
    )
      continue;
    const u = Math.abs(c * x - s * z),
      v = Math.abs(s * x + c * z);
    if (b.round) {
      if (Math.hypot(Math.max(0, u - w), Math.max(0, v - l)) < b.halfX)
        return b.name;
      continue;
    }
    // Separating axes from both rectangles, including oblique contact.
    const [sb, cb] = corner(b.yaw);
    const a = Math.abs(c * cb + s * sb),
      d = Math.abs(c * sb - s * cb);
    if (
      u < w + a * b.halfX + d * b.halfZ &&
      v < l + a * b.halfZ + d * b.halfX &&
      Math.abs(cb * x - sb * z) < b.halfX + a * w + d * l &&
      Math.abs(sb * x + cb * z) < b.halfZ + a * l + d * w
    )
      return b.name;
  }
}

// Exact intersection of an ideal horizontal range beam with the scene.
export function range(p: Pose, world: Terrain) {
  const [s, c] = corner(p.yaw);
  let distance = 4000;
  function slab(x: number, v: number, low: number, high: number) {
    if (Math.abs(v) < 1e-9)
      return x < low || x > high
        ? [Infinity, -Infinity]
        : [-Infinity, Infinity];
    const a = (low - x) / v,
      b = (high - x) / v;
    return [Math.min(a, b), Math.max(a, b)];
  }
  distance = Math.min(
    distance,
    slab(p.x, s, world.minX, world.maxX)[1],
    slab(p.z, c, world.minZ, world.maxZ)[1],
  );
  for (const b of world.blocks) {
    const x = p.x - b.x,
      z = p.z - b.z;
    if (b.round) {
      const lateral = c * x - s * z,
        forward = -s * x - c * z;
      if (Math.abs(lateral) > b.halfX) continue;
      const span = Math.sqrt(Math.max(0, b.halfX ** 2 - lateral ** 2));
      if (forward + span >= 0)
        distance = Math.min(distance, Math.max(0, forward - span));
    } else {
      const [sb, cb] = corner(b.yaw);
      const a = slab(cb * x - sb * z, cb * s - sb * c, -b.halfX, b.halfX);
      const d = slab(sb * x + cb * z, sb * s + cb * c, -b.halfZ, b.halfZ);
      const entry = Math.max(0, a[0], d[0]);
      if (entry <= Math.min(a[1], d[1])) distance = Math.min(distance, entry);
    }
  }
  return Math.max(0, distance);
}
const fresh = () => ({
  x: 0,
  z: 0,
  yaw: 0,
  speed: 0,
  steer: 0,
  turn: 0,
  elapsed: 0,
  travel: 0,
  hits: 0,
  last: "",
  impact: 0,
  near: 0,
  avoiding: false,
});
export function groundMotion(car: Car, world: Terrain) {
  const state = fresh();
  let lag = 0,
    blocked = 0,
    back = 0,
    direction = 1,
    turnTime = 0,
    lastCheck = -1;
  function beam(angle = 0, side = 0) {
    const [s, c] = corner(state.yaw);
    return range(
      {
        x: state.x + car.length * 0.5 * s + side * c,
        z: state.z + car.length * 0.5 * c - side * s,
        yaw: state.yaw + angle,
      },
      world,
    );
  }
  function check(assist: boolean, cruise: number) {
    state.near = beam();
    if (!assist || cruise <= 0) {
      back = turnTime = 0;
      return;
    }
    const stop = Math.min(
      state.near,
      beam(0, -car.width * 0.48),
      beam(0, car.width * 0.48),
    );
    const margin = state.speed ** 2 / (2 * world.grip * 9810);
    if (back > 0) return;
    if (blocked || stop < car.length * 0.45 + margin) {
      back = (car.length * 0.86) / Math.max(1, cruise);
      turnTime = (car.base * 1.4) / Math.max(1, cruise);
    }
    if (stop < car.length * 1.8 + margin && turnTime <= 0) {
      direction = beam(0.87) > beam(-0.87) ? 1 : -1;
      turnTime = (car.base * 1.46) / Math.max(1, cruise);
    }
  }
  function tick(d: Driver) {
    state.elapsed += step;
    const cruise =
      (clamp(d.throttle, 1) * d.rpm * 2 * Math.PI * car.radius) / 60;
    if (state.elapsed - lastCheck >= 0.045 || !d.assist) {
      check(d.assist, cruise);
      lastCheck = state.elapsed;
    }
    const reversing = back > 0;
    state.avoiding = reversing || turnTime > 0;
    const steer = clamp(
      state.avoiding ? (reversing ? -direction : direction) * 32 : d.steer,
      Math.max(0, Math.min(35, d.steerLimit ?? 35)),
    );
    if (reversing) back -= step;
    else if (turnTime > 0) turnTime -= step;
    state.steer += clamp(steer * rad - state.steer, step * 180 * rad);
    const curvature = Math.tan(state.steer) / car.base;
    const traction = 9810 * world.grip;
    const target = clamp(
      reversing ? -cruise : cruise,
      Math.sqrt(traction / Math.max(1e-10, Math.abs(curvature))),
    );
    if (Math.sign(target) !== blocked) blocked = 0;
    const accel = Math.min(traction, Math.max(120, car.radius * 52));
    state.speed += clamp(
      (blocked ? 0 : target) - state.speed,
      step * (target * state.speed > 0 ? accel : traction),
    );
    const ds = state.speed * step;
    // Limit translation of any corner, even at full steering lock.
    const slices = Math.ceil(
      (Math.abs(ds) * (1 + Math.abs(curvature) * (car.width + car.length))) /
        Math.max(0.08, Math.min(car.width, car.length) * 0.08),
    );
    for (let k = 0; k < slices; k++) {
      const travel = ds / slices,
        dy = travel * curvature;
      const [s, c] = corner(state.yaw + dy / 2);
      const next = {
        x: state.x + travel * s + car.base * 0.5 * dy * c,
        z: state.z + travel * c - car.base * 0.5 * dy * s,
        yaw: state.yaw + dy,
      };
      const obstacle = contact(next, car, world);
      if (obstacle) {
        if (!blocked) {
          state.hits++;
          state.last = obstacle;
          state.impact = state.elapsed;
          blocked = Math.sign(ds);
        }
        state.speed = 0;
        break;
      }
      Object.assign(state, next);
      state.travel += Math.abs(travel);
      state.turn += travel / car.radius;
    }
  }
  return {
    state,
    reset() {
      Object.assign(state, fresh());
      lag = blocked = back = turnTime = 0;
      direction = 1;
      lastCheck = -1;
    },
    advance(dt: number, d: Driver) {
      lag += Math.min(0.1, Math.max(0, dt));
      while (lag >= step) {
        tick(d);
        lag -= step;
      }
      return state;
    },
  };
}
