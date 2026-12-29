import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { canvasSize } from "./commons-motion/pixels.ts";
import { resolve } from "./commons-motion/look.ts";
import {
  accents, avatarSide, characters, colors, defaultLook, faceColors, faces, faceUrl, motionLook, newAgentLook, portrait, presetLook, readLook, shuffleLook,
} from "./agent-look.ts";

test("image-free agents start with the supplied plain neutral face and varied accents", () => {
  const looks = Array.from({ length: 256 }, (_, i) => defaultLook("agent-" + i));
  assert.deepEqual(looks[14], defaultLook("agent-14"));
  for (const look of looks) {
    assert.deepEqual(look, { ...presetLook("plain"), accent: look.accent });
    assert.equal(look.face, "sweet");
    assert.ok(accents.includes(look.accent));
    assert.equal(faceUrl(look).split("#")[0], "/agent-face/sweet.png");
  }
  assert.equal(new Set(looks.map((look) => look.accent)).size, accents.length);
  for (const look of [...looks, shuffleLook(), ...characters.map((name) => presetLook(name))]) {
    assert.equal(look.paper, "#ffffff");
  }
});

test("every recommended tint can start a new plain face and retains dark ink when saved", (t) => {
  const choices = Object.values(faceColors).filter((color) => color !== colors.White);
  const random = t.mock.method(Math, "random");
  const seen = new Set();
  for (let i = 0; i < choices.length; i++) {
    random.mock.mockImplementation(() => (i + 0.5) / choices.length);
    const look = newAgentLook();
    seen.add(look.paper);
    assert.deepEqual(look, { ...presetLook("plain"), paper: look.paper, accent: look.accent });
    assert.equal(motionLook(look).colors.ink, colors.Ink);
    assert.deepEqual(readLook(faceUrl(look)), look);
    assert.ok(accents.includes(look.accent));
  }
  assert.deepEqual(seen, new Set(choices));
});

test("exclude the last created face color regardless of activity order or canceled drafts", (t) => {
  const random = t.mock.method(Math, "random");
  const saved = (paper, day) => ({
    avatar: faceUrl({ ...presetLook("gamer"), paper }),
    createdAt: "2026-11-0" + day + "T12:00:00Z",
  });
  for (const previous of Object.values(faceColors)) {
    const agents = [saved(faceColors.Sky, 1), saved(previous.toUpperCase(), 3),
      saved(faceColors.Honey, 2), { ...saved(faceColors.Aqua, 4), isSystemManaged: true }];
    const seen = new Set();
    for (let i = 0; i < 16; i++) {
      random.mock.mockImplementation(() => i / 16);
      const draft = newAgentLook(agents);
      assert.notEqual(draft.paper, previous);
      assert.deepEqual(newAgentLook(agents.toReversed()), draft);
      seen.add(draft.paper);
    }
    assert.deepEqual(seen, new Set(Object.values(faceColors).filter((color) => color !== previous && color !== colors.White)));
  }
});

test("the editor still supports every alternate face and saved custom look", () => {
  for (const face of faces) {
    const chosen = { ...newAgentLook(), face };
    assert.deepEqual(readLook(faceUrl(chosen)), chosen);
    assert.equal(resolve(motionLook(chosen)).face, face);
  }
});

test("avatars keep a three-quarter pose across random defaults, character changes and saved looks", () => {
  const defaults = Array.from({ length: 256 }, (_, id) => defaultLook(String(id)));
  assert.deepEqual(new Set(defaults.map(avatarSide)), new Set(["left", "right"]));
  for (const look of [...defaults, ...characters.map(presetLook)]) {
    const side = avatarSide(look);
    assert.ok(side === "left" || side === "right");
    assert.equal(avatarSide(readLook(faceUrl(look))), side);
  }
});

test("a new agent, the character grid and custom edits round trip through avatar storage", () => {
  for (const name of characters) {
    assert.deepEqual(resolve(motionLook(presetLook(name))), resolve({ preset: name }));
  }
  for (const look of [...characters.map((name) => presetLook(name)), ...faces.map((face) => ({ ...presetLook("plain"), face })), shuffleLook(),
    { ...presetLook("plain"), paper: "#202020", accent: "#ff8800", tempo: "quick", finish: "flat", bolts: true },
  ]) {
    assert.deepEqual(readLook(faceUrl(look)), look);
    assert.ok(existsSync(new URL("../public" + faceUrl(look).split("#")[0], import.meta.url)));
    assert.equal(portrait(faceUrl(look)), undefined);
  }
  assert.equal(motionLook({ ...presetLook("plain"), paper: "#202020" }).colors.ink, "#ffffff");
});

test("preserve permanent photos, reject malformed faces, temporary previews and legacy placeholders", () => {
  for (const photo of ["/photos/custom.png", "https://cdn.example.org/pic", "data:image/png;base64,AA=="]) {
    assert.equal(portrait(photo), photo);
    assert.equal(readLook(photo), undefined);
  }
  const url = faceUrl(presetLook("plain"));
  for (const value of [null, "", "blob:tmp", "javascript:void(0)",
    url.replace("sweet", "unknown"), url.replace("ffffff", 'ff0000"'), url.replace(".png", "-etc.png"), url + "#v1-x",
  ]) {
    assert.equal(readLook(value), undefined);
    assert.equal(portrait(value), undefined);
  }
});

test("small controls are supersampled and previews never undershoot the display density", () => {
  assert.deepEqual(canvasSize(22, 22, 1), { width: 66, height: 66 });
  assert.deepEqual(canvasSize(88, 88, 1), { width: 176, height: 176 });
  for (const density of [1, 1.25, 1.5, 2, 3, 4]) {
    for (const size of [14, 22, 44, 120, 192, 256, 575.75]) {
      const { width, height } = canvasSize(size, size / 2, density);
      assert.ok(width >= size * density && height >= size / 2 * density);
    }
  }
});

test("Commons Copilot uses the exact plain preset and respects custom appearances", () => {
  for (const icon of [
    "/commons-copilot.png", "commons-copilot.png?v=1", "/ac-icon.svg",
    "https://www.agentcommons.io/commons-copilot.png", "https://staging.agentcommons.io/ac-icon.svg",
  ]) {
    const look = readLook(icon);
    assert.deepEqual(look, presetLook("plain"));
    assert.equal(avatarSide(look), "left");
    assert.equal(portrait(icon), undefined);
  }
  for (const photo of ["/photos/commons-copilot.png", "https://cdn.example.org/commons-copilot.png"]) {
    assert.equal(portrait(photo), photo);
    assert.equal(readLook(photo), undefined);
  }
  const custom = presetLook("musician");
  assert.deepEqual(readLook(faceUrl(custom)), custom);
});

test("common business uses the ZIP suit with a tie and preserves unrelated uploads", () => {
  for (const icon of ["/business-copilot.png", "https://business.agentcommons.io/business-copilot.png",
    "https://staging.business.agentcommons.io/business-copilot.png", "https://common-business.vercel.app/business-copilot.png"]) {
    const look = readLook(icon);
    assert.deepEqual(look, presetLook("suit"));
    assert.equal(avatarSide(look), "left");
    assert.equal(portrait(icon), undefined);
  }
  const upload = "https://cdn.example.org/business-copilot.png";
  assert.equal(portrait(upload), upload);
  assert.equal(readLook(upload), undefined);
});
