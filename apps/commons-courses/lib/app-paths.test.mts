import test from "node:test";
import assert from "node:assert/strict";
import {
  appPathProgress,
  courseAppPaths,
  courseLessonProgress,
  lessonForApp,
  resolveAppPath,
} from "./app-paths.ts";

const paths = [
  { id: "one", label: "One", lessonKeys: ["0:0", "1:0", "1:1", "2:0", "3:0"] },
  { id: "two", label: "Two", lessonKeys: ["0:0", "1:2", "2:1", "3:0"] },
  { id: "three", label: "Three", lessonKeys: ["0:0", "1:3", "2:2", "3:0"] },
];
const course = { modules: [1, 4, 3, 1].map((n) => ({ lessons: Array(n).fill({}) })), appPaths: paths };

test("a new learner chooses an app, shared lessons retain it, and old links open in the right app", () => {
  assert.deepEqual(courseAppPaths(course), paths);
  assert.equal(resolveAppPath(paths, "0:0", "unknown"), undefined);
  assert.equal(resolveAppPath(paths, "0:0", null, "two"), paths[1]);
  assert.equal(resolveAppPath(paths, "1:3", null, "one"), paths[2]);
  assert.equal(resolveAppPath(paths, "3:0", "two", "one"), paths[1]);
  assert.equal(resolveAppPath(paths, "1:0", "three"), paths[0]);
});

test("switching apps keeps the topic and preserves shared lessons", () => {
  assert.equal(lessonForApp(paths[1], "1:1"), "1:2");
  assert.equal(lessonForApp(paths[0], "1:1"), "1:1");
  assert.equal(lessonForApp(paths[2], "3:0"), "3:0");
});

test("each app can finish independently and doing another app never revokes completion", () => {
  for (const path of paths) {
    assert.equal(courseLessonProgress(course, path.lessonKeys), 100);
    assert.equal(courseLessonProgress(course, [...path.lessonKeys, "1:3"]), 100);
  }
  const mixed = ["0:0", "1:2", "1:2", "2:2", "3:0", "9:9"];
  assert.equal(courseLessonProgress(course, mixed), 75);
  assert.equal(appPathProgress(paths[0], mixed), 40);
  assert.equal(courseLessonProgress(course, [], "certificate"), 100);
});

test("ordinary courses and incomplete configurations use the full course", () => {
  assert.equal(courseLessonProgress({ modules: course.modules }, ["1:3"]), 11);
  for (const appPaths of [
    [],
    paths.slice(0, 2),
    [...paths, paths[0]],
    [{ ...paths[0], lessonKeys: ["0:0", "1:0", "1:1", "3:0"] }, ...paths.slice(1)],
    [{ ...paths[0], lessonKeys: [...paths[0].lessonKeys, "7:0"] }, ...paths.slice(1)],
    [{ ...paths[0], lessonKeys: ["0:0", "1:1", "1:0", "2:0", "3:0"] }, ...paths.slice(1)],
  ]) {
    assert.deepEqual(courseAppPaths({ ...course, appPaths }), []);
  }
});
