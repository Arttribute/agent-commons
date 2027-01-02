import {
  Vector3 as V,
  Matrix3,
  Quaternion,
  Box3,
  Euler,
  MathUtils,
} from "three";
import type { Model3D, Triple } from "../../lib/code-lab/model.ts";
import { worldMatrix } from "../../lib/code-lab/assembly.ts";

export type FlightSpec = {
  type: "plane" | "quad";
  massG: number;
  thrustN: number;
  powerW: number;
  energyWh: number;
  cgOffset?: Triple;
  liftSlope?: number;
  stallDeg?: number;
  drag?: number;
  pitchSpeed?: number;
};
export type Pilot = {
  throttle: number;
  roll: number;
  pitch: number;
  yaw: number;
  flaps: number;
  wind: number;
  powerLoss: boolean;
  failed: number;
};
export const gravity = 9.80665,
  air = 1.225,
  stepTime = 1 / 180;
const { clamp, degToRad, radToDeg } = MathUtils;
// Body and world use a right-handed Y-up frame. Nose +Z, starboard -X.
// SI units within the simulation. Stored dimensions in mm and masses in g.
export function remoteParts(model: Model3D) {
  const set = new Set<number>();
  model.items.forEach((part, i) => {
    let p = part;
    for (let level = 0; level <= 12 && p; level++) {
      if (p.flightRole === "remote") {
        set.add(i);
        break;
      }
      if (!p.parent) break;
      p = model.items[p.parent - 1];
    }
  });
  return set;
}
function fraction(points?: number[][]) {
  if (!points) return 1;
  let double = 0;
  const xs = points.map((v) => v[0]),
    zs = points.map((v) => v[1]);
  for (const [i, [x, z]] of points.entries()) {
    const b = points[(i + 1) % points.length];
    double += x * b[1] - z * b[0];
  }
  return (
    (Math.abs(double) * 0.5) /
    ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs)))
  );
}
export type AircraftWiring = {
  motor: boolean[];
  controls: { side: number; drive: number; source: number }[];
  requireSurfaces: boolean;
};
export function airframe(
  model: Model3D,
  spec: FlightSpec,
  wiring?: AircraftWiring,
) {
  const quad = spec.type === "quad",
    remote = remoteParts(model);
  const mass = spec.massG / 1000;
  const bodies = model.items.flatMap((p, i) => {
    if (remote.has(i) || p.opened) return [];
    const world = worldMatrix(model, i);
    const position = new V().setFromMatrixPosition(world).multiplyScalar(0.001);
    const size = new V(...p.size).multiplyScalar(0.001);
    const axis = new Matrix3().setFromMatrix4(world);
    const bounds = new Box3();
    const corners: V[] = [];
    for (const x of [-0.5, 0.5])
      for (const y of [-0.5, 0.5])
        for (const z of [-0.5, 0.5]) {
          const point = new V(x, y, z)
            .multiply(size)
            .applyMatrix3(axis)
            .add(position);
          bounds.expandByPoint(point);
          corners.push(point);
        }
    const dims = size.toArray().sort((a, b) => b - a);
    const weight =
      p.massG ?? Math.max(0.5, Math.min(20, size.x * size.y * size.z * 1e5));
    return [
      {
        p,
        i,
        weight,
        size,
        axis,
        position,
        bounds,
        corners,
        area: dims[0] * dims[1] * fraction(p.outline),
      },
    ];
  });
  const wings = bodies.filter((b) => b.p.flightRole === "wing");
  const rotors = bodies.filter((b) => b.p.flightRole === "propeller");
  if (rotors.length !== (quad ? 4 : 1))
    throw Error(
      quad
        ? "Mark four rotor centres in Motion."
        : "Mark one propeller centre in Motion.",
    );
  const total = bodies.reduce((s, b) => s + b.weight, 0);
  const cg = new V(...(spec.cgOffset ?? [0, 0, 0])).multiplyScalar(0.001);
  for (const b of bodies) cg.addScaledVector(b.position, b.weight / total);
  const inertia = new Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0);
  const limits = new Box3();
  const points: V[] = [];
  for (const b of bodies) {
    const m = (b.weight / total) * mass;
    const { x, y, z } = b.position.sub(cg);
    const xx = b.size.x ** 2,
      yy = b.size.y ** 2,
      zz = b.size.z ** 2;
    // Oriented cuboid inertia plus the parallel-axis tensor.
    const self = b.axis
      .clone()
      .multiply(new Matrix3().set(yy + zz, 0, 0, 0, xx + zz, 0, 0, 0, xx + yy))
      .multiply(b.axis.clone().transpose())
      .multiplyScalar(m / 12);
    const offset = new Matrix3()
      .set(
        y * y + z * z,
        -x * y,
        -x * z,
        -x * y,
        x * x + z * z,
        -y * z,
        -x * z,
        -y * z,
        x * x + y * y,
      )
      .multiplyScalar(m);
    for (let i = 0; i < 9; i++)
      inertia.elements[i] += self.elements[i] + offset.elements[i];
    for (const v of b.corners) points.push(v.sub(cg));
    limits.union(b.bounds);
  }
  const extent = limits.getSize(new V());
  if (inertia.determinant() < 1e-20 || !Number.isFinite(total))
    throw Error("Check dimensions and masses.");
  const area = wings.reduce((s, w) => s + w.area, 0);
  const span = wings
    .reduce((b, w) => b.union(w.bounds), new Box3())
    .getSize(new V()).x;
  const ar = area ? (span * span) / area : 0;
  const tail = bodies.filter((b) => b.p.flightRole === "tail");
  const fin = bodies.filter((b) => b.p.flightRole === "fin");
  if (
    !quad &&
    (!wings.length || area < 0.0001 || ar < 0.2 || !tail.length || !fin.length)
  )
    throw Error("Mark a horizontal wing, tail and vertical fin in Motion.");
  if (
    quad &&
    rotors.some((b) => Math.hypot(b.position.x, b.position.z) < 0.005)
  )
    throw Error("Separate the four rotor centres from the centre of mass.");
  const maxLift =
    0.32 + (spec.liftSlope ?? 4.8) * degToRad(spec.stallDeg ?? 14);
  const stall = quad
    ? 0
    : Math.sqrt((2 * mass * gravity) / (air * area * maxLift));
  const hover =
    100 * Math.sqrt((mass * gravity) / (rotors.length * spec.thrustN));
  const inv = inertia.clone().invert();
  const enabled = rotors.map((_, i) => wiring?.motor[i] ?? true);
  function channel(id: number, side = 0) {
    if (!wiring || quad || id === 1) return id;
    const servos = wiring.controls.filter((c) => c.drive === id);
    if (!servos.length && !wiring.requireSurfaces) return id;
    const split =
      (id === 2 || id === 5) && (wiring.requireSurfaces || servos.length > 1);
    return (
      servos.find((c) => !split || c.side === Math.sign(side))?.source ?? 0
    );
  }
  const fault =
    enabled.includes(false) ||
    !!wiring?.controls.some((c) => c.source !== c.drive) ||
    (!!wiring?.requireSurfaces &&
      [2, 3, 4, 5].some((i) => !channel(i, 1) || !channel(i, -1)));
  const source = model.items.map((p, i) =>
    !p.hinge || remote.has(i)
      ? (p.hinge?.id ?? 0)
      : channel(p.hinge.id, worldMatrix(model, i).elements[12]),
  );
  return {
    enabled,
    source,
    channel,
    fault,
    quad,
    spec,
    remote,
    rotors,
    wings,
    fin,
    tail,
    ar,
    area,
    span,
    extent,
    cg,
    points,
    mass,
    inertia,
    inv,
    stall,
    hover,
  };
}
export type Frame = ReturnType<typeof airframe>;
export type Launch = "Cruise" | "Slow flight" | "Hover" | "Drop";
export function launch(f: Frame, mode: Launch) {
  const pos = new V(0, mode === "Drop" ? 12 : f.quad ? 8 : 35, 0);
  const vel = new V(
    0,
    0,
    f.quad ? 0 : f.stall * (mode === "Slow flight" ? 0.8 : 1.55),
  );
  const orientation = new Quaternion().setFromAxisAngle(
    new V(1, 0, 0),
    degToRad(mode === "Slow flight" ? -19 : f.quad ? 0 : -3),
  );
  const pilot: Pilot = {
    throttle: f.quad ? Math.min(100, f.hover) : 52,
    roll: 0,
    pitch: 0,
    yaw: 0,
    flaps: 0,
    wind: 0,
    powerLoss: mode === "Drop",
    failed: -1,
  };
  return {
    pos,
    vel,
    orientation,
    rates: new V(),
    pilot,
    time: 0,
    energy: f.spec.energyWh * 3600,
    motors: f.rotors.map((_, i) =>
      pilot.powerLoss || !f.enabled[i] ? 0 : pilot.throttle / 100,
    ),
    thrust: 0,
    power: 0,
    lift: 0,
    alpha: 0,
    airSpeed: vel.length(),
    load: 0,
    stalled: false,
    contact: "",
    verticalImpact: 0,
  };
}
export type FlightState = ReturnType<typeof launch>;
const up = new V(0, 1, 0);
// Fixed-step rigid-body equations. Motor commands set target speeds, never body pose.
export function advance(f: Frame, s: FlightState) {
  if (s.contact) return;
  const { spec, mass, quad } = f,
    { pilot, orientation: q, rates: w } = s,
    dt = stepTime;
  const v = s.vel
    .clone()
    .sub(new V(pilot.wind, 0, 0))
    .applyQuaternion(q.clone().invert());
  const force = new V(),
    torque = new V();
  const at = (r: V, F: V) => {
    force.add(F);
    torque.add(new V().crossVectors(r, F));
  };
  const local = (r: V) => new V().crossVectors(w, r).add(v);
  s.alpha = radToDeg(Math.atan2(-v.y, v.z));
  s.airSpeed = v.length();
  s.stalled = !quad && Math.abs(s.alpha) > (spec.stallDeg ?? 14);
  s.power = 0;
  s.thrust = 0;
  s.lift = 0;
  const inputs = [
    0,
    pilot.throttle,
    pilot.roll,
    pilot.pitch,
    pilot.yaw,
    pilot.flaps,
  ];
  const directed = (id: number, side = 0) => inputs[f.channel(id, side)] ?? 0;
  const pitch = directed(3),
    roll = pilot.roll,
    yaw = directed(4);
  const base = clamp(pilot.throttle / 100, 0, 1);
  const euler = new Euler().setFromQuaternion(q, "YXZ");
  // Virtual stabilizer. Mix desired body torques across measured rotor arms.
  const desired = new V(
    (degToRad(-pitch) - euler.x) * 32 - w.x * 8,
    (-degToRad(yaw) * 2 - w.y) * 5,
    (degToRad(roll) - euler.z) * 32 - w.z * 8,
  ).applyMatrix3(f.inertia);
  // Feed forward the static centre-of-mass offset before mixing attitude corrections.
  if (quad)
    for (const r of f.rotors) {
      desired.x += spec.thrustN * base * base * r.position.z;
      desired.z -= spec.thrustN * base * base * r.position.x;
    }
  const armX = f.rotors.reduce((n, r) => n + r.position.z ** 2, 0);
  const armZ = f.rotors.reduce((n, r) => n + r.position.x ** 2, 0);
  f.rotors.forEach((rotor, i) => {
    const r = rotor.position;
    const dir = Math.sign(rotor.p.hinge?.gain ?? (i % 2 ? 1 : -1)) || 1;
    const mix =
      quad && base > 0.02
        ? ((-r.z * desired.x) / Math.max(1e-6, armX) +
            (r.x * desired.z) / Math.max(1e-6, armZ) -
            (dir * desired.y) / (4 * 0.014)) /
          spec.thrustN
        : 0;
    const speed =
      !f.enabled[i] || pilot.powerLoss || pilot.failed === i || s.energy <= 0
        ? 0
        : Math.sqrt(clamp(base * base + mix, 0, 1));
    const n = s.motors[i] + (speed - s.motors[i]) * (1 - Math.exp(-dt / 0.085));
    s.motors[i] = n;
    // Static bench coefficient with an approximate axial inflow loss on a tractor prop.
    const inflow = quad
      ? 1
      : clamp(
          1 - Math.max(0, v.z) / Math.max(1, (spec.pitchSpeed ?? 26) * n),
          0,
          1,
        );
    const thrust = spec.thrustN * n * n * inflow;
    s.thrust += thrust;
    if (speed > 0) s.power += spec.powerW * n * n * n;
    at(r, quad ? new V(0, thrust, 0) : new V(0, 0, thrust));
    if (quad) torque.y -= dir * thrust * 0.014;
    else torque.z -= dir * thrust * 0.007;
  });
  if (quad) {
    const area = Math.max(0.002, f.extent.x * f.extent.z * 0.19);
    force.addScaledVector(
      v,
      -0.5 * air * (spec.drag ?? 0.95) * area * v.length(),
    );
    torque.addScaledVector(w.clone().applyMatrix3(f.inertia), -0.7);
  } else {
    const stall = degToRad(spec.stallDeg ?? 14);
    const pitchAngle = degToRad(pitch),
      rudder = degToRad(yaw);
    const panel = (r: V, area: number, tail: boolean, flap: number) => {
      const u = local(r),
        speed = Math.hypot(u.z, u.y);
      if (speed < 0.0001) return;
      const a = Math.atan2(-u.y, u.z);
      const p = 0.5 * air * speed * speed * area;
      const cl = tail
        ? 3.3 * (a - 0.66 * pitchAngle)
        : 0.32 + (spec.liftSlope ?? 4.8) * a + flap;
      const blend = clamp((Math.abs(a) - stall) / 0.23, 0, 1);
      const lift =
        p * (clamp(cl, -1.55, 1.75) * (1 - blend) + Math.sin(2 * a) * blend);
      const cd =
        (tail ? 0.022 : (spec.drag ?? 0.043)) +
        (lift / p) ** 2 / (Math.PI * (tail ? 4 : f.ar) * 0.79) +
        1.4 * Math.sin(a) ** 2 * blend +
        0.12 * Math.abs(flap);
      const drag = p * cd;
      s.lift += lift;
      at(
        r,
        new V(
          0,
          (lift * u.z - drag * u.y) / speed,
          (-lift * u.y - drag * u.z) / speed,
        ),
      );
    };
    for (const wing of f.wings) {
      const r = wing.position.clone();
      const width = wing.bounds.max.x - wing.bounds.min.x;
      r.z += 0.23 * (wing.bounds.max.z - wing.bounds.min.z);
      for (const side of [-1, 1]) {
        const cp = r.clone();
        cp.x += side * width * 0.25;
        panel(
          cp,
          wing.area * 0.5,
          false,
          0.65 * degToRad(directed(5, cp.x)) +
            Math.sign(cp.x) * degToRad(directed(2, cp.x)) * 0.75,
        );
      }
    }
    for (const b of f.tail) panel(b.position, b.area, true, 0);
    for (const b of f.fin) {
      const u = local(b.position);
      const beta = Math.atan2(u.x, Math.abs(u.z));
      at(
        b.position,
        new V(
          0.5 *
            air *
            (u.x ** 2 + u.z ** 2) *
            b.area *
            clamp(-2.8 * beta + 1.45 * rudder, -1.2, 1.2),
          0,
          0,
        ),
      );
    }
    force.x -= 0.5 * air * 0.07 * v.x * Math.abs(v.x);
    torque.addScaledVector(w.clone().applyMatrix3(f.inertia), -0.3);
  }
  s.load = force.length() / (mass * gravity);
  s.energy = Math.max(0, s.energy - s.power * dt);
  const angular = torque
    .sub(new V().crossVectors(w, w.clone().applyMatrix3(f.inertia)))
    .applyMatrix3(f.inv);
  if (
    !Number.isFinite(angular.lengthSq() + force.lengthSq()) ||
    angular.length() > 8000 ||
    w.length() > 60 ||
    s.airSpeed > 200
  ) {
    s.contact = "Outside model limits";
    return;
  }
  w.addScaledVector(angular, dt);
  if (w.lengthSq() > 1e-15)
    q.multiply(
      new Quaternion().setFromAxisAngle(w.clone().normalize(), w.length() * dt),
    ).normalize();
  s.vel.addScaledVector(force.applyQuaternion(q), dt / mass);
  s.vel.y -= gravity * dt;
  s.pos.addScaledVector(s.vel, dt);
  s.time += dt;
  if (s.pos.y < f.extent.length() + 1) {
    const vertical = up.clone().applyQuaternion(q.clone().invert());
    let low = 0;
    for (const corner of f.points) low = Math.min(low, corner.dot(vertical));
    if (s.pos.y + low <= 0) {
      s.pos.y = -low;
      s.verticalImpact = s.vel.y;
      s.contact = "Ground contact";
    }
  }
}

// Find level-flight starting inputs by balancing vertical and forward forces
// and pitch moment. Correct prop torque with a small aileron bias. The solver
// only runs at launch and never holds the aircraft in place during flight.
export function trimmed(f: Frame, mode: Launch) {
  const s = launch(f, mode);
  if (f.fault || f.quad || mode !== "Cruise") return s;
  let roll = 0;
  function sample(alpha: number, throttle: number, pitch: number) {
    const a = launch(f, "Cruise");
    a.orientation.setFromAxisAngle(new V(1, 0, 0), -alpha);
    a.pilot.pitch = pitch;
    a.pilot.throttle = throttle;
    a.pilot.roll = roll;
    a.motors.fill(throttle / 100);
    return a;
  }
  function residual(alpha: number, throttle: number, pitch: number) {
    const a = sample(alpha, throttle, pitch);
    advance(f, a);
    return new V(a.vel.y, a.vel.z - s.vel.z, a.rates.x).multiplyScalar(
      1 / stepTime,
    );
  }
  const params = new V(0.055, 68, 0);
  for (let i = 0; i < 7; i++) {
    const { x, y, z } = params;
    const e = residual(x, y, z);
    const j = new Matrix3();
    const da = residual(x + 0.0001, y, z)
        .sub(e)
        .multiplyScalar(10000),
      db = residual(x, y + 0.01, z)
        .sub(e)
        .multiplyScalar(100),
      dc = residual(x, y, z + 0.01)
        .sub(e)
        .multiplyScalar(100);
    j.set(da.x, db.x, dc.x, da.y, db.y, dc.y, da.z, db.z, dc.z);
    if (Math.abs(j.determinant()) < 1e-9) return s;
    params.sub(e.applyMatrix3(j.invert()));
    if (
      params.x < -0.4 ||
      params.x > 0.5 ||
      params.y > 100 ||
      params.y < 0 ||
      Math.abs(params.z) > 20
    )
      return s;
    const a = sample(params.x, params.y, params.z);
    advance(f, a);
    const b = sample(params.x, params.y, params.z);
    b.pilot.roll += 0.1;
    advance(f, b);
    const slope = (b.rates.z - a.rates.z) * 10;
    if (Math.abs(slope) > 1e-9) roll = clamp(roll - a.rates.z / slope, -20, 20);
  }
  return sample(params.x, params.y, params.z);
}
