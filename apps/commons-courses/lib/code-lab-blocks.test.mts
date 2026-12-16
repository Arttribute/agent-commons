import test from "node:test";
import assert from "node:assert/strict";
import {
  addCard,
  codeCards,
  editSlot,
  recipes,
  withCode,
  type Syntax,
} from "./code-lab/code-blocks.ts";
import {
  accepts,
  changePiece,
  connectBlock,
  programStacks,
  socketsFor,
} from "./code-lab/block-connections.ts";
import { lessonById, lessons } from "./code-lab/lessons.ts";
import {
  firstCodeView,
  settingsSchema,
  projectSchema,
} from "./code-lab/project.ts";
import { switchLanguage, languageOf } from "./code-lab/languages.ts";
import { studioDraft, studioWorkspace } from "./code-lab/studio-draft.ts";
import {
  allowsCommand,
  classChanges,
  commandSchema,
} from "./code-lab/commands.ts";
import {
  gameStarter,
  webStarter,
  artifactDocument,
} from "./code-lab/artifacts.ts";

function edit(
  code: string,
  syntax: Syntax,
  name: string,
  value: string,
  index = 0,
) {
  const card = codeCards(code, syntax).filter((c) =>
    c.fields.some((f) => f.name === name),
  )[index];
  assert.ok(card, name);
  return editSlot(code, card, card.fields.find((f) => f.name === name)!, value);
}
test("a block is a range into exactly one program, including custom code and comments", () => {
  for (const { starter } of lessons) {
    const syntax = languageOf(starter);
    for (const c of codeCards(starter.code, syntax))
      for (const f of c.fields) {
        assert.equal(
          starter.code.split("\n")[c.line].slice(f.start, f.end),
          f.value,
        );
        assert.equal(editSlot(starter.code, c, f, f.value), starter.code);
      }
  }
  const wave = lessonById("wave")!.starter;
  assert.equal(wave.blocks, undefined);
  const changed = edit(wave.code, "cpp", "Angle limit", "75");
  assert.equal(changed, wave.code.replace("min(145", "min(75"));
  assert.equal(edit(changed, "cpp", "Angle limit", "999"), changed);
  const session = withCode(wave, changed, true);
  assert.equal(
    switchLanguage(switchLanguage(session, "python"), "cpp").code,
    changed,
  );
  assert.ok(projectSchema.safeParse(session).success);
  const custom =
    "/*\ndelay(25);\n*/\nvoid setup() {}\nvoid loop() {\n  myMotor.turn();\n  delay(25);\n}\n";
  assert.equal(
    edit(custom, "cpp", "Wait (ms)", "90"),
    custom.replace("  delay(25);", "  delay(90);"),
  );
  const py = 's = """\nlimit = 100\n"""\nlimit = 100\nprint(limit)';
  assert.equal(
    edit(py, "python", "Value", "4"),
    py.replace("\nlimit = 100\nprint", "\nlimit = 4\nprint"),
  );
});
test("Uno pin changes regenerate only the derived setup, while handmade setup survives", () => {
  const blink = lessonById("blink")!.starter;
  const updated = withCode(blink, edit(blink.code, "cpp", "Pin", "8", 1), true);
  assert.match(updated.code, /pinMode\(8, OUTPUT\)/);
  assert.equal(updated.blocks?.[0].pin, 8);
  assert.ok(projectSchema.safeParse(updated).success);
  const code = updated.code.replace("9600", "19200");
  const manual = withCode(updated, code, true);
  assert.equal(manual.blocks, undefined);
  assert.equal(
    withCode(manual, edit(code, "cpp", "Pin", "12", 2), true).code.includes(
      "19200",
    ),
    true,
  );
  const extra = recipes("cpp", "uno", code).find((r) => r.title === "Repeat")!;
  assert.ok(addCard(code, extra, "cpp").includes("for (int i"));
});
test("join actions to a repeat, then move the whole group to setup without separating braces", () => {
  const code =
    "void setup() {\n}\nvoid loop() {\n  delay(200);\n  for (int i = 0; i < 3; i++) {\n    Serial.println(i);\n  }\n}\n";
  const root = programStacks(code, "cpp");
  assert.deepEqual(socketsFor(root, "cpp"), []);
  const from = root.items[1].body!;
  const repeat = from.items[1].body!;
  const first = socketsFor(repeat, "cpp")[0];
  assert.equal(accepts({ piece: from.items[1], from }, first, "cpp"), false);
  const moved = connectBlock(
    code,
    "cpp",
    { from, piece: from.items[0] },
    first,
  )!;
  assert.equal(moved.line, 4);
  const duplicated = changePiece(code, from.items[1], "duplicate", "cpp");
  const groups = programStacks(duplicated, "cpp").items[1].body!.items;
  assert.equal(groups.length, 3);
  assert.equal(changePiece(duplicated, groups[2], "delete", "cpp"), code);
  assert.match(moved.code, /\{\n    delay\(200\);\n    Serial/);
  const [setup, loop] = programStacks(moved.code, "cpp").items.map(
    (c) => c.body!,
  );
  const again = connectBlock(
    moved.code,
    "cpp",
    { from: loop, piece: loop.items[0] },
    socketsFor(setup, "cpp")[0],
  )!;
  assert.match(
    again.code,
    /setup\(\) \{\n  for .* \{\n    delay\(200\);\n    Serial.println\(i\);\n  }\n}\nvoid loop\(\) \{\n}\n/,
  );
});
test("Python keeps valid indentation, fills an emptied group, and leaves an else attached", () => {
  const source = "if 1 < 2:\n    print(1)\nelse:\n    print(2)\n";
  const tree = programStacks(source, "python");
  const [left, right] = tree.items.map((p) => p.body!);
  assert.equal(tree.items[0].movable, false);
  assert.equal(tree.items[1].movable, false);
  const moved = connectBlock(
    source,
    "python",
    { from: left, piece: left.items[0] },
    socketsFor(right, "python")[0],
  )!;
  assert.equal(
    moved.code,
    "if 1 < 2:\n    pass\nelse:\n    print(1)\n    print(2)\n",
  );
  const empty = programStacks(moved.code, "python").items[0].body!;
  const recipe = recipes("python", "python", moved.code).find(
    (r) => r.title === "Show a message",
  )!;
  const filled = connectBlock(
    moved.code,
    "python",
    { recipe },
    socketsFor(empty, "python")[0],
  )!;
  assert.match(filled.code, /    print\("Hello!"\)\nelse:/);
  assert.equal(
    changePiece(source, left.items[0], "delete", "python"),
    source.replace("print(1)", "pass"),
  );
});
test("game edits and additions run from the same source used in exported HTML", () => {
  const next = edit(
    edit(gameStarter, "game", "Star speed", "137"),
    "game",
    "Character size",
    "121",
  );
  assert.ok(next.includes("137+score*7") && next.includes(",x,y,121,"));
  assert.equal(edit(next, "game", "Text", "</strong><script>"), next);
  const box = recipes("game", undefined, next).find(
    (r) => r.title === "Draw a rectangle",
  )!;
  const drawn = addCard(next, box, "game");
  assert.match(
    drawn,
    /ctx.fillRect\(80, 80, 120, 60\);\s+requestAnimationFrame\(tick\)/,
  );
  assert.ok(artifactDocument(drawn, "My game", "").includes(drawn));
  const page = edit(webStarter, "web", "Horizontal position", "214");
  assert.ok(page.includes("lab.draw(ctx,214,310,470"));
  assert.ok(edit(page, "web", "Color", "#ff0011").includes("#ff0011"));
  assert.equal(
    edit("let n: number = 5;", "typescript", "Value", "15"),
    "let n: number = 15;",
  );
});
test("both manual and copilot-authored lessons accept an initial view, only an educator can update it", () => {
  for (const defaultCodeView of ["code", "blocks"] as const) {
    const draft = studioDraft.parse({ starterId: "game", defaultCodeView });
    const lesson = studioWorkspace(draft);
    const settings = settingsSchema.parse(lesson.studio);
    assert.equal(settings.defaultCodeView, defaultCodeView);
    const cmd = commandSchema.parse({
      type: "class",
      patch: { defaultCodeView: "blocks" },
    });
    if (cmd.type !== "class") throw new Error("wrong command");
    assert.equal(
      allowsCommand(
        cmd,
        { role: "educator", settings, stepCount: 3 },
        settings.starter,
        "build",
      ),
      true,
    );
    assert.equal(
      allowsCommand(
        cmd,
        { role: "learner", settings, stepCount: 3 },
        settings.starter,
        "run",
      ),
      false,
    );
    assert.equal(
      classChanges(settings, cmd, settings.starter).defaultCodeView,
      "blocks",
    );
  }
  assert.equal(
    studioDraft.safeParse({ starterId: "wave", defaultCodeView: "both" })
      .success,
    false,
  );
  assert.equal(firstCodeView("notebook"), "code");
  assert.equal(firstCodeView("uno"), "blocks");
});
