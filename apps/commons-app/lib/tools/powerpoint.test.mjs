import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { slideParts } from "./powerpoint.ts";

test("reads only slide layout and raster entries, excluding notes, macros and external resources", async () => {
  const xml = strToU8("<p:sld/>");
  const files = await slideParts(new Response(zipSync({
    "ppt/presentation.xml": xml,
    "ppt/slides/slide12.xml": xml,
    "ppt/slides/_rels/slide12.xml.rels": xml,
    "ppt/notesSlides/notesSlide12.xml": strToU8("PRIVATE"),
    "ppt/vbaProject.bin": xml,
    "ppt/media/image-2.jpg": xml,
    "ppt/media/../notes.png": xml,
    "ppt/media/executable.svg": xml,
    "https://example.com/linked.png": xml,
  })));
  assert.deepEqual([...files.keys()], [
    "ppt/presentation.xml", "ppt/slides/slide12.xml",
    "ppt/slides/_rels/slide12.xml.rels", "ppt/media/image-2.jpg",
  ]);
});

test("bounds the downloaded package and the decoded slide before parsing XML", async () => {
  await assert.rejects(slideParts(new Response("large", { headers: { "content-length": "12000001" } })));
  await assert.rejects(slideParts(new Response(zipSync({ "ppt/slides/slide1.xml": new Uint8Array(500001) }))));
  await assert.rejects(slideParts(new Response("unavailable", { status: 404 })));
});
