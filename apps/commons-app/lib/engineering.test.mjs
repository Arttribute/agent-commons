import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSwift, makeKestrel } from "../../commons-api/src/media/kestrel.ts";
import { makeVento } from "../../commons-api/src/media/vento.ts";
import { evaluate, studies } from "../../commons-api/src/media/engineering.ts";
import {
  airframe,
  advance,
  trimmed,
  stepTime,
} from "../../commons-courses/components/code-lab/flight-dynamics.ts";
import { flowGrid } from "../../commons-courses/components/code-lab/wind.ts";

const near = (v, expected, epsilon = 1e-5) =>
  assert.ok(Math.abs(v - expected) < epsilon, v + " expected " + expected);
function trial(m, scene, seconds = 10) {
  const f = airframe(m, m.flight),
    s = trimmed(f, scene);
  let stalled = false;
  for (let i = 0; i < seconds / stepTime; i++) {
    advance(f, s);
    stalled ||= s.stalled;
    if (s.contact) break;
  }
  near(s.orientation.length(), 1);
  assert.ok(s.energy >= 0 && s.energy <= m.flight.energyWh * 3600);
  return { s, stalled };
}
test("level flight, off-design stall and the independent handset", () => {
  const m = makeKestrel(),
    f = airframe(m, m.flight);
  assert.ok(f.remote.size > 1);
  const { s, stalled } = trial(m, "Cruise");
  assert.equal(s.contact, "");
  near(s.pos.y, 35, 0.2);
  assert.ok(s.pos.z > 90 && !stalled);
  assert.ok(trial(m, "Slow flight").stalled);
  m.items[[...f.remote][0]].massG = 10000;
  near(airframe(m, m.flight).cg.z, f.cg.z);
  m.flight.massG *= 4;
  near(airframe(m, m.flight).stall, 2 * f.stall);
  assert.ok(trial(m, "Cruise").s.pos.y < 30);
});
test("quad hover, gravity with motors off and insufficient rotor thrust", () => {
  const d = makeSwift();
  const { s } = trial(d, "Hover");
  near(s.pos.y, 8, 0.15);
  assert.ok(s.energy < d.flight.energyWh * 3600);
  const drop = trial(d, "Drop").s;
  assert.equal(drop.contact, "Ground contact");
  assert.ok(drop.verticalImpact < -10 && drop.time > 1.5 && drop.time < 2);
  d.flight.massG = ((d.flight.thrustN * 4) / 9.80665) * 1300;
  assert.ok(airframe(d, d.flight).hover > 100);
  assert.equal(trial(d, "Hover").s.contact, "Ground contact");
});
test("2D tunnel preserves free stream, obeys a solid wall and produces a wake", () => {
  const w = 94,
    h = 48,
    index = (x, y) => w * y + x;
  const mask = new Uint8Array(w * h);
  const uniform = flowGrid(w, h, mask, 0.05);
  uniform.step(160);
  near(uniform.u[index(85, 20)], 0.05);
  near(uniform.rho[index(27, 19)], 1);
  for (let y = 18; y <= 30; y++) mask.fill(1, index(26, y), index(41, y));
  const grid = flowGrid(w, h, mask, 0.05);
  grid.step(750);
  near(grid.u[index(30, 25)], 0);
  assert.ok(grid.u[index(46, 24)] < 0.03);
  assert.ok(grid.u[index(33, 12)] > 0.05);
  assert.ok(grid.rho[index(25, 24)] > grid.rho[index(42, 24)]);
  assert.ok(grid.u.every(Number.isFinite));
});
const check = (kind, inputs) => evaluate({ kind, inputs }).metrics;
test("all studies produce finite curves, reject invalid units or range", () => {
  for (const kind of Object.keys(studies)) {
    const report = evaluate({ kind, inputs: {} });
    assert.ok(report.plot.points.flat().every(Number.isFinite));
    assert.ok(Object.values(report.metrics).every(Number.isFinite));
  }
  assert.throws(() => check("beam", { depth: 0 }));
  assert.throws(() => check("aero", { speed: NaN }));
  assert.throws(() => check("aero", { typo: 35 }));
});
test("drag varies with speed squared, power with speed cubed and downforce has a sign", () => {
  const { study } = makeVento();
  const a = check("aero", study.inputs),
    b = check("aero", { ...study.inputs, speed: 50 });
  near(a["Drag · N"], 4.59375);
  assert.ok(a["Lift · N"] < 0);
  near(b["Drag · N"], 4 * a["Drag · N"]);
  near(b["Drag power · kW"], 8 * a["Drag power · kW"]);
  for (const mode of ["road", "rail"]) {
    assert.ok(check(mode, { grade: 0 })["Force reserve · N"] > 0);
    assert.ok(check(mode, { power: 1, grade: 4 })["Force reserve · N"] < 0);
  }
});
test("beam reactions and depth sensitivity, Euler load on each side of instability", () => {
  const d = "Midspan deflection · mm",
    a = check("beam", { depth: 160 });
  near(a["Each reaction · kN"], 15);
  near(a[d], check("beam", { depth: 320 })[d] * 8);
  assert.ok(check("column", { span: 2 })["Applied / critical"] < 1);
  assert.ok(check("column", { span: 20 })["Applied / critical"] > 1);
});
test("balanced feeder current and a storage-free day", () => {
  near(
    check("feeder", { power: 100, pf: 1, voltage: 400 })["Line current · A"],
    100000 / Math.sqrt(3) / 400,
  );
  const a = check("solar", { size: 0 });
  near(
    a["Generation · kWh"] + a["Imports · kWh"] - a["Exports · kWh"],
    24 * 128,
  );
});
