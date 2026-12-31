import { presentationPages } from "./presentation-pages.ts";
import test from "node:test";
import assert from "node:assert/strict";

test("favors rendered slides in order and drops notes, source and unrelated embedded images", () => {
  const pages = presentationPages({ kind: "presentation", content: "Private notes", artifacts: [
    { kind: "presentation_slide_image", pageNumber: 2, url: "/two" },
    { kind: "image", url: "/source" },
    { kind: "presentation_slide_image", pageNumber: 1, url: "/one" },
  ] });
  assert.deepEqual(pages, [{ title: "Slide 1", image: "/one" }, { title: "Slide 2", image: "/two" }]);
  assert.deepEqual(presentationPages({ kind: "app", content: "untrusted" }), []);
});

test("text slide fallback omits presenter notes before rendering a frame", () => {
  const pages = presentationPages({ kind: "presentation", content:
    "--- Slide 1 ---\nPublic\nNotes:\nDo not share\n\n--- Slide 2 ---\nNext\nNotes:\nSecret" });
  assert.deepEqual(pages, [{ title: "Slide 1", text: "Public" }, { title: "Slide 2", text: "Next" }]);
});

test("workbook snapshots respect quotes and page rows and columns separately", () => {
  const pages = presentationPages({ kind: "spreadsheet", content:
    "## Sheet: Demo\nItem,Count,Total,Cost,Tax,Revenue\n" +
    Array.from({ length: 10 }, (_, index) => `"Trial, ${index}",10,20,30,40,50`).join("\n") });
  assert.equal(pages.length, 4);
  assert.equal(pages[0].rows[1][0], "Trial, 0");
  assert.equal(pages[0].rows.length, 9);
  assert.equal(pages[0].rows[0].length, 5);
  assert.deepEqual(pages[1].rows[0], pages[0].rows[0]);
  assert.deepEqual(pages[2].rows[0], ["Revenue"]);
});
