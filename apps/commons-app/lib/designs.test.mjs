import { test } from "node:test";
import assert from "node:assert/strict";
import { starter, starts } from "./design-starters.ts";
import {
  exportFormats,
  readDesign,
  designName,
  designTarget,
} from "./designs.ts";
import { boardItems } from "./design-starters.ts";
import { drawio, selectionContext } from "./sketch-design.ts";
import {
  designKind,
  artifactKind,
  artifactLabel,
  artifactTitle,
  thumbnailViewport,
} from "./artifacts.ts";
import { bounds, dxf, move, strokes, vectorDrawing } from "./drawing.ts";
import {
  circuitProject,
  updateCircuit,
  bom,
  netlist,
} from "./circuit-design.ts";
import { sketchSchema } from "../../commons-courses/lib/code-lab/sketch.ts";
import { modelSchema } from "../../commons-courses/lib/code-lab/model.ts";
import { resolveCircuit } from "../../commons-courses/lib/code-lab/wiring.ts";
import { changedCanvas, createdAnnotation } from "./chat-controls.ts";

test("app thumbnails show the complete frame in wide and compact cards", () => {
  for (const [w, h] of [
    [415.328125, 192],
    [272, 192],
    [44, 44],
    [36, 36],
  ]) {
    const fit = thumbnailViewport(w, h);
    assert.ok(fit.width >= 1099.99 && fit.height >= 659.99);
    assert.ok(Math.abs(fit.width * fit.scale - w) < 0.001);
    assert.ok(Math.abs(fit.height * fit.scale - h) < 0.001);
  }
  assert.equal(thumbnailViewport(0, 192), undefined);
  assert.equal(thumbnailViewport(180, 0), undefined);
});

test("all library starters open editable in the API and CommonLab formats", async () => {
  for (const k of Object.keys(starts)) {
    const d = await starter(k);
    const name = designName(d);
    assert.equal(designKind(name), d.kind);
    assert.equal(artifactTitle(name), d.name);
    assert.equal(artifactKind({ name, kind: "code" }), d.kind);
    assert.notEqual(
      artifactLabel({ name, mimeType: "application/json" }),
      "JSON",
    );
    assert.deepEqual(readDesign(JSON.stringify(d)), d);
    if (d.kind === "sketch")
      assert.deepEqual(sketchSchema.parse(d.sketch), d.sketch);
    if (d.kind === "model")
      assert.equal(
        modelSchema.safeParse({ name: d.name, items: d.items }).success,
        true,
      );
  }
  assert.equal(
    readDesign('{"kind":"model","name":"X","items":[{"shape":"other"}]}'),
    undefined,
  );
  assert.equal(designKind("other.json"), undefined);
  assert.equal(artifactTitle("release.1.json"), "release.1.json");
  assert.equal(artifactTitle("release.1.model.json"), "release.1");
});
test("controller simulation and exported BOM/netlist preserve wires and resistor isolation", async () => {
  const d = await starter("blink");
  const project = circuitProject(d);
  assert.equal(resolveCircuit(project).issue, "");
  assert.equal(project.code, d.code);
  assert.equal(updateCircuit(d, project).components[0].ohms, 330);
  assert.match(bom(d), /R1,330 ohm/);
  const net = netlist(d);
  assert.equal(net.match(/\(net \(code /g).length, 3);
  assert.match(net, /\(ref "R1"\) \(pin "1"\)/);
  assert.ok(exportFormats(d).includes("py"));
  assert.ok(!exportFormats(d).includes("ino"));
});
test("DXF layer names, millimetres and SVG geometry represent the same plate", async () => {
  const d = await starter("plate");
  assert.deepEqual(bounds(d.entities.slice(0, 5)), {
    left: 0,
    bottom: 0,
    width: 100,
    height: 60,
  });
  assert.equal(strokes(d.entities.at(-1)).at(-1).text, "60");
  assert.equal(move(d.entities[1], 10, -5).x, 18);
  const cad = dxf(d);
  assert.match(cad, /\$INSUNITS\r\n70\r\n4\r\n/);
  assert.equal(cad.match(/\r\nCIRCLE\r\n/g).length, 4);
  assert.match(cad, /LWPOLYLINE/);
  assert.match(cad, /Holes/);
  assert.match(vectorDrawing(d), /M5 -8 A3 3/);
});
test("selected diagram items travel alone, including bounded pen data and arrow endpoints", async () => {
  const d = await starter("erd");
  d.sketch[0].text = '@table A & "B"\nPK id';
  const xml = drawio(d);
  assert.match(xml, /source="users" target="orders"/);
  assert.match(xml, /A &amp; &quot;B&quot;&#10;/);
  const marks = selectionContext(d, new Set(["users"]), true);
  assert.equal(marks.marks.length, 1);
  assert.equal(marks.marks[0].id, "users");
  assert.deepEqual(marks.indices, [0]);
  const stroke = {
    ...d.sketch[0],
    kind: "pen",
    points: Array.from({ length: 400 }, (_, i) => [i, 2 * i]),
  };
  const pen = selectionContext(
    { ...d, sketch: [stroke] },
    new Set(["users"]),
    false,
  );
  assert.ok(designTarget.safeParse(pen).success);
  assert.deepEqual(pen.marks[0].points.at(-1), [399, 798]);
  assert.ok(pen.marks[0].points.length < 80);
  assert.equal(boardItems("flow").length, 7);
});
test("only confirmed version edits and highlights update the active canvas", () => {
  const id = "81234567-89ab-4def-8012-3456789abcde";
  const call = {
    name: "designArtifact",
    status: "success",
    result: { fileId: id, revisionId: id },
  };
  assert.ok(changedCanvas([call]));
  assert.equal(changedCanvas([{ ...call, status: "failed" }]), false);
  assert.equal(
    changedCanvas([{ ...call, result: { fileId: id, exportFormat: "stl" } }]),
    false,
  );
  assert.equal(
    createdAnnotation([{ ...call, result: { annotationId: id } }]),
    id,
  );
});

test("an isolated lead shows both moving terminals and clears when released", async () => {
  const { harness } =
    await import("../../commons-courses/components/code-lab/model-harness.ts");
  const { makeObject, disposeObject } =
    await import("../../commons-courses/components/code-lab/model-objects.ts");
  const d = await starter("striker");
  const nodes = d.model.items.map(makeObject);
  const owner = d.model.items.findIndex((p) => p.name.startsWith("M2"));
  const lead = d.wires.find((w) => w.from === "D5");
  const view = harness(d.model, nodes, d.wires);
  const ends = view.group.children.filter(
    (p) => p.geometry.type === "SphereGeometry",
  );
  const move = (x) => {
    nodes[owner].body.matrixWorld.makeTranslation(x, 0, 0);
    view.update(owner, lead);
    return ends.map((p) => p.position.x);
  };
  try {
    const first = move(0);
    assert.equal(ends.filter((p) => p.visible).length, 2);
    assert.deepEqual(move(15), [first[0], first[1] + 15]);
    view.update(owner);
    assert.equal(ends.filter((p) => p.visible).length, 0);
  } finally {
    disposeObject(view.group);
    nodes.forEach((node) => disposeObject(node.root));
  }
});

test("Striker uses separate servo power and live connections to mounted parts", async () => {
  const { routes, terminalOwner } =
    await import("../../commons-courses/components/code-lab/model-harness.ts");
  const { removePart } =
    await import("../../commons-courses/lib/code-lab/wiring.ts");
  const { worldMatrix, copyObject } =
    await import("../../commons-courses/lib/code-lab/assembly.ts");
  const d = await starter("striker");
  const project = circuitProject(d);
  const links = routes(d.model, d.wires);
  assert.equal(links.length, 17);
  const circuit = resolveCircuit(project);
  assert.equal(circuit.issue, "");
  assert.deepEqual(
    circuit.components.map((c) => c.pins),
    [[3], [5], [6], [9], [10, 11], []],
  );
  assert.match(
    resolveCircuit({
      ...project,
      wires: [...project.wires, { from: "5.VCC", to: "5V" }],
    }).issue,
    /share/,
  );
  assert.match(
    resolveCircuit({
      ...project,
      wires: project.wires.filter((w) => w.to !== "GND"),
    }).issue,
    /ground/,
  );
  const index = (name) =>
    d.model.items.findIndex((p) => p.name.startsWith(name));
  const grip = index("J2");
  const owner = terminalOwner(d.model, project, grip);
  assert.equal(owner, index("M2"));
  const pivot = worldMatrix(d.model, index("M2 · Grip horn")).elements.slice(
    12,
    15,
  );
  assert.deepEqual(pivot.map(Math.round), [83, 190, 101]);
  assert.deepEqual(
    worldMatrix(d.model, index("Pick target"))
      .elements.slice(12, 15)
      .map(Math.round),
    [56, 142, 101],
  );
  const clone = copyObject(d.model, owner);
  assert.equal(
    clone.items.filter((p) => p.contacts?.some((c) => c.id === "1.SIG")).length,
    1,
  );
  const removed = removePart(project, 0);
  assert.equal(routes(removed.model, removed.wires).length, 14);
  assert.equal(removed.model.items[owner].contacts[0].id, "0.SIG");
  assert.ok(readDesign(JSON.stringify(updateCircuit(d, removed))));
  assert.ok(
    designTarget.safeParse({
      kind: "circuit",
      assembly: true,
      camera: {
        eye: [0, 1, 2],
        target: [0, 0, 0],
        span: 260,
        inside: true,
        section: 43,
      },
    }).success,
  );
});

test("Striker build reference records its datum, 1:1 stock and design changes", async () => {
  const { originalGeometry, schedule, templates } =
    await import("./striker-plans.ts");
  const d = await starter("striker", "Another name");
  assert.equal(originalGeometry(d), true);
  const { sheets } = templates();
  for (const sheet of sheets.values()) {
    assert.ok(readDesign(JSON.stringify(sheet)));
    assert.match(dxf(sheet), /\$INSUNITS\r\n70\r\n4/);
  }
  assert.equal(
    sheets.get("Wood-6mm").entities.filter((e) => e.layer === "Drill").length,
    5,
  );
  assert.ok(exportFormats(d).includes("zip"));
  assert.doesNotMatch(schedule(d).wiring, /Unmapped/);
  d.model.items[2].size[0] += 5;
  assert.equal(originalGeometry(d), false);
});
