import { attachmentError, sockets } from "./electronics.ts";
import type { ModelDesign } from "./designs.ts";
export type Lead = NonNullable<ModelDesign["links"]>[number];
export type LayoutPoint = { x: number; y: number };
export const plugKey = (a: string, b: string) => JSON.stringify([a, b].sort());
export function wireModel(d: ModelDesign, lead: Lead, remove = false) {
  const links = d.links ?? [];
  const index = links.findIndex(
    (w) => plugKey(w.from, w.to) === plugKey(lead.from, lead.to),
  );
  if (remove) {
    if (index < 0) throw Error("Cable already unplugged.");
    return { ...d, links: links.filter((_, i) => i !== index) };
  }
  if (index >= 0) throw Error("These ports are already linked.");
  if (lead.from === lead.to) throw Error("Choose a different port.");
  if (links.length >= 64) throw Error("The model has reached 64 cables.");
  for (const id of [lead.from, lead.to]) {
    if (!d.items.some((p) => p.contacts?.some((c) => c.id === id)))
      throw Error("Port no longer available.");
  }
  const reason = attachmentError(sockets(d), lead.from, lead.to, links);
  if (reason) throw Error(reason);
  return { ...d, links: [...links, lead] };
}

// A connector may be both a source and a destination on a daisy chain.
// Keep the reference layout during edits, even when a branch is unplugged.
export function layoutWiring(d: ModelDesign, reference: Lead[], focus = -1) {
  const owner = new Map<string, number>();
  const modules = d.items.flatMap((part, index) => {
    if (!part.contacts?.length) return [];
    const ports = part.contacts.map((c) => c.id);
    for (const id of ports) owner.set(id, index);
    return [{ index, part, ports }];
  });
  const neighbours = new Set([focus]);
  const visible = reference.flatMap(({ from, to }) => {
    const i = owner.get(from),
      j = owner.get(to);
    if (i === undefined || j === undefined) return [];
    if (focus >= 0 && focus !== i && focus !== j) return [];
    neighbours.add(i).add(j);
    return [{ i, j, from, to }];
  });
  const nodes = modules.filter((m) => focus < 0 || neighbours.has(m.index));
  const rank = new Map<number, number>();
  const pending = new Set(nodes.map((n) => n.index));
  while (pending.size) {
    const layer = [...pending].filter(
      (i) => !visible.some((w) => w.j === i && pending.has(w.i)),
    );
    // Break a cycle for layout only. The electrical graph remains untouched.
    if (!layer.length) layer.push([...pending][0]);
    for (const i of layer) {
      const parents = visible.filter((w) => w.j === i && rank.has(w.i));
      rank.set(i, Math.max(0, ...parents.map((w) => 1 + rank.get(w.i)!)));
      pending.delete(i);
    }
  }
  // Place independent supplies next to their loads, keeping cables
  // from crossing intermediate boards. Respect the receiving pin order.
  const firstPin = (n: number) => {
    const edge = visible.find((e) => e.i === n);
    if (!edge) return 0;
    return d.items[edge.j].contacts?.findIndex((c) => c.id === edge.to) ?? 0;
  };
  for (const { index } of nodes) {
    if (visible.some((e) => e.j === index)) continue;
    const next = visible
      .filter((e) => e.i === index)
      .map((e) => rank.get(e.j)!);
    if (next.length) rank.set(index, Math.max(0, Math.min(...next) - 1));
  }
  const columns = Array.from(
    { length: Math.max(0, ...rank.values()) + 1 },
    (_, i) => nodes.filter((n) => rank.get(n.index) === i),
  );
  const plugs = new Map<string, LayoutPoint>();
  const boxes = columns.flatMap((column, col) => {
    // Prefer rows closest to parent plugs to minimise crossing.
    const sharedTarget =
      column.length > 1 &&
      visible.some((e) =>
        column.every((b) =>
          visible.some((other) => other.j === e.j && other.i === b.index),
        ),
      );
    const row = (n: number) =>
      sharedTarget
        ? firstPin(n)
        : visible
            .filter((e) => e.j === n)
            .reduce((acc, e) => acc + (plugs.get(e.from)?.y ?? 0), 0) /
          Math.max(1, visible.filter((e) => e.j === n).length);
    column.sort(
      (a, b) =>
        row(a.index) - row(b.index) || firstPin(a.index) - firstPin(b.index),
    );
    const blocks = column.map((node) => {
      const left = node.ports.filter(
        (id) =>
          visible.some((w) => w.to === id) &&
          !visible.some((w) => w.from === id),
      );
      const right = node.ports.filter((id) => !left.includes(id));
      const through = right.filter((id) => visible.some((w) => w.to === id));
      left.push(...through);
      return {
        ...node,
        left,
        right,
        h: Math.max(116, Math.max(left.length, right.length) * 26 + 44),
      };
    });
    let y = -(blocks.reduce((h, b) => h + b.h + 68, 0) - 68) / 2;
    return blocks.map((b) => {
      const x = col * 296 + 45;
      const origin = y;
      for (const side of [b.left, b.right])
        side.forEach((id, k) =>
          plugs.set(side === b.left && b.right.includes(id) ? "in:" + id : id, {
            x: x + (side === b.left ? 13 : 193),
            y: origin + b.h / 2 + (k - (side.length - 1) / 2) * 26,
          }),
        );
      y += b.h + 68;
      return { ...b, x, y: origin };
    });
  });
  const h = 2 * Math.max(100, ...boxes.map((b) => b.y + b.h)) + 76;
  // Manual moves are measured in diagram units. They never change assembly
  // positions or the underlying automatic layout, even while dragging.
  for (const b of boxes) {
    const [dx, dy] = b.part.diagramOffset ?? [0, 0];
    b.x += dx;
    b.y += dy;
    for (const [side, ports] of [b.left, b.right].entries()) {
      for (const id of ports) {
        const q = plugs.get(!side && b.right.includes(id) ? "in:" + id : id)!;
        q.x += dx;
        q.y += dy;
      }
    }
  }
  return { modules, boxes, plugs, h, w: columns.length * 296 };
}
