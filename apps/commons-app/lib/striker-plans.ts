import { makeStriker, unoMounts } from "../../commons-api/src/media/striker.ts";
import { worldMatrix } from "../../commons-courses/lib/code-lab/assembly.ts";
import { designSchema, type CircuitDesign, type Drawing } from "./designs.ts";

export function originalGeometry(d: CircuitDesign) {
  const reference = designSchema.parse(makeStriker());
  if (reference.kind !== "circuit") return false;
  const shape = (design: CircuitDesign) =>
    JSON.stringify({
      board: design.board,
      items: design.model?.items.map(({ color, metal, ...p }) => p),
      components: design.components.map(({ x, y, rotation, value, ...c }) => c),
      wires: design.wires.map(({ from, to }) => [from, to]),
    });
  return shape(reference) === shape(d) && reference.code === d.code;
}

function csv(rows: (string | number)[][]) {
  return (
    rows
      .map((row) =>
        row
          .map((v) =>
            typeof v === "number"
              ? v
              : '"' +
                (/^[\s]*[=+@-]/.test(v) ? "'" : "") +
                v.replaceAll('"', '""') +
                '"',
          )
          .join(","),
      )
      .join("\r\n") + "\r\n"
  );
}

export function schedule(d: CircuitDesign) {
  const model = d.model!;
  const parts = csv([
    [
      "No.",
      "Part",
      "Parent no.",
      "Width X",
      "Height Y",
      "Depth Z",
      "Centre X",
      "Centre Y",
      "Centre Z",
      "Local rotation X",
      "Local rotation Y",
      "Local rotation Z",
      "Terminals",
    ],
    ...model.items.map((p, i) => {
      const matrix = worldMatrix(model, i);
      return [
        i + 1,
        p.name,
        p.parent ?? "",
        ...p.size,
        ...matrix.elements.slice(12, 15).map((n) => +n.toFixed(4)),
        ...p.rotation,
        p.contacts?.map((c) => c.id).join(" ") ?? "",
      ];
    }),
  ]);
  const describe = (id: string) => {
    const p = model.items.find((p) => p.contacts?.some((c) => c.id === id));
    return p?.name ?? "Unmapped";
  };
  const wiring = csv([
    [
      "Wire",
      "From component",
      "Terminal",
      "To component",
      "Terminal",
      "Guide colour",
    ],
    ...d.wires.map(({ from, to, color }, i) => [
      i + 1,
      describe(from),
      from,
      describe(to),
      to,
      color ?? "yellow",
    ]),
  ]);
  return { parts, wiring };
}

// Reference stock, sorted by thickness. Keep kerf compensation in CAM.
// The DXF has separate layers so labels and centre marks are never through cuts.
export function templates() {
  const sheets = new Map<string, Drawing>();
  const list: (string | number)[][] = [
    [
      "Part no.",
      "Name",
      "Stock",
      "U mm",
      "V mm",
      "Thickness mm",
      "U axis",
      "V axis",
    ],
  ];
  const model = makeStriker().model!;
  model.items.forEach((p, i) => {
    const origin = worldMatrix(model, i).elements.slice(12, 15);
    if (p.layer === "equipment" || p.shape === "ball") return;
    const stock =
      p.layer === "cover"
        ? "Shell"
        : /^(J[34]|K2|W2|T2) /.test(p.name)
          ? "Foam"
          : "Wood";
    const sorted = ([0, 1, 2] as const)
      .slice()
      .sort((a, b) => p.size[a] - p.size[b]);
    const t = sorted[0],
      [a, b] = sorted.slice(1).sort();
    const u = p.size[a],
      v = p.size[b],
      thickness = p.size[t];
    const key = stock + "-" + thickness + "mm";
    if (!sheets.has(key))
      sheets.set(key, { kind: "cad", version: 1, name: key, entities: [] });
    const sheet = sheets.get(key)!;
    const pos = sheet.entities.reduce(
      (end, e) => (e.type === "rect" ? Math.max(end, e.x + e.width + 9) : end),
      0,
    );
    const x = pos,
      y = 0;
    const label = (x: number, y: number, text: string) =>
      sheet.entities.push({
        type: "text",
        x,
        y,
        height: 2.2,
        layer: "Labels",
        color: "#425167",
        text,
      });
    const mark = (cx: number, cy: number, r = 1, drill = false) =>
      sheet.entities.push({
        type: "circle",
        x: x + u / 2 + cx - origin[a],
        y: y + v / 2 + cy - origin[b],
        radius: r,
        layer: drill ? "Drill" : "Locate",
        color: drill ? "#cd5325" : "#028272",
      });
    sheet.entities.push({
      type: "rect",
      x,
      y,
      width: u,
      height: v,
      color: "#152f50",
      layer: "Cut",
    });
    label(x, y - 4, "#" + (i + 1));
    list.push([i + 1, p.name, stock, u, v, thickness, "XYZ"[a], "XYZ"[b]]);
    if (p.name.startsWith("B1 ")) {
      for (const [px, pz] of [
        [0, -24],
        [34, -6],
        [80, -42],
        [56, 101],
        [-39, 53],
      ])
        mark(px, pz);
      for (const dx of [-8, 8]) mark(dx, -24, 1.1, true);
    }
    if (p.name.startsWith("B3 ")) {
      // B3 is relative to B2. Convert its centre to the Y-up world frame.
      for (const [px, py] of unoMounts)
        sheet.entities.push({
          type: "circle",
          x: x + 52 + px,
          y: y + py - 96,
          radius: 1.6,
          layer: "Drill",
          color: "#cd5325",
        });
      for (const px of [-35.7, 35.7])
        sheet.entities.push({
          type: "circle",
          x: x + 52 + px,
          y: y + 86.25,
          radius: 1,
          layer: "Locate",
          color: "#028272",
        });
    }
    if (/^(L1|K1|W1) /.test(p.name))
      mark(p.name.startsWith("K1") ? 94 : 190, 3);
    if (p.name.startsWith("J2 ")) mark(83, 190);
  });
  return { sheets, list: csv(list) };
}
