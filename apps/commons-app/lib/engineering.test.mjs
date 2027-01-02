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

import { makeStride } from "../../commons-api/src/media/stride.ts";
import { strideCircuit, strideFiles } from "./stride-circuit.ts";
import {
  football,
  locateBall,
  frameWidth,
  frameHeight,
} from "../../commons-courses/components/code-lab/stride-field.ts";
import { makeObject } from "../../commons-courses/components/code-lab/model-objects.ts";
import {
  geometry,
  nominalGauge,
} from "../../commons-courses/components/code-lab/model-print.ts";
import {
  sectionMesh,
  probeCut,
} from "../../commons-courses/components/code-lab/model-section.ts";
import { groundMotion } from "../../commons-courses/components/code-lab/ground-motion.ts";
import {
  volumeFlow,
  nx,
  ny,
  cells,
} from "../../commons-courses/components/code-lab/tunnel-grid.ts";
test("Stride follows only present paths and reports broken daisy chains", () => {
  const d = makeStride();
  const a = strideCircuit(d);
  assert.equal(a.bundles.size, 48);
  assert.equal(a.channels.length, 20);
  assert.deepEqual(
    a.channels.flatMap((c) => c.open),
    [],
  );
  assert.match(strideFiles(d)["logical-netlist.xml"], /name="SDA"/);
  assert.ok(a.wires.some((w) => w.a === "A1.3" && w.b === "B1.SDA"));
  d.links = d.links.filter((l) => l.to !== "M04P");
  assert.deepEqual(
    strideCircuit(d)
      .channels.filter((c) => c.open.length)
      .map((c) => c.id),
    [4, 5, 6],
  );
  d.links = d.links.filter((l) => l.to !== "EN");
  assert.equal(
    strideCircuit(d).channels.filter((c) => c.open.length).length,
    20,
  );
});
test("No target or obstructed range inhibits approach. Off-centre shots use real foot contact.", () => {
  const model = makeStride();
  const f = football(model);
  assert.equal(
    locateBall(new Uint8Array(frameHeight * frameWidth * 4), {
      x: 0,
      y: 612,
      z: 65,
    }),
    undefined,
  );
  for (let i = 0; i < 100; i++) f.advance(0.02);
  assert.equal(f.s.steps, 0);
  for (let i = 0; i < 100; i++) f.advance(0.02, { x: 120, z: 895 }, 431);
  assert.equal(f.s.steps, 0);
  for (const x of [-180, 0, 180]) {
    const g = football(model, x);
    for (let i = 0; i < 660; i++) {
      const s = g.advance(1 / 60, { x, z: 895 });
      if (!s.contact) near(s.ball.z, 895);
      assert.ok(s.angles.every(Number.isFinite));
    }
    assert.ok(g.s.steps >= 10 && g.s.scored && g.s.peak > 1000);
  }
  const miss = football(model, -190);
  for (let i = 0; i < 600; i++) miss.advance(1 / 60, { x: 175, z: 895 });
  assert.ok(!miss.s.contact && !miss.s.scored);
});
test("Nominal walls, closed hemispheres and voids remain distinct in section", () => {
  function specimen(shape, size, wallMm) {
    const p = {
      name: "Part",
      shape,
      size,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      color: "#158893",
      wallMm,
    };
    const n = makeObject(p);
    n.root.updateMatrixWorld(true);
    const mesh = n.body.children[0];
    return { mesh, p };
  }
  const { mesh } = specimen("dome", [28, 14, 28]);
  const solid = sectionMesh(mesh, "x", 0);
  near(solid.area, Math.PI * 98, 0.3);
  near(probeCut(solid, { x: 0, y: 0, z: 0 }).y, 14);
  const shell = specimen("dome", [28, 14, 28], 2);
  const cut = sectionMesh(shell.mesh, "z", 0);
  near(cut.area, Math.PI * 26, 0.2);
  near(probeCut(cut, { x: 0, y: 6, z: 0 }).y, 2);
  assert.equal(probeCut(cut, { x: 0, y: 3, z: 0 }).y, undefined);
  const tube = specimen("tube", [30, 14, 30], 0.65);
  near(nominalGauge(tube.p), 0.65);
  const annulus = sectionMesh(tube.mesh, "y", 0);
  near(probeCut(annulus, { x: 14.7, y: 0, z: 0 }).x, 0.65, 0.001);
  for (const part of [shell.p, tube.p]) {
    const solid = geometry({ items: [part] }, 0).solids[0],
      edges = new Map();
    for (const t of solid.triangles)
      for (let i = 0; i < 3; i++) {
        const k = [t[i], t[(i + 1) % 3]].sort().join("-");
        edges.set(k, (edges.get(k) ?? 0) + 1);
      }
    assert.ok([...edges.values()].every((n) => n === 2));
  }
});
test("Rover stops at contact, reverses, and can steer clear under virtual assist", () => {
  const world = {
    minX: -1000,
    maxX: 1000,
    minZ: -1000,
    maxZ: 1500,
    grip: 0.8,
    blocks: [{ x: 0, z: 200, yaw: 0, halfX: 27, halfZ: 18, name: "Block" }],
  };
  const car = { width: 60, length: 74, base: 46, radius: 12 };
  const run = (rate, assist) => {
    const g = groundMotion(car, world);
    for (let i = 0; i < 2 * rate; i++)
      g.advance(1 / rate, { throttle: 1, rpm: 172, assist, steer: 0 });
    return g;
  };
  const g = run(60, false);
  near(g.state.z, 145, 2);
  assert.equal(g.state.hits, 1);
  near(g.state.z, run(30, false).state.z, 0.1);
  assert.equal(run(60, true).state.hits, 0);
  assert.ok(run(60, true).state.travel > 240);
  g.advance(0.1, { throttle: -1, rpm: 172, assist: false, steer: 0 });
  assert.ok(g.state.z < 143);
});
test("3D lattice produces a wake and nonzero spanwise velocities", () => {
  const wall = new Uint8Array(cells),
    id = (x, y, z) => x + nx * (y + ny * z);
  for (let z = 20; z <= 28; z++)
    for (let x = 25; x <= 30; x++)
      for (let y = 12; y <= 20; y++) wall[id(x, y, z)] = 1;
  const sim = volumeFlow(wall, 0.036);
  sim.advance(32);
  const { iteration, field } = sim.snapshot();
  assert.equal(iteration, 32);
  assert.ok(field.every(Number.isFinite));
  assert.ok(field[id(31, 16, 24) * 4] < 0.03);
  assert.ok(Math.abs(field[id(24, 16, 28) * 4 + 2]) > 0.001);
});

import { layoutWiring, wireModel } from "./model-wiring.ts";
import { designSchema } from "./designs.ts";
test("Any model with named ports can be rewired, saved and reopened, including cyclic layouts", () => {
  const items = ["MOTOR", "SENSE", "RADIO"].map((id, i) => ({
    name: id,
    shape: "box",
    position: [i * 10, 0, 0],
    rotation: [0, 0, 0],
    size: [8, 8, 8],
    color: "#abc123",
    contacts: [{ id, offset: [0, 0, 4] }],
  }));
  let d = { kind: "model", version: 1, name: "Cart", items };
  const a = { from: "MOTOR", to: "SENSE", color: "pink" };
  d = wireModel(d, a);
  assert.throws(() => wireModel(d, { from: "SENSE", to: "MOTOR" }));
  d = wireModel(wireModel(d, { from: "SENSE", to: "RADIO" }), {
    from: "RADIO",
    to: "MOTOR",
  });
  const saved = designSchema.parse(JSON.parse(JSON.stringify(d)));
  assert.equal(layoutWiring(saved, saved.links).boxes.length, 3);
  assert.equal(wireModel(saved, a, true).links.length, 2);
  assert.throws(() => wireModel(d, { from: "SENSE", to: "ABSNT" }));
  const stride = makeStride();
  const knee = stride.links.find((l) => l.to === "M04P");
  const unplugged = designSchema.parse(
    JSON.parse(JSON.stringify(wireModel(stride, knee, true))),
  );
  assert.equal(
    strideCircuit(unplugged).channels.filter((c) => c.open.length).length,
    3,
  );
  assert.equal(
    strideCircuit(wireModel(unplugged, knee)).channels.filter(
      (c) => c.open.length,
    ).length,
    0,
  );
});

import {
  contactSweep,
  jointGuard,
} from "../../commons-courses/components/code-lab/model-contact.ts";
import { measureLegs } from "../../commons-courses/components/code-lab/stride-field.ts";
const body = (name, position, size, options = {}) => ({
  name,
  position,
  size,
  shape: "box",
  rotation: [0, 0, 0],
  color: "#ababab",
  ...options,
});

test("A nested tool cannot jump through a plate on a half-turn, even if both endpoints are clear", () => {
  const stage = [
    body("pivot", [0, 50, 0], [3, 3, 3], { hinge: { id: 1, axis: "z" } }),
    body("reach", [0, -60, 0], [3, 3, 3], { parent: 1 }),
    body("tool", [0, -40, 0], [2, 3, 3], { parent: 2 }),
    body("stop", [100, 50, 0], [6, 0.01, 4]),
  ];
  const check = contactSweep(stage);
  const hit = check([], [Math.PI]);
  assert.ok(hit.fraction > 0.49 && hit.fraction < 0.5);
  assert.deepEqual([hit.a, hit.b], [3, 2]);
  assert.equal(check([Math.PI * hit.fraction], [0]), undefined);
  stage[3].position[2] += 10;
  assert.equal(contactSweep(stage)([], [Math.PI]), undefined);
});
test("A powered linear slide stops even at a very thin obstruction and rebounds only on impact", () => {
  const stage = [
    body("slide", [0, 0, 0], [0.1, 2, 3], {
      motion: {
        axis: "x",
        effect: "slide",
        signal: "servo",
        channel: 0,
        reverse: false,
      },
    }),
    body("wall", [37.89, 0, 0], [0.01, 10, 10]),
  ];
  const nodes = stage.map(makeObject),
    guard = jointGuard(nodes);
  nodes[0].joint.position.x = 300;
  const first = guard(0.025);
  assert.ok(first.hit && first.bouncing);
  const x = nodes[0].joint.position.x;
  near(x, 37.835, 0.003);
  nodes[0].joint.position.x = 300;
  guard(0.016);
  assert.ok(nodes[0].joint.position.x < x);
  stage[1].position[0] = 0.025;
  assert.ok(contactSweep(stage)([], [5]).overlap);
});
test("Opposing drives stop at one shared time of impact", () => {
  const parts = [-1, 1].map((v, i) =>
    body("jaw", [v * 5, 0, 0], [1, 1, 1], {
      hinge: { id: i + 1, axis: "x", effect: "slide" },
    }),
  );
  near(contactSweep(parts)([], [10, -10]).fraction, 0.45, 0.0002);
});
test("Walking reads real link lengths, limits and sole geometry. Alterations can prevent the shot", () => {
  const model = makeStride(),
    measure = () => measureLegs(model)[0];
  const pad = model.items.find((p) => p.name === "Left foot");
  const toe = measure().toe;
  pad.size[2] += 16;
  near(measure().toe, toe + 8);
  const knee = model.items.find((p) => p.hinge?.id === 4);
  knee.hinge.limit = 8;
  const s = football(model).s;
  assert.ok(s.done && !s.contact && s.phase.includes("Joint limit"));
  knee.hinge.axis = "y";
  assert.equal(measureLegs(model), undefined);
});

import { flightWiring, resolveParts, traceElectronics } from "./electronics.ts";
import {
  makeServoBench,
  radioBench,
} from "../../commons-api/src/media/electronic-parts.ts";

test("aircraft propulsion and surfaces actually depend on the cable graph", () => {
  const m = makeKestrel(),
    plane = () => airframe(m, m.flight, flightWiring(m));
  assert.equal(plane().fault, false);
  m.links = m.links.filter((w) => w.from !== "AIL1");
  assert.equal(plane().channel(2, -1), 0);
  assert.equal(plane().channel(2, 1), 2);
  m.links = m.links.filter((w) => w.from !== "PWR");
  const f = plane(),
    s = trimmed(f, "Cruise");
  for (let i = 0; i < 100; i++) advance(f, s);
  assert.equal(s.thrust, 0);
  assert.equal(s.power, 0);
  assert.equal(f.channel(3), 0);
  const q = makeSwift();
  q.links = q.links.filter((w) => w.to !== "M3");
  const g = airframe(q, q.flight, flightWiring(q)),
    u = trimmed(g, "Hover");
  for (let i = 0; i < 90; i++) advance(g, u);
  assert.equal(u.motors[1], 0);
  assert.ok(u.motors[0] > 0);
  assert.ok(u.pos.y < 8);
});
test("servo bench needs independent power, a complete I²C pair and return", () => {
  const d = makeServoBench(),
    base = d.links;
  assert.equal(traceElectronics(d).active.size, 8);
  for (const broken of base) {
    d.links = base.filter((w) => w !== broken);
    assert.equal(
      traceElectronics(d).disabled.size,
      broken.to.match(/^S\d/) ? 1 : 4,
      broken.from,
    );
  }
  d.links = base.map((w) => (w.from === "CH0" ? { ...w, from: "CH12" } : w));
  assert.equal(traceElectronics(d).channels.get(4), 13);
  const legacy = resolveParts(makeKestrel());
  assert.equal(traceElectronics(legacy).active.size, 10);
});

import {
  electronicsFiles,
  insertModule,
  subsetModel,
} from "./module-library.ts";
import { template } from "../../commons-courses/lib/code-lab/model.ts";
import { makeStriker } from "../../commons-api/src/media/striker.ts";

test("Fitted propeller shafts, concentric sticks, gripper pads and rolling axles permit useful travel", () => {
  for (const d of [
    makeKestrel(),
    makeSwift(),
    template("rover"),
    makeStriker().model,
  ]) {
    const sweep = contactSweep(d.items);
    const drive = d.items.map(({ motion: m, hinge: h }) => {
      if (h) return (h.gain ?? 1) * (h.effect === "spin" ? 6.29 : 0.025);
      if (m?.effect === "spin") return 2 * Math.PI;
      if (m?.signal !== "servo") return 0;
      if (m.effect === "slide") return (m.travel * 32) / 180;
      return (
        ((m.reverse ? -1 : 1) * [-24, 18, 32, 36][m.channel] * Math.PI) / 180
      );
    });
    assert.equal(sweep([], drive), undefined, d.name);
    assert.equal(sweep(drive, []), undefined, d.name);
  }
});
test("A hard stop holds its own coupled drive without freezing unrelated joints", () => {
  const slide = (y, id) =>
    body("carriage", [0, y, 0], [1, 1, 1], {
      hinge: { id, axis: "x", effect: "slide" },
    });
  const nodes = [
    slide(0, 1),
    slide(4, 1),
    slide(8, 2),
    body("wall", [5, 0, 0], [1, 1, 1]),
  ].map(makeObject);
  const guard = jointGuard(nodes);
  for (const n of nodes.slice(0, 3)) n.joint.position.x = 10;
  assert.ok(guard(0.05, true).hit);
  near(nodes[0].joint.position.x, 4, 0.003);
  near(nodes[1].joint.position.x, nodes[0].joint.position.x);
  near(nodes[2].joint.position.x, 10);
});
test("Reusable circuits keep internal nets and pin labels without joining the original", () => {
  const d = makeServoBench(),
    src = JSON.stringify(d);
  const module = subsetModel(
    d,
    d.items.map((_, i) => i),
    "Workbench",
  );
  const copy = designSchema.parse(insertModule(d, module));
  assert.equal(JSON.stringify(d), src);
  const network = traceElectronics(copy);
  assert.equal(network.active.size, 16);
  assert.equal(network.ports.size, 2 * traceElectronics(d).ports.size);
  assert.equal(network.bindings.length, 4);
  const unplug = wireModel(copy, d.links[1], true);
  assert.equal(traceElectronics(unplug).active.size, 11);
  assert.throws(
    () => wireModel(unplug, { from: "DC", to: "CH9" }),
    /Different connector/,
  );
  assert.throws(() => wireModel(unplug, { from: "CH4", to: "S1" }), /occupied/);
  const asset = subsetModel(d, [0, 1], "Pair");
  assert.equal(asset.links.length, 4);
  const kit = electronicsFiles(copy);
  assert.match(kit["electronic-parts.csv"], /pololu.com\/product\/2818/);
  assert.match(kit["terminals.csv"], /PWM 0/);
  const { boxes } = layoutWiring(d, d.links);
  assert.ok(
    boxes.find((b) => b.index === 0).y < boxes.find((b) => b.index === 2).y,
  );
  assert.equal(
    boxes.find((b) => b.index === 0).x,
    boxes.find((b) => b.index === 2).x,
  );
});

import { conductorList, pinChanged } from "./model-conductors.ts";

test("position and individual signal edits round-trip without moving a 3D part", () => {
  const d = makeServoBench(),
    before = layoutWiring(d, d.links);
  const cable = d.links.find((w) => w.from === "CH0");
  const wires = conductorList(cable, traceElectronics(d).ports);
  assert.deepEqual(
    wires.map((p) => p.name),
    ["Signal", "V+", "GND"],
  );
  const revised = designSchema.parse({
    ...d,
    items: d.items.map((p, i) =>
      i === 1 ? { ...p, diagramOffset: [25, -40] } : p,
    ),
    links: d.links.map((w) => (w === cable ? pinChanged(w, 1, false) : w)),
  });
  const after = layoutWiring(revised, revised.links);
  for (const id of ["CH0", "CH15", "SDA"]) {
    const { x, y } = before.plugs.get(id);
    assert.deepEqual(after.plugs.get(id), { x: x + 25, y: y - 40 });
  }
  assert.deepEqual(before.plugs.get("S0"), after.plugs.get("S0"));
  assert.deepEqual(revised.items[1].position, d.items[1].position);
  assert.equal(traceElectronics(revised).active.size, 7);
  assert.equal(traceElectronics(revised).disabled.size, 1);
  assert.match(
    electronicsFiles(revised)["conductors.csv"],
    /"CH0","S0","1",[^\r\n]*"open"/,
  );
  revised.links = revised.links.map((w) => pinChanged(w, 1, true));
  assert.equal(traceElectronics(revised).active.size, 8);
});

test("a broken return preserves other pins and trips downstream joints only", () => {
  const d = makeStride();
  d.links = d.links.map((w) => (w.to === "M04P" ? pinChanged(w, 2, false) : w));
  const c = strideCircuit(d);
  assert.deepEqual(
    c.channels.filter((p) => p.open.length).map((p) => p.id),
    [4, 5, 6],
  );
  const files = strideFiles(d);
  assert.match(files["wiring.csv"], /GND,M03P-M04P,open/);
  assert.match(files["wiring.csv"], /SERVO_LL,M03P-M04P,linked/);
  const f = makeKestrel();
  f.links = f.links.map((w) =>
    w.from === "PWR" ? pinChanged(w, 1, false) : w,
  );
  const body = airframe(f, f.flight, flightWiring(f)),
    s = trimmed(body, "Cruise");
  for (let i = 0; i < 100; i++) advance(body, s);
  assert.equal(s.thrust, 0);
});

import { catalog } from "./electronic-catalog.ts";
const moduleByName = (name) =>
  structuredClone(catalog.find((x) => x.model.name === name).model);
test("each catalog entry inserts independently, all four wired kits work as copies", () => {
  const kits = catalog.filter((x) => x.group === "Kits");
  assert.equal(kits.length, 4);
  for (const { model } of catalog) {
    const parsed = designSchema.parse(JSON.parse(JSON.stringify(model)));
    const copy = designSchema.parse(insertModule(parsed, parsed));
    const t = traceElectronics(copy);
    assert.equal(copy.items.length, 2 * parsed.items.length);
    assert.equal(t.ports.size, 2 * traceElectronics(parsed).ports.size);
    assert.ok(parsed.items.every((p) => p.contacts?.length));
    if (parsed.items.length > 1)
      assert.equal(t.active.size, copy.items.length, model.name);
  }
});
test("CSI and USB are distinct, lost clock disables only IMU, loss of host stops both peripherals", () => {
  const m = moduleByName("Pi camera and orientation");
  const missing = wireModel(
    m,
    m.links.find((w) => w.from === "SCL"),
    true,
  );
  const network = traceElectronics(missing);
  assert.equal(
    traceElectronics(insertModule(m, m)).ports.get("CSI2")?.pin,
    "CSI · CAM0",
  );
  assert.deepEqual(
    network.offline.map((x) => x.i),
    [2],
  );
  assert.equal(network.powered.has(2), true);
  assert.throws(
    () => wireModel(wireModel(m, m.links[1], true), { from: "USB", to: "CAM" }),
    /connector/,
  );
  assert.equal(traceElectronics(wireModel(m, m.links[0], true)).active.size, 1);
});
test("serial bus requires a single live host and distinct addresses, validates all three conductors", () => {
  const m = moduleByName("Pi and serial servo");
  for (const w of m.links)
    assert.equal(
      traceElectronics(wireModel(m, w, true)).active.has(2),
      false,
      w.from,
    );
  const lead = m.links[3];
  assert.equal(conductorList(lead, traceElectronics(m).ports).length, 3);
  for (let i = 1; i <= 3; i++) {
    const broken = {
      ...m,
      links: [...m.links.slice(0, 3), pinChanged(lead, i, false)],
    };
    assert.deepEqual([...traceElectronics(broken).disabled], [1]);
  }
  const more = insertModule(m, moduleByName("ST3215 serial servo"));
  const tail = more.items.at(-1).contacts[0];
  const chain = wireModel(more, { from: "BUS", to: tail.id, color: "red" });
  assert.equal(traceElectronics(chain).active.size, 4);
  assert.match(traceElectronics(chain).faults[0], /Duplicate/);
  tail.channel = 2;
  assert.equal(traceElectronics(chain).active.size, 6);
  assert.equal(traceElectronics(wireModel(chain, lead, true)).active.size, 4);
});
import { rcChassis } from "../../commons-api/src/media/rc-chassis.ts";
test("Vento moves from lock to lock as the wheels spin without snagging suspension, tray or endplates", () => {
  const m = designSchema.parse(makeVento());
  const sweep = contactSweep(m.items);
  const turn = (side) =>
    m.items.map((p) =>
      p.hinge?.id === 2
        ? (side * p.hinge.limit * Math.PI) / 180
        : p.motion?.drive
          ? side * Math.PI
          : 0,
    );
  assert.equal(sweep([], turn(-1)), undefined);
  assert.equal(sweep(turn(-1), turn(1)), undefined);
  assert.equal(sweep(turn(1), turn(-1)), undefined);
});
import { driveLimits } from "../../commons-courses/components/code-lab/model-drive.ts";
test("RC signal loss interlocks the correct channel and steering obeys the hardware stop in manual and assist modes", () => {
  const m = designSchema.parse(rcChassis(radioBench));
  const sweep = contactSweep(m.items);
  for (const s of [1, -1])
    assert.equal(
      sweep(
        [],
        m.items.map((p) =>
          p.hinge?.id === 2
            ? (s * 22 * Math.PI) / 180
            : p.motion?.drive
              ? Math.PI * s
              : 0,
        ),
      ),
      undefined,
    );
  const limits = (d) => {
    const { motors, servos } = traceElectronics(d);
    return driveLimits(d.items, motors, servos);
  };
  assert.deepEqual(limits(m), { stopped: false, steerLimit: 22 });
  const without = (k) => wireModel(m, m.links[k], true);
  assert.deepEqual(limits(without(0)), { stopped: true, steerLimit: 0 });
  assert.deepEqual(limits(without(2)), { stopped: true, steerLimit: 22 });
  assert.deepEqual(limits(without(3)), { stopped: false, steerLimit: 0 });
  const car = { width: 180, length: 271, base: 192, radius: 29 };
  const world = {
    grip: 0.9,
    minX: -1000,
    maxX: 1000,
    minZ: -1000,
    maxZ: 1600,
    blocks: [{ x: 0, z: 484, yaw: 0, halfX: 60, halfZ: 35, name: "Block" }],
  };
  for (const assist of [true, false]) {
    const g = groundMotion(car, world);
    let max = 0;
    for (let i = 0; i < 60; i++) {
      g.advance(1 / 60, {
        assist,
        steer: 35,
        throttle: 1,
        rpm: 120,
        steerLimit: 22,
      });
      max = Math.max(max, Math.abs(g.state.steer));
    }
    near(max, (22 * Math.PI) / 180);
  }
});
