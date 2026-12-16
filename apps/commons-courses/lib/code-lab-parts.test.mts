import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  definitionSchema,
  newDefinition,
  behaviors,
  defaultPads,
  baseKind,
  behaviorRoles,
} from "./code-lab/part-definition.ts";
import { saveDefinition } from "./code-lab/part-library.ts";
import {
  projectSchema,
  settingsSchema,
  type Project,
} from "./code-lab/project.ts";
import {
  addPart,
  normalized,
  resolveCircuit,
  terminalName,
  withWiring,
} from "./code-lab/wiring.ts";
import { lessonById } from "./code-lab/lessons.ts";
import { coachAnswer } from "./code-lab/assistance.ts";
import { switchLanguage, languageOf, usesAVR } from "./code-lab/languages.ts";
import { courseFeed, feedSchema } from "./code-lab/guidance.ts";

const blank = {
  board: "uno",
  components: [],
  wires: [],
  code: "",
} satisfies Project;
const light = {
  ...newDefinition(),
  terminals: [
    { id: "IN", role: "A", edge: "left" as const, slot: 3 },
    { id: "OUT", role: "K", edge: "bottom" as const, slot: 4 },
    { id: "ALT", role: "A", edge: "top" as const, slot: 2 },
  ],
};
test("part schema, downloads and all designer presets agree", () => {
  const json = (name: string) =>
    JSON.parse(
      readFileSync(new URL("../public/" + name, import.meta.url), "utf8"),
    );
  const schema = json("commonlab-part-v1.schema.json");
  assert.deepEqual(schema.properties.behavior.enum, behaviors);
  assert.deepEqual(
    definitionSchema.parse(json("signal-light.part.json")),
    newDefinition(),
  );
  for (const behavior of behaviors) {
    const d = definitionSchema.parse({
      ...light,
      behavior,
      terminals: defaultPads(behavior),
    });
    assert.deepEqual(
      schema.allOf.find(
        (entry: { if: { properties: { behavior: { const: string } } } }) =>
          entry.if.properties.behavior.const === behavior,
      ).then.properties.terminals.items.properties.role.enum,
      behaviorRoles[behavior],
    );
    assert(
      projectSchema.safeParse(addPart(blank, baseKind(behavior), undefined, d))
        .success,
    );
  }
  for (const patch of [
    { script: "x" },
    { version: 2 },
    { name: "a,b" },
    { color: "url(file)" },
    { terminals: light.terminals.slice(1, 2) },
    { terminals: [...light.terminals, { ...light.terminals[0], id: "dup" }] },
    {
      terminals: [
        ...light.terminals,
        { ...light.terminals[0], slot: 4, id: "in" },
      ],
    },
    {
      terminals: [
        ...light.terminals,
        { ...light.terminals[0], slot: 4, id: "a.b" },
      ],
    },
    {
      terminals: [
        ...light.terminals,
        { ...light.terminals[0], slot: 4, id: "P5", role: "VCC" },
      ],
    },
  ])
    assert(!definitionSchema.safeParse({ ...light, ...patch }).success);
});
test("custom connector groups are isolated, aliases carry the same signal and shorts are flagged", () => {
  const header = {
    ...newDefinition(),
    behavior: "connector" as const,
    terminals: defaultPads("connector"),
  };
  const p = addPart(
    addPart(blank, "breadboard", undefined, header),
    "led",
    undefined,
    light,
  );
  p.wires = [
    { from: "D9", to: "0.IN1" },
    { from: "0.OUT1", to: "1.ALT" },
    { from: "GND", to: "0.IN2" },
    { from: "0.OUT2", to: "1.OUT" },
  ];
  assert(projectSchema.safeParse(p).success);
  const solved = resolveCircuit(p);
  assert.equal(solved.issue, "");
  assert.deepEqual(solved.components[1].pins, [9, 31]);
  assert.match(terminalName("1.ALT", p.components), /Signal light 2 · ALT/);
  p.wires.push({ from: "1.IN", to: "D7" });
  assert.match(resolveCircuit(p).issue, /share a direct wire/);
  assert(
    !projectSchema.safeParse({ ...p, wires: [{ from: "1.A", to: "D4" }] })
      .success,
  );
  assert(!projectSchema.safeParse({ ...p, wires: undefined }).success);
});
test("a placed part follows pin layout changes while connected roles remain protected", () => {
  const p = addPart(
    withWiring(saveDefinition(blank, light)),
    "led",
    undefined,
    light,
  );
  p.wires = [
    { from: "D10", to: "0.IN" },
    { from: "0.OUT", to: "GND" },
  ];
  const moved = saveDefinition(
    p,
    { ...light, terminals: light.terminals.map((t) => ({ ...t, slot: 2 })) },
    light.name,
  );
  assert.equal(normalized(moved).components[0].pins[0], 10);
  assert.deepEqual(moved.wires, p.wires);
  assert.throws(
    () => saveDefinition(p, newDefinition(), light.name),
    /Disconnect/,
  );
  assert.throws(() => saveDefinition(p, light), /unique/);
});
test("programs stay with the project, restore Uno blocks, reject incompatible runtimes and respect class permissions", () => {
  const base = normalized(lessonById("blink")!.starter);
  assert(usesAVR(base));
  const js = { ...switchLanguage(base, "javascript"), code: "console.log(77)" };
  const ts = switchLanguage(js, "typescript");
  const python = switchLanguage(ts, "python");
  assert.match(python.code, /from machine import Pin/);
  assert(!usesAVR(python));
  const restored = switchLanguage(projectSchema.parse(python), "cpp");
  assert.deepEqual(restored.blocks, base.blocks);
  assert.equal(restored.code, base.code);
  assert.equal(switchLanguage(restored, "javascript").code, js.code);
  assert(!projectSchema.safeParse({ ...js, blocks: base.blocks }).success);
  assert(
    !projectSchema.safeParse({
      ...lessonById("pico")!.starter,
      language: "cpp",
    }).success,
  );
  const settings = settingsSchema.parse({
    starter: saveDefinition(base, light),
    steps: ["Try it"],
    step: 0,
    pace: "guided",
    paused: false,
    ai: "build",
    tools: { code: false },
  });
  const context = { role: "learner" as const, settings, stepCount: 1 };
  const ask = (action: unknown, learner = true) =>
    coachAnswer(
      JSON.stringify({ reply: "Proposed", action }),
      "build",
      base,
      learner ? context : undefined,
    ).proposal;
  assert(!ask({ language: "typescript" }));
  assert.equal(
    languageOf(ask({ language: "typescript" }, false)!.project),
    "typescript",
  );
  const part = { op: "save", definition: light };
  assert(!ask({ part }));
  assert.equal(ask({ part }, false)?.project.library?.[0].name, light.name);
  assert.equal(
    ask({ part: { op: "place", name: light.name } })?.project.components.at(-1)
      ?.definition?.name,
    light.name,
  );
  assert(!ask({ part, run: true }, false));
});
test("guide placement works with every assigned source without adding another source", () => {
  for (const feed of [
    { mode: "tutor" },
    { mode: "live", url: "https://vimeo.com/123" },
    { mode: "recording", url: "https://video.example.org/sample.mp4" },
  ]) {
    assert.equal(
      courseFeed({ ...feed, placement: "guide" })?.placement,
      "guide",
    );
    assert.equal(courseFeed({ ...feed, placement: "picker" }), undefined);
  }
  assert(feedSchema.safeParse({ mode: "live", placement: "guide" }).success);
  assert.equal(courseFeed({ mode: "live", placement: "guide" }), undefined);
});
