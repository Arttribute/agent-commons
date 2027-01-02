import { padPoint } from "../../lib/code-lab/part-definition";
import {
  boards,
  pinName,
  terminals,
  type Point,
  type Wire,
  type Kind,
  type Component,
  type Board,
} from "../../lib/code-lab/project";
import {
  position,
  clampPoint,
  type CircuitProject,
} from "../../lib/code-lab/wiring";

export const boardCenter = { x: 181, y: 276 };
export type Socket = Point & { id: string; dx: number; dy: number };
export const leadPositions: Record<Kind, [number, number][]> = {
  breadboard: terminals.breadboard.map((port) => {
    const row = port.charCodeAt(0) - 65;
    return [
      (Number(port.slice(1)) - 5.5) * 20,
      (row - 4.5) * 17 + (row < 5 ? -12 : 12),
    ];
  }),
  led: [
    [-14, 61],
    [14, 61],
  ],
  resistor: [
    [-55, 0],
    [55, 0],
  ],
  dial: [
    [-27, 56],
    [0, 56],
    [27, 56],
  ],
  supply: [
    [-24, 52],
    [24, 52],
  ],
  servo: [
    [-26, 56],
    [0, 56],
    [26, 56],
  ],
  sonar: [
    [-36, 53],
    [-12, 53],
    [12, 53],
    [36, 53],
  ],
  buzzer: [
    [-16, 55],
    [16, 55],
  ],
  motor: [
    [-23, 52],
    [23, 52],
  ],
  button: [
    [-52, -20],
    [52, -20],
    [-52, 20],
    [52, 20],
  ],
};
function rotate(x: number, y: number, angle = 0) {
  return angle === 90
    ? { x: -y, y: x }
    : angle === 180
      ? { x: -x, y: -y }
      : angle === 270
        ? { x: y, y: -x }
        : { x, y };
}
export function boardPins(board: Board) {
  const result: Socket[] = [];
  function slot(id: string, x: number, y: number) {
    result.push({ id, x, y, dx: Math.sign(x), dy: 0 });
  }
  if (board === "uno") {
    for (const n of boards.uno.pins) {
      if (n < 14)
        slot(pinName(board, n), 107, -118 + (13 - n) * 18 + (n <= 7 ? 7 : 0));
      else slot(pinName(board, n), -107, 64 + (n - 14) * 18);
    }
    slot("GND", 107, -136);
    slot("3V3", -107, -51);
    slot("5V", -107, -33);
    slot("GND2", -107, -15);
    slot("GND3", -107, 3);
  } else {
    for (const n of boards.pico.pins) {
      if (n < 16)
        slot(pinName(board, n), -57, -162 + (n + Math.floor((n + 2) / 4)) * 17);
      else
        slot(
          pinName(board, n),
          57,
          161 -
            [16, 17, -1, 18, 19, 20, 21, -1, 22, 26, 27, -1, 28].indexOf(n) *
              17,
        );
    }
    slot("GND", -57, -128);
    slot("GND2", 57, 127);
    slot("GND3", 57, -111);
    slot("GND4", -57, 42);
    slot("3V3", 57, -94);
  }
  return result;
}
export function componentPins(c: Component, i: number) {
  const point = position(c, i);
  if (c.definition)
    return c.definition.terminals.map((t) => {
      const { x, y, dx, dy } = padPoint(t),
        offset = rotate(x, y, c.rotation),
        d = rotate(dx, dy, c.rotation);
      return {
        id: i + "." + t.id,
        x: point.x + offset.x,
        y: point.y + offset.y,
        dx: d.x,
        dy: d.y,
      };
    });
  return leadPositions[c.kind].map(([x, y], j) => {
    const shift = rotate(x, y, c.rotation);
    const edge = c.kind === "resistor" || c.kind === "button";
    const d = rotate(edge ? Math.sign(x) : 0, edge ? 0 : 1, c.rotation);
    return {
      id: i + "." + terminals[c.kind][j],
      x: point.x + shift.x,
      y: point.y + shift.y,
      dx: d.x,
      dy: d.y,
    };
  });
}
export function sockets(p: CircuitProject) {
  const center = p.boardAt ?? boardCenter;
  return new Map(
    [
      ...boardPins(p.board).map((s) => ({
        ...s,
        x: center.x + s.x,
        y: center.y + s.y,
      })),
      ...p.components.flatMap(componentPins),
    ].map((s) => [s.id, s]),
  );
}
export function route(w: Wire, ends: Map<string, Socket>, p: CircuitProject) {
  const a = ends.get(w.from)!,
    b = ends.get(w.to)!;
  if (w.via) return [a, ...w.via, b];
  if (
    [a, b].some(
      (s) => p.components[Number(s.id.split(".")[0])]?.kind === "breadboard",
    )
  )
    return [a, b];
  if (a.id.includes(".") && b.id.includes(".")) {
    if (Math.abs(a.y - b.y) < 8 || Math.abs(a.x - b.x) < 8) return [a, b];
    return [a, { x: a.x, y: b.y }, b];
  }
  if (!a.id.includes(".") && !b.id.includes(".")) return [a, b];
  const start = a.id.includes(".") ? b : a;
  const end = a.id.includes(".") ? a : b;
  const center = p.boardAt ?? boardCenter,
    points: Point[] = [start];
  const right = center.x + (p.board === "pico" ? 57 : 107);
  const leftSide = start.dx < 0 && end.x > center.x;
  const ground = start.id.startsWith("GND");
  const power = start.id === "5V" || start.id === "3V3";
  const offset = ground ? 36 : power ? 32 : end.id.endsWith(".ECHO") ? 42 : 18;
  const x = end.x + end.dx * offset,
    y = end.y + end.dy * offset;
  if (leftSide) {
    const outerX = start.x - offset;
    const outerY = power ? center.y - 226 : center.y + 198 + (ground ? 13 : 0);
    const track = Math.min(right + offset + (power ? 20 : 0), end.x - 22);
    points.push(
      { x: outerX, y: start.y },
      { x: outerX, y: outerY },
      { x: track, y: outerY },
      { x: track, y },
      { x, y },
    );
  } else if (start.dx > 0 && ground && end.dy > 0 && end.x > start.x) {
    const track = end.x + 68;
    const above = end.y - start.y > 117 ? start.y : Math.max(8, end.y - 140);
    if (above < start.y)
      points.push(
        { x: start.x + 22, y: start.y },
        { x: start.x + 22, y: above },
      );
    points.push({ x: track, y: above }, { x: track, y }, { x, y });
  } else {
    const track =
      start.x +
      start.dx *
        (24 +
          (Number(end.id.split(".")[0]) % 4) * 10 +
          (end.id.endsWith("ECHO") ? 14 : 0));
    if (end.dx === 1 && end.x > start.x) {
      points.push(
        { x: track, y: start.y },
        { x: track, y: y + 90 },
        { x, y: y + 90 },
        { x, y },
      );
    } else points.push({ x: track, y: start.y }, { x: track, y }, { x, y });
  }
  points.push(end);
  const output = points
    .map((q, i) => (!i || i === points.length - 1 ? q : clampPoint(q, 6)))
    .filter((q, i, all) => !i || q.x !== all[i - 1].x || q.y !== all[i - 1].y);
  const corners = output.filter((pt, i) => {
    const prev = output[i - 1],
      next = output[i + 1];
    return (
      !prev ||
      !next ||
      !(
        (prev.x === pt.x && pt.x === next.x) ||
        (prev.y === pt.y && pt.y === next.y)
      )
    );
  });
  return start === a ? corners : corners.reverse();
}
export function pathFor(points: Point[]) {
  const [first, ...rest] = points;
  let d = "M" + first.x + " " + first.y;
  // Soft corners preserve every stored bend and the precise hit target at each end.
  for (let i = 0; i < rest.length; i++) {
    const pt = rest[i],
      before = points[i],
      after = rest[i + 1];
    if (!after) {
      d += " L" + pt.x + " " + pt.y;
      continue;
    }
    const step = (v: Point) => {
      const f = Math.min(
        0.44,
        5 / Math.max(1, Math.hypot(pt.x - v.x, pt.y - v.y)),
      );
      return pt.x + f * (v.x - pt.x) + " " + (pt.y + f * (v.y - pt.y));
    };
    d += " L" + step(before) + " Q" + pt.x + " " + pt.y + " " + step(after);
  }
  return d;
}
export function closestEdge(points: Point[], p: Point) {
  let dist = Infinity,
    index = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1],
      x = b.x - a.x,
      y = b.y - a.y;
    const t = Math.min(
      1,
      Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)),
    );
    const d = Math.hypot(a.x + x * t - p.x, a.y + y * t - p.y);
    if (d < dist) {
      dist = d;
      index = i;
    }
  }
  return index;
}
