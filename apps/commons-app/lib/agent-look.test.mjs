import assert from "node:assert/strict";
import test from "node:test";
import {
  characters, colors, defaultLook, faces, faceUrl, motionLook, portrait, presetLook, readLook, shuffleLook,
} from "./agent-look.ts";

test("image-free agents get a repeatable selection with a range of faces and colors", () => {
  const looks = Array.from({ length: 256 }, (_, i) => defaultLook("agent-" + i));
  assert.deepEqual(looks[14], defaultLook("agent-14"));
  assert.equal(new Set(looks.map((look) => look.face)).size, faces.length);
  assert.equal(new Set(looks.map((look) => look.paper)).size, Object.keys(colors).length);
  assert.ok(looks.every((look) => look.preset === "plain"));
});

test("a new agent, the character grid and custom edits round trip through avatar storage", () => {
  for (const look of [...characters.map((name) => presetLook(name)), shuffleLook(),
    { ...presetLook("plain"), paper: "#202020", accent: "#ff8800", tempo: "quick", finish: "flat", bolts: true },
  ]) {
    assert.deepEqual(readLook(faceUrl(look)), look);
    assert.equal(portrait(faceUrl(look)), undefined);
  }
  assert.notEqual(motionLook({ ...presetLook("plain"), paper: "#202020" }).colors.ink, "#171521");
});

test("preserve permanent photos, reject malformed faces, temporary previews and legacy placeholders", () => {
  for (const photo of ["/photos/custom.png", "https://cdn.example.org/pic", "data:image/png;base64,AA=="]) {
    assert.equal(portrait(photo), photo);
    assert.equal(readLook(photo), undefined);
  }
  const url = faceUrl(presetLook("plain"));
  for (const value of [null, "", "/commons-copilot.png", "/ac-icon.svg", "blob:tmp", "javascript:void(0)",
    url.replace("sweet", "unknown"), url.replace("87e5c4", 'ff0000"'), url.replace(".svg", "-etc.svg"),
  ]) {
    assert.equal(readLook(value), undefined);
    assert.equal(portrait(value), undefined);
  }
});
