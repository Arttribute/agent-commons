import { Unzip, UnzipInflate } from "fflate";
import type { PresentationPage } from "./presentation-pages";

const inputLimit = 12_000_000;

// Read the slide tree only. Never mount Office content, unzip the entire
// package, evaluate macros, use notes or dereference linked images.
export async function slideParts(response: Response) {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > inputLimit) throw new Error();
  const files = new Map<string, Uint8Array>();
  let total = 0, compressed = 0, entries = 0;
  const archive = new Unzip(file => {
    if (++entries > 3000) throw new Error();
    const name = file.name;
    if (!/^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:slide\d+\.xml|_rels\/slide\d+\.xml\.rels)|media\/[\w-]+\.(?:png|jpg|jpeg))$/i.test(name)) return;
    const limit = name.startsWith("ppt/media/") ? 6_000_000 : 500_000;
    if ((file.originalSize ?? 0) > limit || files.has(name)) throw new Error();
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (err, chunk, done) => {
      if (err || (size += chunk.length) > limit || (total += chunk.length) > 24_000_000) throw new Error();
      chunks.push(chunk);
      if (done) {
        const buffer = new Uint8Array(size);
        let offset = 0;
        for (const part of chunks) { buffer.set(part, offset); offset += part.length; }
        files.set(name, buffer);
      }
    };
    file.start();
  });
  archive.register(UnzipInflate);
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((compressed += value.length) > inputLimit) throw new Error();
      for (let i = 0; i < value.length; i += 4096) archive.push(value.subarray(i, i + 4096));
    }
    archive.push(new Uint8Array(0), true);
    return files;
  } finally { await reader.cancel(); }
}

function xml(files: Map<string, Uint8Array>, name: string) {
  const bytes = files.get(name);
  if (!bytes) throw new Error();
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) throw new Error();
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror") || doc.getElementsByTagName("*").length > 8000) throw new Error();
  return doc.documentElement;
}

const nodes = (el: Element | undefined, name: string) => el ? Array.from(el.getElementsByTagNameNS("*", name)) : [];
const first = (el: Element | undefined, name: string) => nodes(el, name)[0] as Element | undefined;
const attr = (el: Element | undefined, name: string) => el?.getAttribute(name) ?? "";
function color(el: Element | undefined) {
  const value = attr(first(first(el, "solidFill"), "srgbClr"), "val");
  if (/^[0-9a-f]{6}$/i.test(value)) return "#" + value;
}
function relations(root: Element) {
  return new Map(nodes(root, "Relationship").filter(r => !attr(r, "TargetMode")).map(r =>
    [attr(r, "Id"), attr(r, "Target")]));
}

function writeText(ctx: CanvasRenderingContext2D, shape: Element, w: number, h: number, scale: number) {
  const paragraphs = nodes(first(shape, "txBody"), "p");
  if (!paragraphs.length) return;
  const items = paragraphs.map(p => {
    const style = first(p, "rPr") ?? first(p, "defRPr");
    const text = nodes(p,"t").map(t => t.textContent).join("").trim().slice(0, 2000);
    const size = Math.min(156, Math.max(14, (Number(attr(style, "sz")) || 2300) * 127 * scale));
    return { text, size, color: color(style) ?? "#202020", weight: attr(style,"b") === "1" ? 700 : 400, align: attr(first(p,"pPr"),"algn") };
  });
  const lines: Array<{ text: string; font: string; ink: string; size: number; align: string }> = [];
  for (const item of items) {
    const font = `${item.weight} ${item.size}px Arial, sans-serif`;
    ctx.font = font;
    let text = "";
    const push = () => lines.push({ text, font, ink: item.color, size: item.size, align: item.align });
    for (const word of item.text.split(/\s+/)) {
      if (text && ctx.measureText(text + " " + word).width > w - 16) { push(); text = ""; }
      text += (text ? " " : "") + word;
    }
    if (text) push();
  }
  const centered = attr(first(shape,"bodyPr"),"anchor") === "ctr";
  let y = centered ? Math.max(0, (h - lines.reduce((n,l) => n + l.size * 1.14, 0)) / 2) : 0;
  ctx.textBaseline = "middle";
  for (const line of lines) {
    ctx.fillStyle = line.ink;
    ctx.font = line.font;
    ctx.textAlign = line.align === "ctr" ? "center" : line.align === "r" ? "right" : "left";
    ctx.fillText(line.text, line.align === "ctr" ? w/2 : line.align === "r" ? w-8 : 8, y + line.size * .55, Math.max(1,w-16));
    y += line.size * 1.14;
  }
}

// A limited local renderer for positioned text boxes and uncropped pictures.
// Use the text preview for unsupported shapes instead of exposing obscured
// or cropped source images. Pages are rasterized lazily and kept private.
export async function powerpointPages(itemId: string, signal: AbortSignal): Promise<PresentationPage[]> {
  return powerpointPreview(await fetch("/api/library-file/" + encodeURIComponent(itemId), {
    cache: "no-store", redirect: "error", signal, credentials: "same-origin",
  }));
}

export async function powerpointPreview(response: Response): Promise<PresentationPage[]> {
  const files = await slideParts(response);
  const root = xml(files, "ppt/presentation.xml");
  const rel = relations(xml(files, "ppt/_rels/presentation.xml.rels"));
  const size = first(root, "sldSz");
  const width = Number(attr(size, "cx")), height = Number(attr(size, "cy"));
  if (!(width > 0 && height > 0 && width <= 60_000_000 && height <= 60_000_000)) throw new Error();
  const scale = Math.min(1600 / width, 900 / height);
  const pages: PresentationPage[] = [];
  for (const slideId of nodes(root, "sldId").slice(0, 100)) {
    const path = rel.get(attr(slideId, "r:id"));
    if (!path || !/^slides\/slide\d+\.xml$/.test(path)) throw new Error();
    const slide = xml(files, "ppt/" + path);
    if (["0", "false"].includes(attr(slide, "show"))) continue;
    const tree = first(slide, "spTree");
    const shapes = Array.from(tree?.children ?? []).filter(s => !["nvGrpSpPr", "grpSpPr"].includes(s.localName));
    if (!shapes.length || shapes.length > 128) throw new Error();
    const links = relations(xml(files, "ppt/slides/_rels/" + path.split("/")[1] + ".rels"));
    const draw = shapes.map(shape => {
      if (!["sp", "pic"].includes(shape.localName) || first(shape,"srcRect") || first(shape, "alpha") ||
          ["1","true"].includes(attr(first(shape,"cNvPr"),"hidden"))) throw new Error();
      const props = first(shape,"spPr");
      const xfrm = first(props,"xfrm");
      if (!xfrm || Number(attr(xfrm,"rot")) || first(shape,"custGeom") ||
          !["","rect"].includes(attr(first(props,"prstGeom"),"prst"))) throw new Error();
      const off = first(xfrm,"off"), ext = first(xfrm,"ext");
      const x = Number(attr(off,"x")), y = Number(attr(off,"y"));
      const w = Number(attr(ext,"cx")), h = Number(attr(ext,"cy"));
      if (!(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width + 100 && y + h <= height + 100)) throw new Error();
      const picture = shape.localName === "pic";
      const ref = links.get(attr(first(shape,"blip"),"r:embed")) ?? "";
      const image = picture && /^\.\.\/media\/[\w-]+\.(?:png|jpe?g)$/i.test(ref) ? files.get("ppt/" + ref.slice(3)) : undefined;
      if (picture && !image) throw new Error();
      return async (ctx: CanvasRenderingContext2D) => {
        ctx.save();
        try {
          ctx.translate(scale*x,scale*y);
          ctx.beginPath();
          ctx.rect(0,0,scale*w,scale*h);
          ctx.clip();
          if (image) {
            const blob = new Blob([new Uint8Array(image)], { type: /\.png$/i.test(ref) ? "image/png" : "image/jpeg" });
            const bitmap = await createImageBitmap(blob);
            try {
              if (bitmap.width * bitmap.height > 24_000_000) throw new Error();
              ctx.drawImage(bitmap, 0, 0, scale*w, scale*h);
            } finally { bitmap.close(); }
          } else {
            const fill = color(props);
            if (fill) { ctx.fillStyle = fill; ctx.fillRect(0,0,scale*w,scale*h); }
            writeText(ctx, shape, scale*w, scale*h, scale);
          }
        } finally { ctx.restore(); }
      };
    });
    const text = shapes.flatMap(shape => nodes(first(shape,"txBody"),"p").map(p =>
      nodes(p,"t").map(t => t.textContent).join(""))).join("\n").trim().slice(0,1200);
    pages.push({ title: "Slide " + (pages.length+1), text, draw: async (ctx, abort) => {
      ctx.save();
      try {
        ctx.translate((1600-width*scale)/2,(900-height*scale)/2);
        ctx.fillStyle = color(first(slide,"bg")) ?? "#ffffff";
        ctx.fillRect(0,0,width*scale,height*scale);
        for (const render of draw) { abort.throwIfAborted(); await render(ctx); }
      } finally { ctx.restore(); }
    } });
  }
  return pages;
}
