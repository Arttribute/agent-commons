import type { CircuitDesign } from "./designs.ts";
import {
  boards,
  parts,
  strips,
  type Project,
} from "../../commons-courses/lib/code-lab/project.ts";
import {
  normalized,
  type CircuitProject,
} from "../../commons-courses/lib/code-lab/wiring.ts";

export function circuitProject(d: CircuitDesign) {
  const { board, boardAt, wires, model } = d;
  return normalized({
    board,
    boardAt,
    model,
    wires,
    code: d.code ?? "",
    components: d.components.map((c, i) => ({
      ...c,
      pins: parts[c.kind].ports.map(() => null),
      x: c.x ?? [0.56, 0.74, 0.9, 0.43][i % 4],
      y: c.y ?? 0.15 + Math.floor(i / 4) * 0.23,
      value: c.value ?? (c.kind === "sonar" ? 100 : c.kind === "dial" ? 50 : 0),
    })),
  }) as CircuitProject;
}
export function updateCircuit(d: CircuitDesign, p: Project): CircuitDesign {
  return {
    ...d,
    model: p.model,
    components: p.components.map(({ pins, definition, ...c }) => c),
    boardAt: p.boardAt,
    wires: p.wires ?? [],
  };
}

const prefixes = {
  led: "D",
  button: "SW",
  dial: "RV",
  resistor: "R",
  motor: "M",
  servo: "M",
  supply: "PS",
  breadboard: "BB",
  sonar: "U",
  buzzer: "BZ",
};
function components(d: CircuitDesign) {
  const counts: Record<string, number> = {};
  return [
    { ref: "A1", value: boards[d.board].name },
    ...d.components.map((c) => {
      const prefix = prefixes[c.kind];
      const ref = prefix + (counts[prefix] = (counts[prefix] ?? 0) + 1);
      const value =
        c.servoProfile === "fs90"
          ? "FEETECH FS90"
          : c.kind === "resistor"
            ? (c.ohms ?? 220) + " ohm"
            : parts[c.kind].name;
      return { ref, value };
    }),
  ];
}
export function bom(d: CircuitDesign) {
  return (
    [
      "Reference,Value,Quantity",
      ...components(d).map(({ ref, value }) => [ref, value, 1].join(",")),
    ].join("\r\n") + "\r\n"
  );
}

// Preserve every actual port and merge only conductive rails. A resistor
// links signal paths in the lab simulator but must keep two distinct nets.
export function netlist(d: CircuitDesign) {
  const items = components(d);
  const map = new Map<string, Set<string>>();
  const ports = new Set<string>();
  function join(a: string, b: string) {
    const net = new Set([...(map.get(a) ?? [a]), ...(map.get(b) ?? [b])]);
    for (const key of net) map.set(key, net);
  }
  for (const { from, to } of d.wires) {
    ports.add(from);
    ports.add(to);
    join(from, to);
  }
  for (const g of ["GND2", "GND3", "GND4"]) join("GND", g);
  d.components.forEach(({ kind }, i) => {
    if (kind === "breadboard")
      for (const strip of strips)
        for (const name of strip.slice(1))
          join(i + "." + strip[0], i + "." + name);
    if (kind === "button")
      for (const n of [1, 2]) join(i + "." + n + "A", i + "." + n + "B");
  });
  const q = (s: string) => JSON.stringify(s);
  const comp = items.map(
    ({ ref, value }, i) =>
      `    (comp (ref "${ref}") (value ${q(value)}) (footprint "") (tstamp ${(i + 1).toString(16).padStart(8, "0")}))`,
  );
  const nets = Array.from(new Set([...ports].map((p) => map.get(p)!))).map(
    (net, i) => {
      const members = [...net].filter((p) => ports.has(p));
      const name = members.find((p) => !p.includes(".")) ?? "Net-" + (i + 1);
      const nodes = members.map((id) => {
        const dot = id.indexOf(".");
        const index = dot < 0 ? 0 : Number(id.slice(0, dot)) + 1;
        return `(node (ref "${items[index].ref}") (pin ${q(id.slice(dot + 1))}))`;
      });
      return `    (net (code ${i + 1}) (name ${q(name)}) ${nodes.join(" ")})`;
    },
  );
  return [
    "(export (version D)",
    '  (design (source "Agent Commons") (tool "Artifact Studio"))',
    "  (components",
    ...comp,
    "  )",
    "  (libparts)",
    "  (libraries)",
    "  (nets",
    ...nets,
    "  )",
    ")",
    "",
  ].join("\n");
}
