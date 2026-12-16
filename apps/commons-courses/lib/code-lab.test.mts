import assert from "node:assert/strict";
import test from "node:test";
import { lessons, lessonById } from "./code-lab/lessons.ts";
import {
  checkWork,
  projectSchema,
  generateSketch,
  settingsSchema,
  type Settings,
} from "./code-lab/project.ts";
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
