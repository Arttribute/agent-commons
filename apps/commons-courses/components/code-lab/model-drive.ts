import * as T from "three";
import {
  groundMotion,
  type Driver,
  type Pose,
  type Terrain,
  type Car,
} from "./ground-motion.ts";
import type { scaleSetting } from "./model-setting.ts";
import type { makeObject } from "./model-objects.ts";
import type { ModelItem } from "../../lib/code-lab/model.ts";

export type DriveSettings = Driver & {
  course: boolean;
  follow: boolean;
  run: number;
};
export const initialDrive: DriveSettings = {
  course: true,
  assist: false,
  throttle: 0.72,
  steer: 0,
  rpm: 95,
  follow: true,
  run: 0,
};
export const driven = (item: ModelItem) =>
  !!item.motion?.drive && item.motion.effect === "spin";
export const steeringJoint = (item: ModelItem) =>
  item.hinge?.axis === "y" && /steer/i.test(item.hinge.label || "");

// Motor signals count from zero in motion data. Actuator assignments and
// Joint IDs start at one. Stop the shared drivetrain if a bound wheel
// loses its power or signal. Unassigned classroom models stay drivable.
export function driveLimits(
  items: ModelItem[],
  motors?: ReadonlySet<number>,
  joints?: ReadonlySet<number>,
) {
  const stopped = items.some(
    (p) =>
      driven(p) &&
      p.motion?.signal === "motor" &&
      motors?.has(p.motion.channel + 1),
  );
  const steerLimit = items.filter(steeringJoint).reduce((limit, p) => {
    const h = p.hinge!;
    return joints?.has(h.id) ? 0 : Math.min(limit, h.limit ?? 35);
  }, 35);
  return { stopped, steerLimit };
}
type Node = ReturnType<typeof makeObject>;
type Ground = ReturnType<typeof scaleSetting>;

export function drivingRig(
  nodes: Node[],
  bounds: T.Box3,
  stage: Ground,
  options: DriveSettings,
) {
  const size = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3());
  const wheels = nodes
    .filter((n) => driven(n.part))
    .map((n) => {
      const axis = n.part.motion!.axis;
      const position = n.joint.getWorldPosition(new T.Vector3()).sub(center);
      const dir = new T.Vector3();
      dir[axis] = 1;
      dir.transformDirection(n.root.matrixWorld);
      const radius = Math.max(
        0.005,
        Math.min(...n.part.size.filter((_, k) => "xyz"[k] !== axis)) / 2,
      );
      return { n, axis, position, dir, radius };
    });
  if (!wheels.length) return;
  const xs = wheels.map((w) => w.position.x),
    zs = wheels.map((w) => w.position.z);
  const wheelbase = Math.max(...zs) - Math.min(...zs);
  const track = Math.max(...xs) - Math.min(...xs);
  const car = {
    length: Math.max(0.1, size.z),
    width: Math.max(0.1, size.x),
    base: Math.max(0.1, wheelbase > 1 ? wheelbase : size.z * 0.63),
    radius: wheels.reduce((v, w) => v + w.radius, 0) / wheels.length,
  };
  const world = {
    ...stage.terrain,
    blocks: [
      ...stage.terrain.blocks,
      ...(options.course ? stage.courseBlocks : []),
    ],
  };
  const solver = groundMotion(car, world);
  const steering = nodes.filter((n) => steeringJoint(n.part));
  const history: Pose[] = [];
  let last = 0,
    elapsed = 0;
  stage.course.visible = options.course;
  let lastCamera = new T.Vector3();
  function drive(
    dt: number,
    controls: DriveSettings,
    sample?: (p: ModelItem) => number,
  ) {
    const input = { ...controls };
    if (sample) {
      // Take motor speeds from the actual circuit. Independently driven
      // left/right channels turn the chassis without an automatic helper.
      const rates = wheels.map(
        ({ n, dir }) =>
          sample(n.part) *
          (n.part.motion!.reverse ? -1 : 1) *
          (dir.x < -0.5 ? -1 : 1),
      );
      input.throttle = rates.reduce((a, b) => a + b, 0) / rates.length;
      input.assist = false;
      input.steer = 0;
      if (track > 1 && Math.abs(input.throttle) > 0.001) {
        const average = (left: boolean) => {
          const group = rates.filter(
            (_, i) => xs[i] > (Math.max(...xs) + Math.min(...xs)) / 2 === left,
          );
          return group.reduce((a, b) => a + b, 0) / group.length;
        };
        input.steer =
          (Math.atan(
            ((average(false) - average(true)) * car.base) /
              (track * input.throttle),
          ) *
            180) /
          Math.PI;
      }
    }
    const before = solver.state.turn;
    const s = solver.advance(dt, input);
    const angle = s.steer;
    const curvature = Math.tan(angle) / car.base;
    for (const w of wheels) {
      w.n.angle =
        (w.n.angle +
          (((s.turn - before) * car.radius) / w.radius) *
            (1 - curvature * w.position.x) *
            (w.dir.x < -0.5 ? -1 : 1)) %
        (2 * Math.PI);
      w.n.joint.rotation[w.axis] = w.n.angle;
    }
    for (const n of steering) n.joint.rotation.y = angle;
    stage.contactShadow.position.set(s.x, 0.24, s.z);
    stage.contactShadow.rotation.order = "YXZ";
    stage.contactShadow.rotation.y = s.yaw;
    const follow = controls.follow
      ? new T.Vector3(s.x, 0, s.z)
      : new T.Vector3();
    const delta = follow.clone().sub(lastCamera);
    lastCamera = follow;
    if (s.elapsed - last > 0.09 || history.length === 0) {
      last = s.elapsed;
      const prev = history.at(-1);
      if (!prev || Math.hypot(s.x - prev.x, s.z - prev.z) > 2)
        history.push({ x: s.x, z: s.z, yaw: s.yaw });
      if (history.length > 350) history.shift();
    }
    const output = elapsed <= s.elapsed;
    if (output) elapsed = s.elapsed + 0.08;
    return { s, delta, output };
  }
  return {
    drive,
    history,
    world,
    center,
    car,
    state: solver.state,
    release() {
      stage.course.visible = false;
      stage.contactShadow.position.set(0, 0.24, 0);
      stage.contactShadow.rotation.y = 0;
      for (const n of steering) n.joint.rotation.y = 0;
      for (const w of wheels) {
        w.n.angle = 0;
        w.n.joint.rotation[w.axis] = 0;
      }
    },
  };
}
export type Rig = NonNullable<ReturnType<typeof drivingRig>>;

export function drawPlan(
  canvas: HTMLCanvasElement,
  world: Terrain,
  car: Car,
  s: Pose,
  history: Pose[],
) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const w = canvas.width,
    h = canvas.height;
  const span = Math.max(550, car.length * 7, car.width * 5);
  const k = h / span;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = "#122936";
  c.fillRect(0, 0, w, h);
  c.translate(w / 2, h / 2);
  c.scale(k, k);
  c.translate(-s.x, -s.z);
  c.fillStyle = "#204254";
  c.fillRect(
    world.minX,
    world.minZ,
    world.maxX - world.minX,
    world.maxZ - world.minZ,
  );
  c.lineWidth = 1 / k;
  c.strokeStyle = "#ffffff1c";
  const unit = 10 ** Math.floor(Math.log10(span / 3));
  c.beginPath();
  for (
    let i = Math.floor((s.x - w / k) / unit);
    i < (s.x + w / k) / unit;
    i++
  ) {
    c.moveTo(i * unit, s.z - span);
    c.lineTo(i * unit, s.z + span);
  }
  for (let i = Math.floor((s.z - span) / unit); i < (s.z + span) / unit; i++) {
    c.moveTo(s.x - w / k, i * unit);
    c.lineTo(s.x + w / k, i * unit);
  }
  c.stroke();
  c.fillStyle = "#f7b781";
  for (const b of world.blocks) {
    c.save();
    c.translate(b.x, b.z);
    c.rotate(-b.yaw);
    if (b.round) {
      c.beginPath();
      c.arc(0, 0, b.halfX, 0, Math.PI * 2);
      c.fill();
    } else c.fillRect(-b.halfX, -b.halfZ, b.halfX * 2, b.halfZ * 2);
    c.restore();
  }
  c.lineWidth = 3 / k;
  c.strokeStyle = "#a4ece7";
  c.beginPath();
  history.forEach((p) => c.lineTo(p.x, p.z));
  c.stroke();
  c.save();
  c.translate(s.x, s.z);
  c.rotate(-s.yaw);
  c.fillStyle = "#50d5c6";
  c.fillRect(-car.width / 2, -car.length / 2, car.width, car.length);
  c.fillStyle = "#fff";
  c.beginPath();
  c.moveTo(-car.width * 0.33, 0);
  c.lineTo(0, car.length * 0.39);
  c.lineTo(car.width * 0.33, 0);
  c.fill();
  c.restore();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.font = "bold 17px sans-serif";
  c.fillStyle = "white";
  c.fillRect(18, h - 17, unit * k, 3);
  c.fillText(unit + " mm", 18, h - 23);
}
