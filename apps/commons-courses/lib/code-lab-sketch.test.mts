import assert from "node:assert/strict";
import test from "node:test";
import { lessonById } from "./code-lab/lessons.ts";
import { projectSchema, settingsSchema } from "./code-lab/project.ts";
import {
  callAction,
  courseFeed,
  feedSchema,
  isCall,
  videoSource,
} from "./code-lab/guidance.ts";
import { coachAnswer } from "./code-lab/assistance.ts";
import { classChanges } from "./code-lab/commands.ts";
import {
  duplicateItems,
  editSketch,
  freehand,
  moveItems,
  pencilPath,
  sweepEraser,
  removeItems,
  resizeItem,
  resolved,
  sketchEdits,
  sketchSchema,
} from "./code-lab/sketch.ts";

const lesson = lessonById("flow")!;
const flow = lesson.starter;
const items = flow.sketch!;
const settings = settingsSchema.parse({
  starter: flow,
  step: 0,
  steps: lesson.steps,
  paused: false,
  ai: "build",
  pace: "guided",
});
test("arrows stay on shape boundaries when moved, copied and detached", () => {
  const wire = items.find((item) => item.id === "read")!;
  const start = resolved(wire, items);
  assert.equal(start.x, 164);
  assert.equal(start.w, 78);
  const moved = moveItems(items, new Set(["sensor"]), -80, 0);
  assert.equal(resolved(wire, moved).w, 158);
  const copy = duplicateItems(moved, new Set(["read", "sensor", "near"]));
  assert.equal(copy.at(-1)?.from, copy.at(-3)?.id);
  assert.equal(copy.at(-1)?.to, copy.at(-2)?.id);
  const removed = removeItems(copy, new Set(["near"]));
  const end = removed.find((i) => i.id === "read")!;
  assert.equal(end.to, null);
  assert.equal(end.x + end.w, 242);
  assert(sketchSchema.safeParse(removed).success);
  assert.deepEqual(items, lesson.starter.sketch);
});

test("sketches have bounded plain data and can live with any lab", () => {
  for (const id of [
    "notebook",
    "wave",
    "blink",
    "regression",
    "pico",
    "javascript",
    "python",
    "tag",
  ]) {
    const p = { ...lessonById(id)!.starter, sketch: items };
    assert.deepEqual(
      projectSchema.parse(JSON.parse(JSON.stringify(p))).sketch,
      items,
    );
  }
  for (const invalid of [
    { code: "print(0)" },
    { sketch: undefined },
    { components: lessonById("pico")!.starter.components },
  ])
    assert(!projectSchema.safeParse({ ...flow, ...invalid }).success);
  for (const invalid of [
    { stroke: "url(https://example.org)" },
    { kind: "iframe" },
    { x: Infinity },
    { w: -20 },
    { text: "x".repeat(701) },
    { extra: "data" },
    { from: "other" },
  ])
    assert(!sketchSchema.safeParse([{ ...items[0], ...invalid }]).success);
  assert(!sketchSchema.safeParse([...items, items[0]]).success);
  assert(
    !sketchSchema.safeParse(items.filter((n) => n.id !== "sensor")).success,
  );
  const line = freehand(
    "p",
    [
      { x: 1, y: 2 },
      { x: 5, y: 4 },
    ],
    {},
  );
  assert.deepEqual(resizeItem(line, 4, 8, 40, 40).points, [
    [0, 0],
    [40, 40],
  ]);
});

test("pencil strokes retain taps, turns and the release point past the sample limit", () => {
  const dot = { x: 2, y: 9 };
  assert.deepEqual(pencilPath([dot], 1), [dot, dot]);
  const stroke = Array.from({ length: 4201 }, (_, i) => ({
    x: i,
    y: Math.abs(i - 2024),
  }));
  const thin = pencilPath(stroke, 1);
  assert.deepEqual(thin, [stroke[0], stroke[2024], stroke.at(-1)]);
  assert(sketchSchema.safeParse([freehand("p", thin, {})]).success);
  const dense = stroke
    .map(({ x }) => ({ x, y: x % 2 ? 0 : 10 }))
    .slice(0, 1650);
  const reduced = pencilPath(dense, 5);
  assert.equal(reduced.length, 1600);
  assert.deepEqual(reduced.at(-1), dense.at(-1));
  assert.equal(dense.length, 1650);
});

test("pencil detail follows zoom and very small marks stay editable", () => {
  const points = Array.from({ length: 41 }, (_, x) => ({
    x,
    y: x === 20 ? 0.3 : 0,
  }));
  assert.equal(pencilPath(points, 1).length, 2);
  assert(pencilPath(points, 4).includes(points[20]));
  assert.deepEqual(pencilPath(points.slice(18, 22), 1), points.slice(18, 22));
});

test("the eraser crosses sparse events, includes release and never repeats a stationary tap", () => {
  const from = { x: 942, y: 188 },
    to = { x: 22, y: 800 };
  const touches: { x: number; y: number }[] = [];
  const collect = (x: number, y: number) => touches.push({ x, y });
  sweepEraser(from, from, collect);
  assert.equal(touches.length, 0);
  sweepEraser(from, to, collect);
  assert.deepEqual(touches.at(-1), to);
  let prev = from;
  for (const point of touches) {
    assert(Math.hypot(point.x - prev.x, point.y - prev.y) <= 4.0001);
    prev = point;
  }
});

test("reviewed sketch operations preserve the project and respect tool limits", () => {
  const p = { ...lessonById("wave")!.starter, sketch: items };
  const drawing = sketchEdits.parse([
    {
      op: "add",
      item: {
        kind: "note",
        id: "idea",
        x: 90,
        y: 60,
        w: 123,
        h: 120,
        text: "Try turning",
      },
    },
    { op: "edit", id: "sensor", patch: { text: "Read sonar" } },
  ]);
  const raw = JSON.stringify({ reply: "Review", action: { drawing } });
  const proposal = coachAnswer(raw, "build", p).proposal!;
  assert.equal(proposal.project.sketch?.[0].text, "Read sonar");
  assert.deepEqual(proposal.project.model, p.model);
  assert.equal(proposal.project.code, p.code);
  assert.equal(verified({ run: true, drawing }), undefined);
  assert.equal(verified({ drawing }, false), undefined);
  assert.equal(coachAnswer(raw, "hint", flow).proposal, undefined);
  assert.equal(
    editSketch(
      items,
      sketchEdits.parse([{ op: "edit", id: "absent", patch: { x: 2 } }]),
    ),
    undefined,
  );
  function verified(action: unknown, allow = true) {
    return coachAnswer(
      JSON.stringify({ reply: "Review", action }),
      "run",
      flow,
      {
        role: "learner",
        stepCount: 4,
        settings: { ...settings, tools: { drawing: allow } },
      },
    ).proposal;
  }
});

test("an educator sets exactly one feed and links are limited to supported media", () => {
  const url = "https://media.example.test/intro.mp4?token=1";
  assert.equal(videoSource(url)?.url, url);
  assert.equal(
    videoSource("https://youtube.com/live/abcDE123456")?.url,
    "https://www.youtube-nocookie.com/embed/abcDE123456",
  );
  assert.equal(
    videoSource("https://vimeo.com/12345")?.url,
    "https://player.vimeo.com/video/12345?dnt=1",
  );
  for (const link of [
    "javascript:alert(1)",
    "http://example.org/x.mp4",
    "https://youtube.com.fake.test/watch?v=abcDE123456",
    "https://a:b@example.org/a.webm",
    "https://invalid.example.test/x.html",
  ])
    assert.equal(videoSource(link), null);
  for (const feed of [
    { mode: "recording" },
    { mode: "off", url },
    { mode: "tutor", url },
    { mode: "live", url, other: "tutor" },
  ])
    assert(!feedSchema.safeParse(feed).success);
  assert(isCall({ mode: "live" }));
  assert(!isCall({ mode: "live", url }));
  assert.equal(courseFeed({ mode: "live" }), undefined);
  assert.equal(courseFeed({ mode: "recording", url })?.url, url);
  const raw = JSON.stringify({
    reply: "Ready",
    action: {
      command: { type: "class", patch: { feed: { mode: "recording", url } } },
    },
  });
  assert(
    !coachAnswer(raw, "build", flow, {
      role: "learner",
      stepCount: 4,
      settings,
    }).proposal,
  );
  const command = coachAnswer(raw, "build", flow, {
    role: "educator",
    stepCount: 4,
    settings,
  }).proposal?.command;
  assert(command?.type === "class");
  assert.equal(classChanges(settings, command, flow).feed?.url, url);
  assert(
    !callAction.safeParse({ type: "request", offer: "s".repeat(50000) })
      .success,
  );
  assert(
    !callAction.safeParse({
      type: "request",
      offer: "example offer",
      learnerId: "someone else",
    }).success,
  );
});
