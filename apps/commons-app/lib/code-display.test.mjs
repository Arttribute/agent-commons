import assert from "node:assert/strict";
import test from "node:test";
import { canFormat, codeLanguage, foldRanges, lineForSource, revealLine } from "./code-display.ts";
import { formatCode } from "./format-code.ts";

test("formats minified HTML with embedded code and maps notes back to source", async () => {
  const input = '<!doctype html><html><head><style>body{color:red;background:white}</style></head>\n<body><main>Hello</main>\n<script>function add(){return 1+1;}</script></body></html>';
  const view = await formatCode(input, "html");
  assert.match(view.text, /color: red;/);
  assert.match(view.text, /return 1 \+ 1;/);
  const lines = view.text.split("\n");
  assert.deepEqual(view.source[lines.findIndex(s => s.includes("Hello"))], { start: 2, end: 2 });
  assert.equal(view.source[lines.findIndex(s => s.includes("return"))].start, 3);
  assert.match(lines[lineForSource(view.source, 2) - 1], /body|main/);
});

test("uses the complete original range for reformatted TypeScript and ignores unsupported input", async () => {
  const value = await formatCode("const x=[\n  1,\n  2\n];", "typescript");
  assert.equal(value.text, "const x = [1, 2];");
  assert.deepEqual(value.source, [{ start: 1, end: 4 }]);
  assert.equal(await formatCode("const x = [1, 2];\n", "typescript"), null);
  assert.equal(codeLanguage("markup", "page.html"), "html");
  assert.equal(codeLanguage("markup", "art.svg"), "svg");
  assert.equal(codeLanguage("js"), "javascript");
  assert.equal(canFormat("html", "x".repeat(300000)), false);
  assert.equal(canFormat("python", "x = 1"), false);
  assert.equal(await formatCode("abc", "unknown"), null);
});

test("reveals nested sections without expanding unrelated ones", () => {
  const ranges = foldRanges("run() {\n  if (ready) {\n    log('}');\n  }\n}\n\nnext() {\n  call();\n}");
  assert.deepEqual([...ranges], [[2, 3], [1, 4], [7, 8]]);
  const closed = new Set(ranges.keys());
  assert.deepEqual([...revealLine(closed, ranges, 3)], [7]);
  assert.equal(revealLine(closed, ranges, 7), closed);
  assert.deepEqual([...foldRanges("def f():\n\tif ok:\n\t\treturn 1\n\treturn 0\nf()")], [[2, 3], [1, 4]]);
});
