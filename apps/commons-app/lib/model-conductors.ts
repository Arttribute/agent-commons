import type { Lead } from "./model-wiring.ts";
import { protocol, type Socket, type Role } from "./electronics.ts";
import type { strideCircuit } from "./stride-circuit.ts";

type Pin = { name: string; source: string; target: string };
type CoreMap = Partial<Record<Role, string[]>>;
// Logical *functions* of keyed plugs. No assumption about physical order or orientation.
const rows: CoreMap = {
  dcOut: ["DC +", "GND"],
  dcIn: ["DC +", "GND"],
  pwm: ["Signal", "V+", "GND"],
  servo: ["Signal", "V+", "GND"],
  bec: ["Signal", "5 V", "GND"],
  throttle: ["Signal", "5 V", "GND"],
  phases: ["U", "V", "W"],
  motor: ["U", "V", "W"],
  branch: ["Signal", "DC +", "GND"],
  esc: ["Signal", "DC +", "GND"],
};
export function conductorList(
  w: Lead,
  ports: Map<string, Socket>,
  circuit?: ReturnType<typeof strideCircuit>,
): Pin[] {
  const a = ports.get(w.from),
    b = ports.get(w.to);
  if (circuit) {
    return circuit.wires.flatMap((p) => {
      if (p.from === w.from && p.to === w.to)
        return [{ name: p.net, source: p.a, target: p.b }];
      if (p.from === w.to && p.to === w.from)
        return [{ name: p.net, source: p.b, target: p.a }];
      return [];
    });
  }
  const names = (p?: Socket) =>
    p?.role === "bus" && protocol(p) === "TTL"
      ? ["TTL data", "V+", "GND"]
      : p?.role && rows[p.role];
  const f = names(a),
    t = names(b);
  if (f && t && f.length === t.length)
    return f.map((name, i) => ({
      name,
      source: w.from + " · " + name,
      target: w.to + " · " + t[i],
    }));
  return [
    {
      name: a?.pin ?? w.from,
      source: a?.pin ?? w.from,
      target: b?.pin ?? w.to,
    },
  ];
}
export function pinChanged(w: Lead, pin: number, connected: boolean) {
  const open = new Set(w.openPins ?? []);
  if (connected) open.delete(pin);
  else open.add(pin);
  return {
    ...w,
    openPins: open.size ? [...open].sort((a, b) => a - b) : undefined,
  };
}
