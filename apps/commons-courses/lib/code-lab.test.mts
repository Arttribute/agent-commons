import assert from "node:assert/strict";
import test from "node:test";
import {
  normalized,
  withWiring,
  removePart,
  addPart,
  resolveCircuit,
} from "./code-lab/wiring.ts";
import { lessons, lessonById } from "./code-lab/lessons.ts";
import {
  checkWork,
  projectSchema,
  generateSketch,
  settingsSchema,
  type Settings,
} from "./code-lab/project.ts";
import { reviewChanges } from "./code-lab/review.ts";
import { allowedLevel, coachAnswer } from "./code-lab/assistance.ts";
import {
  notebookFile,
  packCells,
  readNotebook,
  splitCells,
} from "./code-lab/notebook.ts";

const blink = lessonById("blink")!.starter;
const pico = lessonById("pico")!.starter;
const settings: Settings = {
  steps: ["A", "B"],
  step: 0,
  starter: blink,
  pace: "guided",
  ai: "hint",
  paused: false,
};
test("each starter can be assigned and restored, including both boards and the model lessons", () => {
  assert.equal(new Set(lessons.map((l) => l.id)).size, lessons.length);
  for (const { steps, starter } of lessons) {
    const input = { ...settings, starter, steps };
    assert.deepEqual(settingsSchema.parse(input), input);
    if (starter.blocks)
      assert.equal(generateSketch(starter.blocks), starter.code);
  }
});
test("project validation rejects board mismatches and conflicting or impossible signals", () => {
  for (const components of [
    [{ kind: "dial", pins: [2], value: 50 }],
    [{ kind: "sonar", pins: [3], value: 50 }],
    [{ kind: "motor", pins: [4], value: 0 }],
    [{ kind: "button", pins: [5], value: 2 }],
    [...blink.components, ...blink.components],
    [{ kind: "led", pins: [90], value: 0 }],
  ])
    assert.equal(
      projectSchema.safeParse({ ...blink, components }).success,
      false,
    );
  assert.equal(
    projectSchema.safeParse({ ...blink, code: "changed" }).success,
    false,
  );
  assert.equal(
    projectSchema.safeParse({
      ...pico,
      components: lessonById("rover")!.starter.components,
    }).success,
    false,
  );
});
test("only work on the current board and released step can be saved during guided practice", () => {
  const draft = { project: blink, step: 0, note: "" };
  assert.equal(checkWork(settings, draft), null);
  assert.ok(checkWork(settings, { ...draft, project: pico }));
  assert.ok(checkWork({ ...settings, paused: true }, draft));
  assert.ok(checkWork(settings, { ...draft, step: 1 }));
  assert.equal(
    checkWork({ ...settings, pace: "independent" }, { ...draft, step: 1 }),
    null,
  );
  assert.ok(
    checkWork({ ...settings, pace: "independent" }, { ...draft, step: 9 }),
  );
});
test("neither a prompt nor the model response elevates the learner's assistance level", () => {
  assert.equal(allowedLevel("run", "build"), "build");
  assert.equal(allowedLevel("off", "run"), "off");
  const policy = {
    enabled: true,
    explainCurrentActivity: true,
    coachResponses: true,
    useCourseMaterials: true,
    giveDirectExplanations: false,
  };
  assert.equal(allowedLevel("run", "run", policy), "hint");
  assert.equal(
    allowedLevel("run", "run", { ...policy, enabled: false }),
    "off",
  );
  const text = JSON.stringify({
    reply: "Try the LED.",
    action: { code: "void setup(){} void loop(){}", run: true },
  });
  assert.equal(coachAnswer(text, "hint", blink).proposal, undefined);
  assert.equal(coachAnswer(text, "off", blink).proposal, undefined);
  assert.equal(coachAnswer(text, "build", blink).proposal?.run, false);
  const change = coachAnswer(text, "run", blink).proposal;
  assert.equal(change?.run, true);
  assert.equal(change?.project.blocks, undefined);
  assert.equal(change?.project.board, "uno");
});
test("assistant proposals allow valid rewiring but reject unsupported operations and open circuits", () => {
  const answer = (action: unknown) =>
    coachAnswer(JSON.stringify({ reply: "Test", action }), "run", blink);
  assert.equal(answer({ run: true }).proposal?.run, true);
  assert.equal(
    answer({ components: [{ kind: "led", pins: [7], value: 0 }] }).proposal
      ?.project.components[0].pins[0],
    7,
  );
  for (const action of [
    { submit: true },
    { board: "pico" },
    { components: [{ kind: "led", pins: [null], value: 0 }], run: true },
    { components: [...blink.components, ...blink.components] },
    { code: "x".repeat(24001) },
  ])
    assert.equal(answer(action).proposal, undefined);
});
test("notebook exchange keeps code and Markdown, ignores imported outputs and supports Jupyter line arrays", () => {
  const code = lessonById("regression")!.starter.code;
  assert.equal(packCells(splitCells(code)), code);
  assert.equal(readNotebook(JSON.parse(notebookFile(code))), code);
  const imported = readNotebook({
    cells: [
      { cell_type: "markdown", source: ["Hello"] },
      {
        cell_type: "code",
        source: ["x=1\n", "print(x)"],
        outputs: [{ text: "untrusted" }],
      },
    ],
  });
  assert.equal(splitCells(imported)[0].markdown, true);
  assert.equal(splitCells(imported)[1].source, "x=1\nprint(x)");
  assert.doesNotMatch(imported, /untrusted/);
});
test("the regression and classifier actually train and evaluate in the shipped MicroPython runtime", async () => {
  const pkg = "@micropython/micropython-webassembly-pyscript";
  const { loadMicroPython } = await import(pkg);
  const output: string[] = [];
  const mp = await loadMicroPython({
    url: new URL("micropython-ulab.wasm", import.meta.resolve(pkg)).pathname,
    stdout: (text: string) => output.push(text),
  });
  mp.runPython("def plot(values):\n    assert values[-1] < values[0]");
  for (const id of ["regression", "classifier"]) {
    for (const cell of splitCells(lessonById(id)!.starter.code))
      mp.runPython(cell.source);
  }
  assert.match(output.join("\n"), /Mean absolute error \(m\) 0\.41/);
  assert.match(output.join("\n"), /Accuracy \(%\) 100/);
});

test("old projects reopen with individual electrical terminals and the same program and signal pins", () => {
  for (const { starter } of lessons.filter(
    (l) => l.starter.board === "uno" || l.starter.board === "pico",
  )) {
    const project = normalized(starter);
    assert.deepEqual(projectSchema.parse(project), project);
    assert.equal(project.code, starter.code);
    assert.ok(project.wires?.length);
    assert.equal(resolveCircuit(withWiring(project)).issue, "");
    assert.deepEqual(
      project.components.slice(0, starter.components.length).map((c) => c.pins),
      starter.components.map((c) => c.pins),
    );
    assert.deepEqual(normalized(project), project);
  }
});
test("wiring persists while components move, and terminal references survive a removal", () => {
  const p = addPart(withWiring(blink), "led");
  p.wires.push(
    { from: "2.A", to: "0.A", via: [{ x: 302, y: 290 }], color: "green" },
    { from: "0.K", to: "2.K" },
  );
  const next = normalized(p);
  assert.deepEqual(next.components[2].pins, [13]);
  const saved = projectSchema.parse(JSON.parse(JSON.stringify(next)));
  assert.deepEqual(saved, next);
  const removed = removePart(withWiring(next), 1);
  assert.deepEqual(
    removed.wires.map((w) => [w.from, w.to]),
    [
      ["0.K", "GND"],
      ["1.A", "0.A"],
      ["0.K", "1.K"],
    ],
  );
  assert.match(resolveCircuit(removed).issue, /Anode/);
});
test("breadboard holes share a column within each bank, while a gap or crossed wire doesn't conduct", () => {
  const p = addPart(withWiring(blink), "breadboard");
  p.wires[0] = { from: "D8", to: "2.A1" };
  p.wires.push({ from: "2.E1", to: "1.1" });
  const closed = resolveCircuit(p);
  assert.equal(closed.issue, "");
  assert.deepEqual(closed.components[0].pins, [8, 31]);
  for (const from of ["2.E2", "2.F1"]) {
    p.wires[p.wires.length - 1].from = from;
    assert.match(resolveCircuit(p).issue, /Anode/);
  }
  p.wires.push({ from: "2.B1", to: "GND" });
  assert.match(resolveCircuit(p).issue, /direct wire/);
});
test("a pushbutton can switch the LED through a passive component without a second board signal", () => {
  const p = addPart(withWiring(blink), "button");
  p.wires[0] = { from: "D8", to: "2.1A" };
  p.wires.push({ from: "2.2B", to: "1.1" });
  assert.ok(projectSchema.safeParse(normalized(p)).success);
  const off = resolveCircuit(p);
  assert.equal(off.issue, "");
  assert.deepEqual(off.components[0].pins, [31, 31]);
  p.components[2].value = 1;
  assert.deepEqual(resolveCircuit(p).components[0].pins, [8, 31]);
});
test("copilot changes use the same connection graph, keep bends on code edits, and reject invalid or shorted runs", () => {
  const p = withWiring(blink);
  p.wires[0].via = [{ x: 315, y: 343 }];
  const answer = (action: object) =>
    coachAnswer(JSON.stringify({ reply: "Try this", action }), "run", p);
  assert.deepEqual(answer({ code: p.code }).proposal?.project.wires, p.wires);
  const wires = p.wires.map((w) => ({
    ...w,
    to: w.to === "D13" ? "D10" : w.to,
  }));
  assert.equal(
    answer({ wires, run: true }).proposal?.project.components[0].pins[0],
    10,
  );
  for (const extra of [
    { from: "1.1", to: "5V" },
    { from: "GND", to: "5V" },
    { from: "D3", to: "9.GND" },
    { from: "D8", to: "0.TRIG" },
    { from: "D2", to: "0.K", via: [{ x: 9000, y: 2 }] },
    p.wires[0],
  ]) {
    assert.equal(
      answer({ wires: [...p.wires, extra], run: true }).proposal,
      undefined,
    );
  }
});

test("copilot review distinguishes rewiring from component and block edits", () => {
  const project = withWiring(blink);
  const wires = project.wires.map((w) => ({
    ...w,
    to: w.to === "D13" ? "D8" : w.to,
  }));
  const review = reviewChanges(project, normalized({ ...project, wires }));
  assert.deepEqual(
    review.removed.map((w) => w.to),
    ["D13"],
  );
  assert.deepEqual(
    review.added.map((w) => w.to),
    ["D8"],
  );
  assert.equal(review.partsChanged, false);
  assert.equal(review.codeChanged, false);
  assert.equal(review.blocksRemoved, false);
  const edit = reviewChanges(project, {
    ...project,
    code: "void setup() {}",
    blocks: undefined,
    components: project.components.slice(1),
  });
  assert.equal(edit.codeChanged, true);
  assert.equal(edit.blocksRemoved, true);
  assert.equal(edit.partsChanged, true);
});

test("wire review recognizes reversed endpoints but reports changed bends and colors", () => {
  const project = withWiring(blink);
  const [first, ...rest] = project.wires;
  const via = [
    { x: 331, y: 141 },
    { x: 412, y: 141 },
  ];
  const base = { ...project, wires: [{ ...first, via }, ...rest] };
  const reversed = {
    ...first,
    from: first.to,
    to: first.from,
    via: [...via].reverse(),
  };
  const same = reviewChanges(base, { ...project, wires: [...rest, reversed] });
  assert.deepEqual(same.added, []);
  assert.deepEqual(same.removed, []);
  const rerouted = reviewChanges(base, { ...project, wires: [first, ...rest] });
  assert.deepEqual(rerouted.removed, [base.wires[0]]);
  const recolored = reviewChanges(base, {
    ...project,
    wires: [{ ...reversed, color: "violet" }, ...rest],
  });
  assert.deepEqual(
    recolored.added.map((w) => w.color),
    ["violet"],
  );
});
