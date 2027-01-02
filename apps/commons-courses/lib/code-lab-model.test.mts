import test from "node:test";
import { Box3, Mesh, Triangle, Vector3 } from "three";
import {
  makeObject,
  disposeObject,
} from "../components/code-lab/model-objects.ts";
import assert from "node:assert/strict";
import {
  bind,
  kits,
  maxShapes,
  modelSchema,
  newItem,
  shapes,
  signalLevel,
  sourceIndex,
  template,
  type Kit,
  type Shape,
} from "./code-lab/model.ts";
import { projectSchema, workSchema } from "./code-lab/project.ts";
import {
  addPart,
  normalized,
  removePart,
  withWiring,
} from "./code-lab/wiring.ts";
import { lessonById } from "./code-lab/lessons.ts";
import {
  attach,
  copyObject,
  deleteBranch,
  editableCopy,
  editObject,
  extractPart,
  insertModel,
  removeObject,
  unpack,
  worldMatrix,
} from "./code-lab/assembly.ts";
import { classChanges, type CoachContext } from "./code-lab/commands.ts";
import { studioDraft, studioWorkspace } from "./code-lab/studio-draft.ts";
import { coachAnswer } from "./code-lab/assistance.ts";

const tag = lessonById("tag")!.starter;
const wave = lessonById("wave")!.starter;
test("editable models survive the project, classroom and circuit formats", () => {
  for (const key of Object.keys(kits) as Kit[]) {
    const model = template(key);
    const saved = { project: { ...tag, model }, step: 0, note: "Test" };
    assert.deepEqual(
      workSchema.parse(JSON.parse(JSON.stringify(saved))),
      saved,
    );
    assert.deepEqual(normalized({ ...wave, model }).model, model);
  }
  for (const key of Object.keys(shapes) as Shape[]) {
    const part = newItem(key);
    assert.equal(part.position[1], part.size[1] / 2);
    assert.ok(modelSchema.safeParse({ name: "Test", items: [part] }).success);
  }
});
test("dome and concave extrusion keep their size and export only non-degenerate faces", () => {
  for (const shape of ["dome", "extrusion"] as const) {
    const part = newItem(shape);
    if (shape === "extrusion")
      part.outline = [
        [0, 0],
        [6, 0],
        [6, 1],
        [1, 1],
        [1, 5],
        [0, 5],
      ];
    part.size = [60, 12, 50];
    const { root } = makeObject(part);
    try {
      assert.deepEqual(
        new Box3().setFromObject(root, true).getSize(new Vector3()).toArray(),
        part.size,
      );
      let faces = 0;
      root.traverse((mesh) => {
        if (!(mesh instanceof Mesh)) return;
        const geo = mesh.geometry,
          index = geo.getIndex();
        const pos = geo.getAttribute("position");
        const vertex = (i: number) =>
          new Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i);
        for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
          const face = new Triangle(vertex(i), vertex(i + 1), vertex(i + 2));
          assert.ok(face.getArea() > 0);
          faces++;
        }
      });
      assert.ok(faces > 0);
    } finally {
      disposeObject(root);
    }
  }
});

test("studio is isolated from execution and only admits bounded, declarative geometry", () => {
  for (const invalid of [
    { model: undefined },
    { code: "console.log(2)" },
    { components: wave.components },
    {
      model: { name: "Bad", items: Array(maxShapes + 1).fill(newItem("ball")) },
    },
  ]) {
    assert(!projectSchema.safeParse({ ...tag, ...invalid }).success);
  }
  for (const invalid of [
    { shape: "mesh-url" },
    { color: "url(test)" },
    { size: [-1, 2, 3] },
    { position: [Infinity, 2, 3] },
    { motion: { signal: "servo", effect: "run" } },
    { script: "draw()" },
  ]) {
    assert(
      !modelSchema.safeParse({
        name: "Bad",
        items: [{ ...newItem("box"), ...invalid }],
      }).success,
    );
  }
});
test("3D motion follows the correct simulator channels and disconnects on deletion", () => {
  const rover = lessonById("rover")!.starter;
  assert.equal(
    signalLevel(rover.components, [0, 51, 0], bind("motor", "spin")),
    0.51,
  );
  assert.equal(
    signalLevel(rover.components, [0, 0, 880], bind("buzzer", "glow")),
    1,
  );
  assert.equal(
    signalLevel(wave.components, [90, 100], bind("servo", "swing")),
    0.5,
  );
  assert.equal(signalLevel(wave.components, [90, 100], bind("led", "glow")), 1);
  assert.equal(
    signalLevel(wave.components, [90, 100], bind("motor", "spin")),
    0,
  );
  const p = addPart(withWiring(wave), "servo");
  const second = bind("servo", "swing", "x", false, 1);
  p.model = {
    name: "Two arms",
    items: [
      { ...newItem("arm"), motion: bind("servo", "swing") },
      { ...newItem("arm"), motion: second },
    ],
  };
  const next = removePart(p, 0);
  assert.equal(next.model!.items[0].motion, undefined);
  const after = next.model!.items[1].motion!;
  assert.equal(after.channel, 0);
  assert.equal(
    next.components[sourceIndex(next.components, after)].kind,
    "servo",
  );
});
test("a copilot can propose a measured shape change while respecting preview permissions", () => {
  const raw = JSON.stringify({
    reply: "Try a smaller dot.",
    action: {
      run: true,
      edits: [
        { number: 2, patch: { size: [9, 2, 9] } },
        { patch: { shape: "box", name: "Marker" } },
      ],
    },
  });
  assert.equal(coachAnswer(raw, "hint", tag).proposal, undefined);
  assert.equal(coachAnswer(raw, "off", tag).proposal, undefined);
  const built = coachAnswer(raw, "build", tag).proposal!;
  assert.equal(built.run, false);
  assert.deepEqual(built.project.model!.items[1].size, [9, 2, 9]);
  assert.equal(built.project.model!.items[2].name, "Marker");
  assert.equal(tag.model!.items.length, 2);
  assert.equal(coachAnswer(raw, "run", tag).proposal!.run, true);
  for (const edit of [
    { number: 9, patch: { color: "#ffffff" } },
    { patch: { shape: "url" } },
    { number: 1, patch: { size: [501, 1, 1] } },
    { number: 1, patch: { exec: "anything" } },
  ]) {
    assert.equal(
      coachAnswer(
        JSON.stringify({ reply: "Test", action: { edits: [edit] } }),
        "run",
        tag,
      ).proposal,
      undefined,
    );
  }
  const sketch = coachAnswer(
    JSON.stringify({
      reply: "A new angle",
      action: { code: wave.code.replace("145", "80") },
    }),
    "build",
    wave,
  );
  assert.deepEqual(sketch.proposal!.project.model, wave.model);
});

test("all library assemblies open into independently editable reusable pieces", () => {
  for (const kit of Object.keys(kits) as Kit[]) {
    const source = template(kit);
    const model = editableCopy(source);
    assert(modelSchema.safeParse(model).success);
    for (let i = 0; i < model.items.length; i++) {
      const p = model.items[i];
      assert.equal(unpack(model, i), model);
      if (p.opened) {
        assert(model.items.some((child) => child.parent === i + 1));
        const subset = extractPart(model, i);
        const inserted = insertModel(template("tag"), subset);
        assert(modelSchema.safeParse(inserted).success);
        assert.equal(inserted.items[3].parent, 3);
        assert.equal(inserted.items[2].name, p.name);
        assert.deepEqual(inserted.items[2].motion, p.motion);
        assert.deepEqual(deleteBranch(inserted, 2), template("tag"));
      }
    }
    assert.deepEqual(source, template(kit));
  }
});
test("a learner can replace the head, modify or remove its eyes, and delete the entire assembly", () => {
  const source = template("robot");
  const head = source.items.findIndex((p) => p.name === "Head");
  const opened = unpack(source, head);
  const eye = opened.items.findIndex((p) => p.name === "Left eye");
  assert.equal(opened.items[eye].parent, head + 1);
  const painted = editObject(opened, eye, {
    name: "Sensor",
    color: "#102030",
    luminous: false,
  });
  const copied = copyObject(painted, head);
  const withoutEye = deleteBranch(copied, eye);
  assert.equal(withoutEye.items.filter((p) => p.name === "Sensor").length, 1);
  const removed = deleteBranch(withoutEye, head);
  assert(modelSchema.safeParse(removed).success);
  assert.equal(removed.items.filter((p) => p.name === "Visor").length, 1);
  const other = removed.items.findIndex((p) => p.name === "Head copy");
  const replacement = insertModel(deleteBranch(removed, other), {
    name: "New",
    items: [newItem("cone")],
  });
  assert(!replacement.items.some((p) => p.name === "Head shell"));
  assert.equal(replacement.items.at(-1)?.shape, "cone");
  assert.deepEqual(source, template("robot"));
});
test("reparent and ungroup preserve world pose and reject cycles", () => {
  const base = template("tag");
  const rotated = editObject(base, 0, { rotation: [25, 55, 75] });
  const target = worldMatrix(rotated, 1);
  const parented = attach(rotated, 1, 1);
  const detached = attach(parented, 1);
  for (const transform of [
    worldMatrix(parented, 1),
    worldMatrix(detached, 1),
    worldMatrix(removeObject(parented, 0), 0),
  ]) {
    assert(
      transform.elements.every(
        (v, i) => Math.abs(v - target.elements[i]) < 0.001,
      ),
    );
  }
  assert.equal(attach(parented, 0, 2), parented);
  assert(
    !modelSchema.safeParse(editObject(parented, 0, { parent: 2 })).success,
  );
  assert(
    !modelSchema.safeParse(editObject(parented, 0, { parent: 3 })).success,
  );
  assert.deepEqual(attach(rotated, 1, 1, "top").items[1].position, [0, 3.5, 0]);
});

test("studio creation has the same defaults and validation for the educator and copilot", () => {
  const lab = studioWorkspace(studioDraft.parse({ starterId: "assemble" }));
  assert.equal(lab.studio.ai, "off");
  assert.equal(lab.studio.pace, "independent");
  assert.equal(lab.visibility, "course");
  assert(lab.studio.starter.model);
  for (const args of [
    { starterId: "missing" },
    { steps: [] },
    { tools: { bogus: true } },
    { ai: "all" },
  ])
    assert(!studioDraft.safeParse({ starterId: "assemble", ...args }).success);
});

test("copilots can redesign assemblies and carry out only the permitted classroom actions", () => {
  const settings = studioWorkspace(
    studioDraft.parse({
      starterId: "wave",
      ai: "run",
      pace: "guided",
      tools: { design: false, files: false },
    }),
  ).studio;
  const learner: CoachContext = {
    role: "learner",
    settings,
    stepCount: settings.steps.length,
  };
  const teacher: CoachContext = { ...learner, role: "educator" };
  const ask = (
    action: unknown,
    ctx = learner,
    level: "hint" | "build" | "run" = "run",
  ) =>
    coachAnswer(JSON.stringify({ reply: "Review", action }), level, wave, ctx)
      .proposal;
  const partChange = {
    edits: [
      {
        number: 6,
        piece: "Left eye",
        patch: { name: "Sensor", color: "#aabbcc" },
      },
      { number: 6, piece: "Right eye", op: "delete" },
    ],
  };
  assert(!ask(partChange));
  const robot = ask(partChange, teacher)?.project.model;
  assert(
    robot?.items.some(
      (p) => p.name === "Sensor" && p.parent === 6 && p.color === "#aabbcc",
    ),
  );
  assert(!robot?.items.some((p) => p.name === "Right eye"));
  assert(
    !ask({ edits: [{ number: 6, piece: "Missing", op: "delete" }] }, teacher),
  );
  const redesign = {
    modelName: "Dancer",
    edits: [
      { number: 6, op: "unpack" },
      { number: 9, patch: { pivot: [0, 12, 0] } },
      { number: 6, op: "delete" },
      { patch: { shape: "box", name: "Screen", parent: 5 } },
    ],
  };
  assert.equal(ask(redesign), undefined);
  const model = ask(redesign, teacher)?.project.model;
  assert.equal(model?.name, "Dancer");
  assert(!model?.items.some((p) => p.name === "Head shell"));
  assert.deepEqual(
    model?.items.find((p) => p.name === "Waving arm")?.pivot,
    [0, 12, 0],
  );
  assert.equal(model?.items.at(-1)?.name, "Screen");
  const update = {
    command: { type: "class", patch: { step: 2, tools: { design: true } } },
  };
  assert.equal(ask(update), undefined);
  const approved = ask(update, teacher)?.command;
  assert(approved?.type === "class");
  const changed = classChanges(settings, approved, wave);
  assert.equal(changed.step, 1);
  assert.deepEqual(changed.tools, { design: true, files: false });
  assert(ask(redesign, { ...learner, settings: changed }));
  const feedback = { command: { type: "feedback", text: "Try a wider head." } };
  assert(!ask(feedback, teacher));
  const recipient = { id: "abc", at: "now", name: "Learner" };
  assert.deepEqual(
    ask(feedback, { ...teacher, recipient })?.recipient,
    recipient,
  );
  assert(!ask(feedback, { ...learner, recipient }));
  assert(!ask({ command: { type: "step", number: 2 } }));
  assert(!ask({ command: { type: "file", name: "model" } }));
  assert(
    !ask({ command: { type: "control", name: "resume" } }, learner, "build"),
  );
  assert(!ask({ command: { type: "view", name: "3D" }, run: true }));
  const submit = { command: { type: "work", name: "submit" } };
  assert(ask(submit));
  assert(!ask(submit, teacher));
  assert(!ask(submit, learner, "hint"));
  for (const [key, action] of Object.entries({
    controls: { run: true },
    work: submit,
    code: { code: "" },
    circuit: { wires: [] },
    navigation: { command: { type: "camera", name: "Top" } },
  })) {
    assert(
      !ask(action, {
        ...learner,
        settings: { ...settings, tools: { [key]: false } },
      }),
    );
  }
});
