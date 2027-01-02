import type { SketchDesign, DesignTarget } from "./designs.ts";
import {
  bounds,
  resolved,
  isLink,
} from "../../commons-courses/lib/code-lab/sketch.ts";

function escape(s: string) {
  return s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r?\n/g, "&#10;");
}
export function drawio(d: SketchDesign) {
  const b = bounds(d.sketch);
  const left = (b?.x ?? 0) - 40,
    top = (b?.y ?? 0) - 40;
  const cells = d.sketch.map((item) => {
    const e = resolved(item, d.sketch);
    const x = e.x - left,
      y = e.y - top;
    const style = `html=0;whiteSpace=wrap;fillColor=${e.fill};strokeColor=${e.stroke};strokeWidth=${e.width};fontSize=${e.font};fontColor=${e.stroke};dashed=${+e.dashed};`;
    const attributes = `id="${e.id}" value="${escape(e.text.replace(/^@table /, ""))}" parent="1"`;
    if (isLink(e) || e.points) {
      const source = e.from ? ' source="' + e.from + '"' : "",
        target = e.to ? ' target="' + e.to + '"' : "";
      const path = e.points;
      const point = ([dx, dy]: number[], as = "") =>
        `<mxPoint x="${x + dx}" y="${y + dy}"${as ? ' as="' + as + '"' : ""}/>`;
      const start = point(path?.[0] ?? [0, 0], "sourcePoint");
      const end = point(path?.at(-1) ?? [e.w, e.h], "targetPoint");
      const via = path
        ? '<Array as="points">' +
          path
            .slice(1, -1)
            .map((p) => point(p))
            .join("") +
          "</Array>"
        : "";
      return `<mxCell ${attributes} edge="1"${source}${target} style="${style}endArrow=${e.kind === "arrow" ? "classic" : "none"};noEdgeStyle=1;"><mxGeometry relative="1" as="geometry">${start}${via}${end}</mxGeometry></mxCell>`;
    }
    const shape =
      e.kind === "note"
        ? "shape=note;"
        : e.kind === "diamond"
          ? "rhombus;"
          : e.kind === "ellipse"
            ? "ellipse;"
            : e.kind === "text"
              ? "text;strokeColor=none;align=left;"
              : e.text.startsWith("@table ")
                ? "rounded=1;spacing=8;align=left;fontFamily=monospace;"
                : "rounded=1;";
    return `<mxCell ${attributes} vertex="1" style="${style}${shape}"><mxGeometry x="${x}" y="${y}" width="${e.w}" height="${e.h}" as="geometry"/></mxCell>`;
  });
  return `<mxfile><diagram id="board" name="${escape(d.name)}"><mxGraphModel grid="1" page="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join("")}</root></mxGraphModel></diagram></mxfile>`;
}

// Keep the live selection small enough to accompany a voice turn. Pen samples
// keep both endpoints. Read full-fidelity geometry from the saved artifact.
export function selectionContext(
  d: SketchDesign,
  selected: Set<string>,
  dirty: boolean,
): DesignTarget {
  const indices = d.sketch
    .flatMap((e, i) => (selected.has(e.id) ? [i] : []))
    .slice(0, 64);
  const marks: NonNullable<DesignTarget["marks"]> = [];
  let length = 2;
  const limit = Math.max(
    4,
    Math.min(72, Math.floor(320 / (indices.length || 1))),
  );
  for (const index of indices) {
    const e = resolved(d.sketch[index], d.sketch);
    const points = e.points;
    const mark = {
      ...e,
      index,
      points:
        points && points.length > limit
          ? Array.from(
              { length: limit },
              (_, i) =>
                points[Math.round((i * (points.length - 1)) / (limit - 1))],
            )
          : points,
    };
    length += JSON.stringify(mark).length + 1;
    if (length > 11500) break;
    marks.push(mark);
  }
  const label = indices.length
    ? selected.size + " selected · " + marks.length + " included"
    : d.name;
  return { kind: "sketch", index: indices[0], indices, marks, label, dirty };
}
