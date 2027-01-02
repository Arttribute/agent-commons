import type { Drawing, Entity } from "./designs.ts";

export type XY = [number, number];
export const round = (n: number) => +n.toFixed(4);
export function arcEnd(e: Extract<Entity, { type: "arc" }>, angle: number): XY {
  const a = (angle * Math.PI) / 180;
  return [e.x + Math.cos(a) * e.radius, e.y + Math.sin(a) * e.radius];
}

// Use the same measured extension lines, ticks and label in SVG and CAD.
// Dimensions are exploded in DXF so older readers need no DIMSTYLE table.
export function strokes(
  e: Entity,
): Exclude<Entity, { type: "dimension" | "rect" }>[] {
  if (e.type === "rect")
    return [
      {
        type: "polyline",
        layer: e.layer,
        color: e.color,
        closed: true,
        points: [
          [e.x, e.y],
          [e.x + e.width, e.y],
          [e.x + e.width, e.y + e.height],
          [e.x, e.y + e.height],
        ],
      },
    ];
  if (e.type !== "dimension") return [e];
  const { x, y, x2, y2, offset, layer, color } = e;
  const length = Math.hypot(x2 - x, y2 - y),
    u = (x2 - x) / length,
    v = (y2 - y) / length;
  const a = x - v * offset,
    b = y + u * offset,
    c = x2 - v * offset,
    d = y2 + u * offset;
  const line = (x: number, y: number, x2: number, y2: number) => ({
    type: "line" as const,
    x,
    y,
    x2,
    y2,
    layer,
    color,
  });
  const h = Math.min(5, Math.max(0.5, length / 18));
  return [
    line(x, y, a, b),
    line(x2, y2, c, d),
    line(a, b, c, d),
    line(a - h / 3, b - h / 3, a + h / 3, b + h / 3),
    line(c - h / 3, d - h / 3, c + h / 3, d + h / 3),
    {
      type: "text",
      text: String(round(length)),
      height: h,
      x: (a + c) / 2 + h * 0.4,
      y: (b + d) / 2 + h * 0.4,
      layer,
      color,
    },
  ];
}

export function bounds(entities: Entity[]) {
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  function include(x: number, y: number) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.max(top, y);
    bottom = Math.min(bottom, y);
  }
  for (const e of entities.flatMap(strokes)) {
    if (e.type === "polyline") {
      for (const p of e.points) include(...p);
      continue;
    }
    if (e.type === "arc" || e.type === "circle") {
      include(e.x - e.radius, e.y - e.radius);
      include(e.x + e.radius, e.y + e.radius);
      continue;
    }
    include(e.x, e.y);
    if (e.type === "line") include(e.x2, e.y2);
    if (e.type === "text")
      include(e.x + e.text.length * e.height * 0.7, e.y + e.height);
  }
  if (!Number.isFinite(left))
    return { left: 0, bottom: 0, width: 160, height: 100 };
  return { left, bottom, width: right - left, height: top - bottom };
}

export function move(e: Entity, dx: number, dy: number): Entity {
  if (e.type === "polyline")
    return {
      ...e,
      points: e.points.map(([x, y]) => [round(x + dx), round(y + dy)]),
    };
  return {
    ...e,
    x: round(e.x + dx),
    y: round(e.y + dy),
    ...("x2" in e ? { x2: round(e.x2 + dx), y2: round(e.y2 + dy) } : {}),
  };
}

function escape(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export function svgPath(
  e: Exclude<ReturnType<typeof strokes>[number], { type: "text" }>,
) {
  if (e.type === "line")
    return "M" + e.x + " " + -e.y + " L" + e.x2 + " " + -e.y2;
  if (e.type === "polyline")
    return (
      "M" +
      e.points.map(([x, y]) => x + " " + -y).join(" L") +
      (e.closed ? " Z" : "")
    );
  const r = e.radius,
    a = " A" + r + " " + r + " 0 ";
  if (e.type === "circle")
    return (
      "M" +
      (e.x - r) +
      " " +
      -e.y +
      a +
      "1 0 " +
      (e.x + r) +
      " " +
      -e.y +
      a +
      "1 0 " +
      (e.x - r) +
      " " +
      -e.y +
      " Z"
    );
  const start = arcEnd(e, e.start),
    end = arcEnd(e, e.end);
  return (
    "M" +
    start[0] +
    " " +
    -start[1] +
    a +
    ((((e.end - e.start) % 360) + 360) % 360 > 180 ? 1 : 0) +
    " 0 " +
    end[0] +
    " " +
    -end[1]
  );
}

export function vectorDrawing(d: Drawing) {
  const { left, bottom, width, height } = bounds(d.entities);
  const margin = Math.max(0.3, Math.max(width, height) * 0.01);
  const w = width + 2 * margin,
    h = height + 2 * margin;
  const body = d.entities
    .flatMap(strokes)
    .map((e) =>
      e.type === "text"
        ? `<text x="${e.x}" y="${-e.y}" font-size="${e.height}" fill="${e.color}">${escape(e.text)}</text>`
        : `<path fill="none" stroke="${e.color}" stroke-width="0.2" d="${svgPath(e)}"/>`,
    );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="${left - margin} ${-bottom - height - margin} ${w} ${h}"><title>${escape(d.name)}</title>${body.join("")}</svg>`;
}

export function dxf(d: Drawing) {
  const rows: (number | string)[] = [];
  const push = (...values: (number | string)[]) => rows.push(...values);
  // AutoCAD 2007 UTF-8. Units are millimetres, Y up, positive angles CCW.
  const { left, bottom, width, height } = bounds(d.entities);
  push(
    0,
    "SECTION",
    2,
    "HEADER",
    9,
    "$ACADVER",
    1,
    "AC1021",
    9,
    "$INSUNITS",
    70,
    4,
    9,
    "$MEASUREMENT",
    70,
    1,
    9,
    "$EXTMIN",
    10,
    left,
    20,
    bottom,
    30,
    0,
    9,
    "$EXTMAX",
    10,
    left + width,
    20,
    bottom + height,
    30,
    0,
    0,
    "ENDSEC",
  );
  const layers = new Set(["0", ...d.entities.map((e) => e.layer)]);
  let handle = 256;
  const id = () => (++handle).toString(16).toUpperCase();
  push(
    0,
    "SECTION",
    2,
    "TABLES",
    0,
    "TABLE",
    2,
    "LAYER",
    5,
    "20",
    100,
    "AcDbSymbolTable",
    70,
    layers.size,
  );
  for (const name of layers)
    push(
      0,
      "LAYER",
      5,
      id(),
      330,
      "20",
      100,
      "AcDbSymbolTableRecord",
      100,
      "AcDbLayerTableRecord",
      2,
      name,
      70,
      0,
      62,
      7,
      6,
      "CONTINUOUS",
    );
  push(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  for (const e of d.entities.flatMap(strokes)) {
    push(
      0,
      e.type === "polyline" ? "LWPOLYLINE" : e.type.toUpperCase(),
      5,
      id(),
      100,
      "AcDbEntity",
      8,
      e.layer,
      420,
      parseInt(e.color.slice(1), 16),
    );
    if (e.type === "polyline") {
      push(100, "AcDbPolyline", 90, e.points.length, 70, e.closed ? 1 : 0);
      for (const [x, y] of e.points) push(10, x, 20, y);
    } else {
      push(
        100,
        e.type === "line"
          ? "AcDbLine"
          : e.type === "text"
            ? "AcDbText"
            : "AcDbCircle",
        10,
        e.x,
        20,
        e.y,
        30,
        0,
      );
      if (e.type === "line") push(11, e.x2, 21, e.y2, 31, 0);
      else if (e.type === "text")
        push(40, e.height, 1, e.text, 100, "AcDbText");
      else {
        push(40, e.radius);
        if (e.type === "arc") push(100, "AcDbArc", 50, e.start, 51, e.end);
      }
    }
  }
  push(0, "ENDSEC", 0, "EOF");
  return rows.join("\r\n") + "\r\n";
}
