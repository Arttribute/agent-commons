import { languageOf } from "./languages.ts";
import type { Project, Wire } from "./project.ts";
import { terminalName, wireColor } from "./wiring.ts";

// The same connection can be drawn from either end. Include the part names
// because a replacement may reuse an existing terminal index.
function connectionKey(wire: Wire, project: Project) {
  const { from, to, via = [] } = wire;
  const ends = [from, to]
    .sort()
    .map((key) => [key, terminalName(key, project.components)]);
  return JSON.stringify([
    ends,
    wireColor(wire),
    from <= to ? via : [...via].reverse(),
  ]);
}

function difference(a: Project, b: Project) {
  const existing = new Set(b.wires?.map((w) => connectionKey(w, b)));
  return a.wires?.filter((w) => !existing.has(connectionKey(w, a))) ?? [];
}

// Pin numbers are inferred from the connections. Rewiring an LED does not
// add a second change to the list of components.
function partsKey(p: Project) {
  return JSON.stringify(
    p.components.map(({ kind, value, x, y, rotation, definition }) => [
      definition,
      kind,
      value,
      x,
      y,
      rotation ?? 0,
    ]),
  );
}

export function reviewChanges(base: Project, next: Project) {
  return {
    added: difference(next, base),
    removed: difference(base, next),
    partsChanged: partsKey(base) !== partsKey(next),
    codeChanged:
      languageOf(base) !== languageOf(next) || base.code !== next.code,
    blocksRemoved: !!base.blocks && !next.blocks,
  };
}
