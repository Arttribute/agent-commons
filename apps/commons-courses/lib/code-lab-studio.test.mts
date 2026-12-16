import assert from "node:assert/strict";
import test from "node:test";
import { coachAnswer } from "./code-lab/assistance.ts";
import { artifactDocument, gameGeometry } from "./code-lab/artifacts.ts";
import { cloudAction, cloudEnabled, requestSchema } from "./code-lab/cloud.ts";
import { lessonById } from "./code-lab/lessons.ts";
import {
  projectSchema,
  settingsSchema,
  toolEnabled,
  checkWork,
  type Project,
} from "./code-lab/project.ts";
import { plans } from "./code-lab/studio-schema.ts";
import {
  activeProject,
  mergeProject,
  createInStudio,
  moveTo,
} from "./code-lab/studio.ts";
import { correction, creativeRequest } from "./code-lab/studio-response.ts";
import {
  refineSketch,
  relief,
  frontSketch,
  coversInk,
} from "./code-lab/sketch-design.ts";
import { freehand } from "./code-lab/sketch.ts";
import { visualSchema, describeSketch } from "./code-lab/vision.ts";
import { resolveCircuit, withWiring } from "./code-lab/wiring.ts";

const sketch = projectSchema.parse({
  ...lessonById("sketch")!.starter,
  sketch: [
    { kind: "ellipse", id: "face", x: 100, y: 0, w: 90, h: 90 },
    { kind: "line", id: "trunk", x: 145, y: 90, w: 0, h: 135 },
    { kind: "line", id: "arms", x: 15, y: 135, w: 260, h: 0 },
    { kind: "line", id: "left", x: 145, y: 225, w: -68, h: 100 },
    { kind: "line", id: "right", x: 145, y: 225, w: 68, h: 100 },
  ],
});
const items = sketch.sketch!;
const settings = settingsSchema.parse({
  starter: sketch,
  step: 0,
  steps: ["Design a character."],
  paused: false,
  pace: "guided",
  ai: "run",
});
const reply = (action: unknown) =>
  JSON.stringify({ reply: "Ready for review.", action });
test("a giant opaque body fails review even when the model labels it correctly", () => {
  const cover = {
    id: "cover",
    kind: "ellipse",
    x: 0,
    y: 0,
    w: 280,
    h: 330,
    fill: "#f0f0f0",
    text: "body",
  };
  const result = coachAnswer(
    reply({ drawing: [{ op: "add", item: cover }] }),
    "run",
    sketch,
  );
  assert.match(correction(result, sketch, { target: "refine" })!, /hide/);
  const after = result.proposal!.project.sketch!;
  assert(!coversInk(items, [after.at(-1)!, ...items]));
  const improved = refineSketch(after);
  assert(!improved.some((e) => e.id === "cover"));
  assert(items.every((s) => improved.some((e) => s.id === e.id)));
  assert(improved.length > items.length + 6);
  assert(!coversInk(items, improved));
});
test("faithful drawing coordinates, opt-in stills and strict visual payloads", () => {
  const stroke = freehand(
    "a",
    [
      { x: 240, y: 125 },
      { x: 270, y: 180 },
      { x: 380, y: 140 },
    ],
    {},
  );
  assert.deepEqual(describeSketch([stroke])!.objects[0].absolutePath, [
    [240, 125],
    [270, 180],
    [380, 140],
  ]);
  assert(
    !visualSchema.safeParse({ surface: "x", frame: "https://example.com" })
      .success,
  );
  assert(
    !visualSchema.safeParse({
      surface: "x",
      screen: "data:image/svg+xml;base64,AAAA",
    }).success,
  );
  assert(!toolEnabled(undefined, "auto"));
  assert(!toolEnabled(undefined, "screen"));
  assert(!cloudEnabled(settings));
  assert(cloudEnabled({ ...settings, tools: { cloud: true } }));
  assert(!cloudEnabled({ ...settings, tools: { cloud: true, files: false } }));
  assert(!cloudEnabled({ ...settings, tools: { cloud: true }, paused: true }));
});
test("refined sketch makes editable mounts and projects angled strokes back into the drawing", () => {
  const model = relief(refineSketch(items), "My drawing");
  assert(model.items.some((p) => p.parent));
  const legs = model.items.filter((p) => p.name.includes("leg"));
  assert.equal(legs.length, 2);
  assert(legs.every((p) => p.pivot));
  assert(frontSketch(model).some((e) => e.kind === "line" && e.h > 10));
  assert.equal(gameGeometry(model).length, model.items.length);
  const doc = artifactDocument("<p>hello</p>", "</script><img>", "", model);
  assert(!doc.includes("</script><img>"));
  assert(doc.includes("connect-src 'none'"));
  assert(doc.includes("lab="));
});
test("circuit plans have continuous wiring and do not overwrite an existing program", () => {
  for (const plan of plans) {
    const made = createInStudio(sketch, { target: "circuit", plan });
    const circuit = activeProject(made);
    assert(circuit.wires?.length, plan);
    assert(!resolveCircuit(withWiring(circuit)).issue, plan);
    assert.equal(made.board, "sketch");
    assert.deepEqual(made.sketch, sketch.sketch);
    if (plan === "walk") {
      assert.match(circuit.code, /arm.write\(65/);
      const legs = circuit.model!.items.filter((i) => i.shape === "leg");
      assert.equal(legs.length, 2);
      assert.notEqual(legs[0].motion!.reverse, legs[1].motion!.reverse);
    }
  }
  const existing = lessonById("wave")!.starter;
  const result = createInStudio(existing, { target: "circuit", plan: "rover" });
  assert.equal(result.code, existing.code);
  assert(!result.device);
});
test("one project survives changing tools, simulator edits, an assignment and a JSON round trip", () => {
  let p: Project = sketch;
  for (const target of [
    "model",
    "circuit",
    "game",
    "web",
    "image",
    "video",
  ] as const)
    p = createInStudio(p, { target });
  const opened = moveTo(p, "circuit");
  const code = "void setup(){} void loop(){}";
  const next = mergeProject(opened, {
    ...activeProject(opened),
    code,
    blocks: undefined,
  });
  const restored = projectSchema.parse(JSON.parse(JSON.stringify(next)));
  assert.equal(restored.device!.code, code);
  assert.equal(restored.code, "");
  assert.deepEqual(restored.sketch, items);
  assert.deepEqual(restored.studio!.game, p.studio!.game);
  assert.equal(
    checkWork(settings, { project: restored, note: "", step: 0 }),
    null,
  );
  assert(
    !projectSchema.safeParse({ ...sketch, studio: { open: "video" } }).success,
  );
  assert(!projectSchema.safeParse({ ...sketch, device: sketch }).success);
});
test("AI can make a custom program and working circuit from the board in one reviewed change", () => {
  const action = {
    create: { target: "circuit", plan: "wave" },
    code: "void setup(){} void loop(){}",
    run: true,
  };
  assert(!coachAnswer(reply(action), "build", sketch).proposal);
  const proposed = coachAnswer(reply(action), "run", sketch).proposal!;
  assert(proposed.run);
  assert.equal(proposed.target, "circuit");
  assert.equal(proposed.project.device!.code, action.code);
  const game = createInStudio(proposed.project, { target: "game" });
  const edited = coachAnswer(
    reply({ edits: [{ number: 1, patch: { name: "Chassis" } }] }),
    "build",
    game,
  ).proposal!;
  assert.equal(edited.project.model!.items[0].name, "Chassis");
  assert.equal(edited.project.studio?.game?.source, game.studio?.game?.source);
  assert.equal(edited.project.device!.code, action.code);
});
test("a request to explain never triggers an edit fallback. A sketch request can select a relevant view", () => {
  assert.equal(creativeRequest("How can I make a game?", sketch), undefined);
  assert.equal(
    creativeRequest("Do not change this drawing", sketch),
    undefined,
  );
  assert.equal(
    creativeRequest("Generate a realistic image from it", sketch)?.target,
    "image",
  );
  assert.equal(
    creativeRequest("Make it into a walking robot", sketch)?.plan,
    "walk",
  );
  assert.equal(
    creativeRequest("Make an interactive website", sketch)?.target,
    "web",
  );
});
test("each creative tool, execution and view command honors the educator ceiling", () => {
  const project = createInStudio(sketch, { target: "game" });
  for (const [tool, action] of [
    ["code", { create: { target: "game" } }],
    ["creative", { create: { target: "video" } }],
    ["design", { create: { target: "model" } }],
    ["circuit", { create: { target: "circuit" } }],
    ["navigation", { command: { type: "view", name: "Game" } }],
    [
      "drawing",
      {
        annotate: {
          view: "Sketch",
          x: 0.2,
          y: 0.3,
          body: "Try a moving joint.",
        },
      },
    ],
    ["controls", { run: true }],
  ] as const) {
    assert(coachAnswer(reply(action), "run", project).proposal, tool);
    assert(!coachAnswer(reply(action), "hint", project).proposal);
    const denied = coachAnswer(reply(action), "run", project, {
      role: "learner",
      stepCount: 1,
      settings: { ...settings, tools: { [tool]: false } },
    });
    assert(!denied.proposal, tool);
  }
  assert(
    !coachAnswer(
      reply({ command: { type: "view", name: "Video" } }),
      "build",
      project,
    ).proposal,
  );
});
test("storyboard preserves selected frames after the original changes", () => {
  const video = createInStudio(sketch, {
    target: "video",
    shots: [{ caption: "First", seconds: 3, ids: ["face"] }],
  });
  const edited = createInStudio(
    { ...video, sketch: [] },
    { target: "video", shots: [{ caption: "Close up", seconds: 1, reuse: 1 }] },
  );
  assert.equal(edited.studio!.video!.shots[0].sketch![0].id, "face");
  assert.throws(() =>
    createInStudio(video, {
      target: "video",
      shots: [{ caption: "Bad selection", seconds: 2, ids: ["unknown"] }],
    }),
  );
});
test("media quotes cannot run generation or silently change the approved price", async () => {
  const calls: string[] = [];
  const send = async (path: string) => {
    calls.push(path);
    return path.endsWith("quote")
      ? { estimatedCredits: 8 }
      : { jobId: "abc", status: "queued" };
  };
  const input = {
    modelKey: "image",
    inputItemIds: ["file"],
    prompt: "Render a tree",
  };
  const agent = async () => "agent";
  await cloudAction({ op: "quote", ...input }, send, agent);
  assert.deepEqual(calls, ["/canvas/quote"]);
  const request = {
    op: "generate" as const,
    ...input,
    approvedCredits: 7,
    requestId: crypto.randomUUID(),
  };
  await assert.rejects(cloudAction(request, send, agent), /estimate changed/);
  assert.equal(calls.length, 2);
  await cloudAction({ ...request, approvedCredits: 8 }, send, agent);
  assert.deepEqual(calls.slice(2), ["/canvas/quote", "/canvas/generations"]);
  assert(
    !requestSchema.safeParse({ action: { op: "status", jobId: "../secrets" } })
      .success,
  );
});
test("Arcade uses a private editable project and never publishes", async () => {
  const calls: string[] = [];
  const send = async (path: string, body?: unknown, method?: string) => {
    calls.push(path);
    if (path.endsWith("/status")) return { connected: true };
    if (path.endsWith("/projects")) return { projectId: "new" };
    assert.equal(method, "PUT");
    assert.deepEqual(body, {
      title: "Game",
      files: [{ path: "index.html", content: "<canvas>" }],
      entryFile: "index.html",
      replaceFiles: true,
    });
    return {};
  };
  await cloudAction(
    { op: "arcade", title: "Game", source: "<canvas>" },
    send,
    async () => "mine",
  );
  assert.deepEqual(calls, [
    "/agents/mine/arcade/status",
    "/agents/mine/arcade/projects",
    "/agents/mine/arcade/projects/new/game",
  ]);
});

import { modelOverride, modelKeySchema } from "./code-lab/copilot-models.ts";
import { reconcile, sameContent, sharedAction } from "./code-lab/together.ts";
import { projectFiles, portableDemo } from "./code-lab/kit.ts";
test("model keys resolve on the server and honor a class restriction", () => {
  assert.equal(modelOverride("opus", ["flash"]), false);
  assert.equal(modelOverride("default", ["flash"]), false);
  assert.deepEqual(modelOverride(undefined, ["flash"]), {
    provider: "google",
    modelId: "gemini-3.6-flash",
  });
  assert.equal(modelOverride("default"), undefined);
  assert.equal(modelKeySchema.safeParse("custom-provider").success, false);
  assert(!settingsSchema.safeParse({ ...settings, copilotModels: [] }).success);
});
test("personal view changes stay local, peer additions survive undo, conflicting shapes stay separate", () => {
  const a = { ...sketch, sketch: [...items, { ...items[0], id: "alice" }] };
  const b = { ...sketch, sketch: [...items, { ...items[0], id: "bob" }] };
  const mixed = reconcile(sketch, a, b)!;
  assert.equal(mixed.sketch!.length, items.length + 2);
  const undo = reconcile(a, sketch, mixed)!;
  assert.deepEqual(undo.sketch, b.sketch);
  const changed = (x: number) => ({
    ...sketch,
    sketch: [{ ...items[0], x }, ...items.slice(1)],
  });
  assert.equal(reconcile(sketch, changed(7), changed(15)), undefined);
  const project = createInStudio(a, { target: "game" });
  assert(sameContent(project, moveTo(project, "home")));
  assert.equal(
    reconcile(project, moveTo(project, "home"), { ...project, sketch: items })!
      .studio!.open,
    "home",
  );
  assert(
    !sharedAction.safeParse({
      op: "mode",
      key: "../abc",
      mode: "view",
      tab: crypto.randomUUID(),
    }).success,
  );
});
test("two source edits merge on different lines and flag overlaps", () => {
  const p = lessonById("javascript")!.starter;
  const base = { ...p, code: "a\nb\nc" };
  assert.equal(
    reconcile(base, { ...p, code: "a1\nb\nc" }, { ...p, code: "a\nb\nc2" })!
      .code,
    "a1\nb\nc2",
  );
  assert(
    !reconcile(base, { ...p, code: "ax\nb\nc" }, { ...p, code: "ay\nb\nc" }),
  );
});
test("a portable demo contains the editable sources and a safe entry page", () => {
  const video = createInStudio(sketch, {
    target: "video",
    shots: [{ caption: "Start <here>", seconds: 2.5 }],
  });
  const speech = createInStudio(video, { target: "audio" });
  const p = createInStudio(
    createInStudio(speech, { target: "circuit", plan: "wave" }),
    { target: "game" },
  );
  const files = projectFiles(p);
  assert.match(files["story/captions.vtt"], /00:00:02.500/);
  assert.equal(files["story/audio.txt"], "Start <here>");
  assert.match(files["firmware/sketch/sketch.ino"], /Servo.h/);
  assert(files["circuit/connections.csv"].includes("D9"));
  const demo = portableDemo(p, "</h1><img onerror=bad>", "", []);
  assert(!demo["index.html"].includes("<img onerror=bad>"));
  assert(demo["index.html"].includes('sandbox="allow-scripts"'));
  assert.deepEqual(
    JSON.parse(demo["commonlab-project.json"]),
    JSON.parse(JSON.stringify(p)),
  );
});
test("the Canvas catalog carries model-specific settings and excludes unavailable providers", async () => {
  const tts = {
    kind: "audio",
    displayName: "Speech",
    modelKey: "voice",
    operations: ["generate"],
    inputKinds: [],
    maxInputs: 0,
    available: true,
    settings: [
      {
        key: "voice",
        type: "select",
        label: "Voice",
        options: [{ label: "A", value: "a" }],
      },
    ],
  };
  const request = async () => ({
    models: [tts, { ...tts, available: false }, { ...tts, kind: "music" }],
  });
  const result = await cloudAction(
    { op: "models", kind: "audio" },
    request,
    async () => "test",
  );
  assert("models" in result);
  assert.deepEqual(result.models, [tts]);
});
