import { baseKind, type PartDefinition } from "./part-definition.ts";
import { removeSignal } from "./model.ts";
import {
  boards,
  partName,
  parts,
  pinName,
  terminals,
  strips,
  plane,
  maxParts,
  type Component,
  type Project,
  type Wire,
  type Point,
  type Kind,
  type Board,
} from "./project.ts";
export type CircuitProject = Project & { wires: Wire[] };
export const powerPin = (board: Board) => (board === "pico" ? "3V3" : "5V");
export function terminalName(key: string, list: Component[]) {
  const [id, port] = key.split(".");
  if (!port) return key;
  const part = list[Number(id)];
  const kind = part?.kind;
  const pad = part?.definition?.terminals.find((t) => t.id === port);
  const label = pad
    ? pad.id === pad.role
      ? pad.id
      : pad.id + " (" + pad.role + ")"
    : kind === "led"
      ? port === "A"
        ? "Anode (+)"
        : "Cathode (−)"
      : port;
  return (
    (part ? partName(part) : "Part") + " " + (Number(id) + 1) + " · " + label
  );
}
export function wireColor(w: Wire): NonNullable<Wire["color"]> {
  if (w.color) return w.color;
  const ends = [w.from, w.to];
  return ends.some((e) => e.startsWith("GND") || e.endsWith(".GND"))
    ? "black"
    : ends.some((e) => e === "5V" || e === "3V3" || e.endsWith(".VCC"))
      ? "red"
      : "green";
}
export function placed(p: Point) {
  return { x: p.x / plane.width, y: p.y / plane.height };
}
export function position(c: Component, i: number): Point {
  return {
    x: c.x == null ? 400 + (i % 3) * 115 : Math.round(c.x * plane.width),
    y:
      c.y == null
        ? Math.min(490, 85 + Math.floor(i / 3) * 130)
        : Math.round(c.y * plane.height),
  };
}
export function clampPoint(p: Point, mx = 0, my = mx) {
  return {
    x: Math.max(mx, Math.min(plane.width - mx, Math.round(p.x))),
    y: Math.max(my, Math.min(plane.height - my, Math.round(p.y))),
  };
}
export function addPart(
  p: CircuitProject,
  kind: Kind,
  at?: Point,
  definition?: PartDefinition,
): CircuitProject {
  if (
    p.components.length >= maxParts ||
    (definition && baseKind(definition.behavior) !== kind) ||
    (kind === "sonar" && p.board === "pico")
  )
    return p;
  const used = p.components.map(position);
  const options = Array.from({ length: 16 }, (_, i) => ({
    x: [405, 545, 654, 304][i % 4],
    y: 85 + 130 * Math.floor(i / 4),
  }));
  const target = at ??
    options.find((q) =>
      used.every((v) => Math.hypot(q.x - v.x, q.y - v.y) > 98),
    ) ?? { x: 460, y: 260 };
  const next: Component = {
    kind,
    ...(definition ? { definition } : {}),
    pins: parts[kind].ports.map(() => null),
    value: kind === "dial" ? 50 : kind === "sonar" ? 100 : 0,
    ...placed(
      kind === "breadboard" && !definition
        ? clampPoint(at ?? { x: 524, y: 414 }, 126)
        : clampPoint(target, kind === "sonar" ? 80 : 68),
    ),
  };
  return { ...p, components: [...p.components, next] };
}
// Old projects described just the signal pins. Give them real, editable leads
// on first open, retaining their program, sensor readings and custom placement.
export function withWiring(p: Project): CircuitProject {
  if (p.wires) return p as CircuitProject;
  const list = p.components.map((c) => ({ ...c }));
  const wires: Wire[] = [];
  const v = powerPin(p.board),
    pico = p.board === "pico";
  const single = list.length === 1;
  const connect = (
    from: string,
    to: string | undefined,
    color?: Wire["color"],
  ) => {
    if (to) wires.push({ from, to, ...(color ? { color } : {}) });
  };
  p.components.forEach(({ kind, pins }, i) => {
    const c = list[i],
      pin = (j = 0) =>
        pins[j] == null ? undefined : pinName(p.board, pins[j]!);
    const end = (port: string) => i + "." + port;
    const center = single
      ? { x: 533, y: 211 }
      : list.length > 4
        ? position(c, i)
        : {
            x: 492 + (i % 2) * 55,
            y: Math.round((plane.height * (i + 0.5)) / p.components.length),
          };
    if (!pico && kind === "sonar") {
      center.x = 479;
      center.y = 82;
    }
    if (p.components.length === 3 && kind === "motor") {
      center.y = 271;
      center.x = 501;
    }
    if (p.components.length === 2 && kind === "button") center.y = 90;
    if (p.components.length === 3 && kind === "buzzer") center.y = 442;
    if (c.x == null || c.y == null) Object.assign(c, placed(center));
    switch (kind) {
      case "breadboard":
      case "resistor":
        break;
      case "led": {
        if (list.length < maxParts) {
          const pt = position(c, i);
          const r = list.length;
          list.push({
            kind: "resistor",
            pins: [],
            value: 0,
            ...placed(clampPoint({ x: pt.x - 115, y: pt.y + 61 }, 64)),
          });
          connect(r + ".1", pin(), "yellow");
          connect(r + ".2", end("A"), "yellow");
        } else connect(end("A"), pin(), "yellow");
        connect(end("K"), "GND");
        break;
      }
      case "sonar":
        connect(end("VCC"), v);
        connect(end("TRIG"), pin(), "yellow");
        connect(end("ECHO"), pin(1), "blue");
        connect(end("GND"), "GND");
        break;
      case "dial":
        connect(end("VCC"), v);
        connect(end("WIPER"), pin(), "violet");
        connect(end("GND"), "GND2");
        break;
      case "button":
        connect(end("1A"), v);
        connect(end("2A"), pin(), "blue");
        break;
      case "supply":
        connect(end("GND"), "GND");
        break;
      case "servo":
        connect(end("SIG"), pin(), "orange");
        {
          const auxiliary = p.components.findIndex((c) => c.kind === "supply");
          connect(end("VCC"), auxiliary >= 0 ? auxiliary + ".VCC" : v);
        }
        connect(end("GND"), "GND");
        break;
      default:
        connect(end("+"), pin(), kind === "motor" ? "green" : "orange");
        connect(end("-"), "GND");
    }
  });
  // Share the rover ground at actual component pins instead of stacking
  // three independent leads on top of each other at the board header.
  if (p.components.map((c) => c.kind).join(",") === "sonar,motor,buzzer") {
    const route = (from: string, to: string, via: Point[]) => {
      const wire = wires.find((w) => w.from === from);
      if (wire) Object.assign(wire, { to, via, color: "black" });
    };
    route("0.GND", "GND", [
      { x: 515, y: 195 },
      { x: 574, y: 195 },
      { x: 574, y: 20 },
      { x: 354, y: 20 },
      { x: 354, y: 140 },
    ]);
    route("1.-", "0.GND", [
      { x: 524, y: 347 },
      { x: 629, y: 347 },
      { x: 629, y: 135 },
    ]);
    route("2.-", "1.-", [
      { x: 508, y: 532 },
      { x: 586, y: 532 },
      { x: 586, y: 323 },
    ]);
  }
  return { ...p, components: list, wires };
}

export function removePart(p: CircuitProject, index: number): CircuitProject {
  function shift(key: string) {
    const [id, port] = key.split(".");
    return port && Number(id) > index ? Number(id) - 1 + "." + port : key;
  }
  return {
    ...p,
    components: p.components.filter((_, i) => i !== index),
    ...(p.model ? { model: removeSignal(p.model, p.components, index) } : {}),
    wires: p.wires
      .filter((w) => ![w.from, w.to].some((s) => s.startsWith(index + ".")))
      .map((w) => ({ ...w, from: shift(w.from), to: shift(w.to) })),
  };
}

// Terminal names are scoped to this project. Crossing wires are independent.
// Each connected group shares a signal, including wires joined at a terminal.
function roleKey(p: CircuitProject, i: number, role: string) {
  return (p.components[i].definition ? "@" : "") + i + "." + role;
}
function network(p: CircuitProject) {
  const links = new Map<string, Set<string>>();
  function link(a: string, b: string) {
    const union = new Set([...(links.get(a) ?? [a]), ...(links.get(b) ?? [b])]);
    for (const key of union) links.set(key, union);
  }
  for (const w of p.wires) link(w.from, w.to);
  for (const n of ["GND2", "GND3", "GND4"]) link("GND", n);
  p.components.forEach((part, i) => {
    if (part.definition) {
      for (const t of part.definition.terminals)
        link(i + "." + t.id, roleKey(p, i, t.role));
    } else if (part.kind === "breadboard") {
      for (const strip of strips) {
        for (const port of strip.slice(1))
          link(i + "." + strip[0], i + "." + port);
      }
    }
    if (part.kind === "button") {
      link(roleKey(p, i, "1A"), roleKey(p, i, "1B"));
      link(roleKey(p, i, "2A"), roleKey(p, i, "2B"));
    }
  });
  const signals = new Map<string, number>(
    boards[p.board].pins.map((n) => [pinName(p.board, n), n] as const),
  );
  signals.set("5V", 30);
  signals.set("3V3", 30);
  signals.set("GND", 31);
  p.components.forEach(({ kind }, i) => {
    if (kind === "supply") signals.set(i + ".VCC", 30);
  });
  let issue = "";
  for (const group of new Set(links.values())) {
    const drives = [...group].filter((n) => signals.has(n));
    if (drives.length > 1) {
      issue =
        drives.join(" and ") +
        " share a direct wire. Separate them before running.";
      break;
    }
  }
  // Trace through passive series elements, preferring a directly wired source.
  const jump = new Map<string, string>();
  p.components.forEach(({ kind }, i) => {
    if (kind === "resistor") {
      jump.set(roleKey(p, i, "1"), roleKey(p, i, "2"));
      jump.set(roleKey(p, i, "2"), roleKey(p, i, "1"));
    }
  });
  function source(start: string): number | null {
    const queue = [start],
      seen = new Set<string>();
    for (const key of queue) {
      for (const node of links.get(key) ?? [key]) {
        if (seen.has(node)) continue;
        seen.add(node);
        if (signals.has(node)) return signals.get(node)!;
        const other = jump.get(node);
        if (other) queue.push(other);
      }
    }
    return null;
  }
  // A pushbutton can also switch a load directly. An isolated side has
  // no drive while open. A closed contact passes the other side through.
  const switched = new Map<string, number>();
  p.components.forEach((part, i) => {
    if (part.kind !== "button") return;
    for (const [side, other] of [
      ["1A", "2A"],
      ["2A", "1A"],
    ]) {
      const port = roleKey(p, i, side),
        feed = source(roleKey(p, i, other));
      if (source(port) !== null || feed === null) continue;
      const nodes = links.get(port);
      if (
        !nodes ||
        ![...nodes].some((n) => !n.startsWith("@") && !n.startsWith(i + "."))
      )
        continue;
      for (const node of nodes)
        switched.set(node, part.value ? feed : feed === 31 ? 30 : 31);
    }
  });
  for (const [key, value] of switched) signals.set(key, value);
  return { source, issue, switched };
}

// Only the isolated workers see the virtual rail values 30 (V+) and 31 (GND).
// Saved pin numbers are a compatibility hint. Every run derives its connections
// from the actual endpoints, including terminals joined through other parts.
export function resolveCircuit(p: CircuitProject) {
  const { source, issue: conflict, switched } = network(p);
  let issue = conflict;
  const components = p.components.map((c, i) => {
    const n = (t: string) => source(roleKey(p, i, t));
    function fault(message: string) {
      issue ||= partName(c) + " " + (i + 1) + " · " + message;
    }
    function gpio(t: string) {
      const a = n(t);
      if (a == null || a >= 30) fault("Connect " + t + " to a signal pin.");
      return a;
    }
    const powered = () => {
      if (n("VCC") !== 30 || n("GND") !== 31)
        fault("Connect VCC to power and GND to ground.");
    };
    const part = { ...c };
    switch (c.kind) {
      case "supply":
        if (n("GND") !== 31)
          fault("Connect the external supply ground to board ground.");
        part.pins = [];
        break;
      case "breadboard":
      case "resistor":
        part.pins = [];
        break;
      case "button": {
        if (
          switched.has(roleKey(p, i, "1A")) ||
          switched.has(roleKey(p, i, "2A"))
        ) {
          part.pins = [];
          break;
        }
        const a = n("1A"),
          b = n("2A");
        const power = a === 30 || a === 31 ? a : b;
        const input = a === 30 || a === 31 ? b : a;
        if (input === null || input >= 30 || power === null || power < 30)
          fault(
            "Wire one side to a signal and the other to a supply or ground.",
          );
        part.pins = [input];
        if (power === 31) part.value = 1 - c.value;
        break;
      }
      case "dial": {
        const pin = gpio("WIPER");
        if (pin !== null && pin < (p.board === "uno" ? 14 : 26))
          fault("The wiper needs an analog input.");
        if (n("VCC") === 31 && n("GND") === 30) part.value = 100 - c.value;
        else powered();
        part.pins = [pin];
        break;
      }
      case "servo":
        powered();
        part.pins = [gpio("SIG")];
        break;
      case "sonar":
        powered();
        part.pins = [gpio("TRIG"), gpio("ECHO")];
        if (part.pins[0] === part.pins[1]) fault("Separate TRIG and ECHO.");
        break;
      default: {
        part.pins = terminals[c.kind].map((t) => n(t));
        const loose = part.pins.indexOf(null);
        if (loose >= 0)
          fault(
            "Connect " +
              terminalName(
                i +
                  "." +
                  (c.definition?.terminals.find(
                    (t) => t.role === terminals[c.kind][loose],
                  )?.id ?? terminals[c.kind][loose]),
                p.components,
              ).split(" · ")[1] +
              " to complete the circuit.",
          );
      }
    }
    return part;
  });
  return { components, issue };
}
export function normalized(p: Project): Project {
  if (!boards[p.board].pins.length) return p;
  const next = withWiring(p);
  const runtime = resolveCircuit(next);
  return {
    ...next,
    components: next.components.map((c, i) => ({
      ...c,
      pins: parts[c.kind].ports.map((_, j) => {
        const n = runtime.components[i].pins[j];
        return n != null && n < 30 ? n : null;
      }),
    })),
  };
}
