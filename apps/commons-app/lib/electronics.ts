import { electronicModel } from "../../commons-api/src/media/electronic-parts.ts";
import type { ModelDesign } from "./designs.ts";

export type Part = ModelDesign["items"][number];
export type Plug = NonNullable<Part["contacts"]>[number];
export type Role = NonNullable<Plug["role"]>;
export const mates: Partial<Record<Role, Role>> = {
  dcOut: "dcIn",
  plus: "vcc",
  minus: "ground",
  logic: "logicIn",
  sda: "sda",
  scl: "scl",
  data: "dataIn",
  pwm: "servo",
  bec: "throttle",
  phases: "motor",
  branch: "esc",
  bus: "bus",
};
export const roleNames: Record<Role, string> = {
  dcOut: "DC supply · + / return",
  dcIn: "DC input · + / return",
  plus: "Supply +",
  minus: "Supply −",
  vcc: "Power in",
  ground: "Ground",
  logic: "Logic supply",
  logicIn: "Logic power",
  sda: "I²C data",
  scl: "I²C clock",
  data: "Data source",
  dataIn: "Data in",
  pwm: "PWM · signal / V+ / GND",
  servo: "Servo · signal / V+ / GND",
  bec: "BEC · signal / 5V / GND",
  throttle: "Throttle · signal / 5V / GND",
  phases: "Motor phases U/V/W",
  motor: "Windings U/V/W",
  branch: "Speed control · pulse / DC / GND",
  esc: "ESC · pulse / DC / GND",
  bus: "Bus",
};
export function compatible(a?: Role, b?: Role) {
  return (!a && !b) || (!!a && !!b && (mates[a] === b || mates[b] === a));
}

// Upgrade old three-wire sensor assemblies by an exact connector signature.
// Arbitrary names, positions and wire colors never imply functionality.
export function resolveParts(d: ModelDesign): ModelDesign {
  const model = electronicModel(d);
  const legacy: Record<
    string,
    [NonNullable<Part["device"]>["kind"], Record<string, Role>]
  > = {
    "P5V,PGND": ["supply", { P5V: "plus", PGND: "minus" }],
    "C5V,CDAT,CGND": ["camera", { C5V: "vcc", CDAT: "data", CGND: "ground" }],
    "MC5V,MCDAT,MCGND,MGND,MVIN": [
      "controller",
      {
        MVIN: "vcc",
        MGND: "ground",
        MC5V: "plus",
        MCGND: "minus",
        MCDAT: "dataIn",
      },
    ],
  };
  let any = false;
  const items = model.items.map((p) => {
    if (p.device || !p.contacts?.length || p.contacts.some((c) => c.role))
      return p;
    const entry =
      legacy[
        p.contacts
          .map((c) => c.id)
          .sort()
          .join(",")
      ];
    if (!entry) return p;
    any = true;
    return {
      ...p,
      device: { kind: entry[0], volts: 5 },
      contacts: p.contacts.map((c) => ({ ...c, role: entry[1][c.id] })),
    };
  });
  return any ? { ...model, items } : model;
}

export type Socket = Plug & { index: number };
export function sockets(d: ModelDesign) {
  return new Map(
    d.items.flatMap(
      (p, index) =>
        p.contacts?.map((c) => [c.id, { ...c, index }] as const) ?? [],
    ),
  );
}
// Qualified connector labels travel with saved and copied modules.
export function protocol(port?: Plug) {
  return port?.pin?.match(/^(USB|CSI|TTL) · /)?.[1];
}
export function attachmentError(
  ports: Map<string, Socket>,
  a: string,
  b: string,
  leads: ModelDesign["links"],
) {
  const l = ports.get(a),
    r = ports.get(b);
  if (!l || !r) return "Choose existing terminals.";
  if (
    !compatible(l.role, r.role) ||
    (protocol(l) !== protocol(r) &&
      (l.role === "data" || r.role === "data" || l.role === "bus"))
  )
    return "Different connector types. Choose a highlighted match.";
  if (!l.role) return;
  if (l.index === r.index) return "Choose another component.";
  for (const c of [l, r]) {
    if (
      c.role !== "bus" &&
      leads?.some((w) => w.from === c.id || w.to === c.id)
    )
      return c.id + " is occupied. Unplug its cable first.";
  }
}

// A connector-level continuity and signal model. No current-flow, firmware
// execution or analog assumptions. Supply is propagated only from a source.
// Unpowered loops, missing returns and split data/clock pairs stay offline.
export function traceElectronics(d: ModelDesign) {
  const ports = sockets(d),
    links = new Map<string, Socket>();
  const faults: string[] = [];
  const buses = new Map<number, Set<number>>();
  const used: NonNullable<ModelDesign["links"]> = [];
  for (const w of d.links ?? []) {
    const reason = attachmentError(ports, w.from, w.to, used);
    if (reason) {
      faults.push(w.from + " ↔ " + w.to + " · " + reason);
      continue;
    }
    const a = ports.get(w.from)!,
      b = ports.get(w.to)!;
    if (!a.role) continue;
    if (w.openPins?.length) {
      used.push(w);
      faults.push(w.from + " ↔ " + w.to + " · open conductor");
      continue;
    }
    if (a.role === "bus" && protocol(a) === "TTL") {
      for (const [x, y] of [
        [a.index, b.index],
        [b.index, a.index],
      ]) {
        if (!buses.has(x)) buses.set(x, new Set());
        buses.get(x)!.add(y);
      }
    }
    links.set(a.id, b);
    links.set(b.id, a);
    used.push(w);
  }
  const powered = new Set<number>(),
    active = new Set<number>(),
    channels = new Map<number, number>();
  const devices = d.items.flatMap((p, i) =>
    p.device ? [{ i, device: p.device, p }] : [],
  );
  const find = (i: number, role: Role) =>
    d.items[i].contacts?.find((c) => c.role === role);
  // Resolve each connected bus once. A passive chain cannot power itself,
  // and a duplicate address must not command two motors at once.
  const owner = new Map<number, number>();
  const visited = new Set<number>();
  for (const first of buses.keys()) {
    if (visited.has(first)) continue;
    const nodes = new Set([first]);
    for (const i of nodes) {
      visited.add(i);
      buses.get(i)?.forEach((n) => nodes.add(n));
    }
    const hosts = [...nodes].filter((n) => d.items[n].device?.kind === "hub");
    if (hosts.length !== 1) {
      faults.push(
        hosts.length
          ? "Multiple adapters on one servo bus"
          : "Servo bus needs an adapter",
      );
      continue;
    }
    const addresses = new Map<number, number>();
    for (const i of nodes) {
      if (d.items[i].device?.kind !== "servo") continue;
      const id = find(i, "bus")?.channel;
      if (!id) continue;
      if (addresses.has(id)) {
        owner.delete(addresses.get(id)!);
        faults.push("Duplicate servo ID " + id);
      } else {
        addresses.set(id, i);
        owner.set(i, hosts[0]);
      }
    }
  }
  const other = (i: number, role: Role) => links.get(find(i, role)?.id ?? "");
  const peer = (i: number, role: Role) => other(i, role)?.index ?? -1;
  const matched = (i: number, roles: Role[]) => {
    const n = peer(i, roles[0]);
    return n >= 0 && roles.every((r) => peer(i, r) === n) ? n : -1;
  };
  const supply = (i: number) => {
    const n = find(i, "dcIn") ? peer(i, "dcIn") : matched(i, ["vcc", "ground"]);
    if (!powered.has(n)) return false;
    const v = d.items[n]?.device?.volts,
      expected = d.items[i].device?.volts;
    return !(expected && v && Math.abs(v - expected) > 0.01);
  };
  for (let k = 0; k <= devices.length; k++) {
    const count = powered.size + active.size;
    for (const {
      i,
      device: { kind },
    } of devices) {
      if (active.has(i)) continue;
      let power = false,
        live = false,
        channel: number | undefined;
      switch (kind) {
        case "battery":
        case "supply":
          power = live = true;
          break;
        case "controller":
        case "flight":
          power = live = supply(i);
          break;
        case "hub": {
          const n = peer(i, "data");
          power = supply(i);
          live =
            power &&
            protocol(find(i, "data")) === "USB" &&
            active.has(n) &&
            d.items[n].device?.kind === "controller";
          break;
        }
        case "receiver":
          power = live = powered.has(peer(i, "throttle"));
          break;
        case "driver": {
          const host = matched(i, ["logicIn", "ground", "sda", "scl"]);
          power = supply(i);
          live =
            power &&
            active.has(host) &&
            d.items[host]?.device?.kind === "controller";
          break;
        }
        case "esc": {
          const distributed = !!find(i, "esc");
          power = distributed ? active.has(peer(i, "esc")) : supply(i);
          const input = distributed ? "esc" : "bec";
          live = power && active.has(peer(i, input));
          channel = other(i, input)?.channel;
          break;
        }
        case "motor":
        case "servo": {
          if (kind === "servo" && protocol(find(i, "bus")) === "TTL") {
            const n = owner.get(i) ?? -1;
            const expected = d.items[i].device?.volts;
            power =
              powered.has(n) &&
              (!expected || expected === d.items[n]?.device?.volts);
            channel = find(i, "bus")?.channel;
            live = power && active.has(n) && !!channel;
            break;
          }
          const input = kind === "motor" ? "motor" : "servo",
            n = peer(i, input);
          power = powered.has(n);
          live = active.has(n);
          channel = other(i, input)?.channel ?? channels.get(n);
          live = live && !!channel;
          break;
        }
        case "camera":
        case "sensor": {
          if (find(i, "sda")) {
            const n = matched(i, ["logicIn", "ground"]);
            power = powered.has(n);
            live =
              power &&
              active.has(n) &&
              peer(i, "sda") === n &&
              peer(i, "scl") === n &&
              d.items[n]?.device?.kind === "controller";
          } else if (protocol(find(i, "data")) === "CSI") {
            const n = peer(i, "data");
            power = live =
              active.has(n) && d.items[n]?.device?.kind === "controller";
          } else {
            power = supply(i);
            live = power && active.has(peer(i, "data"));
          }
          break;
        }
      }
      if (power) powered.add(i);
      if (live) {
        active.add(i);
        if (channel) channels.set(i, channel);
      }
    }
    if (count === powered.size + active.size) break;
  }
  const bindings = devices.filter(
    ({ device }) => device.drive && ["motor", "servo"].includes(device.kind),
  );
  const offline = devices.filter(({ i }) => !active.has(i));
  const motors = new Set<number>(),
    servos = new Set<number>();
  for (const { i, device } of bindings)
    if (!active.has(i))
      (device.kind === "motor" ? motors : servos).add(device.drive!);
  const channelName = (n: number) => {
    const pins = [...ports.values()].filter((p) => p.channel === n);
    const pwm = pins[0]?.pin?.match(/^PWM \d+\b/)?.[0];
    return pwm && pins.every((p) => p.pin === pins[0].pin)
      ? pwm + " · CH " + n
      : "CH " + n;
  };
  const reason = (i: number) => {
    if (active.has(i))
      return channels.has(i) ? channelName(channels.get(i)!) : "Linked";
    const target = d.items[i];
    if (!target?.device) return "Unassigned";
    if (
      ["hub", "switch"].includes(target.device.kind) &&
      !protocol(find(i, "data"))
    )
      return "Continuity only";
    const missing = target.contacts
      ?.filter(
        (c) =>
          c.role &&
          !links.has(c.id) &&
          ![
            "pwm",
            "phases",
            "branch",
            "dataIn",
            "logic",
            "plus",
            "minus",
          ].includes(c.role),
      )
      .map((c) => c.id);
    if (missing?.length) return "Open · " + missing.join(", ");
    return powered.has(i) ? "Signal unavailable" : "Check supply and return";
  };
  return {
    devices,
    ports,
    links,
    active,
    powered,
    offline,
    disabled: new Set([...motors, ...servos]),
    motors,
    servos,
    bindings,
    channelName,
    channels,
    reason,
    faults,
    used,
  };
}

export function flightWiring(d: ModelDesign) {
  const model = resolveParts(d);
  const { bindings, channels, devices, active } = traceElectronics(model);
  if (
    (!bindings.length && !d.flight) ||
    (!bindings.length &&
      !d.rig &&
      !devices.some(
        (x) => x.device.kind === "flight" || x.device.kind === "receiver",
      ))
  )
    return;
  const motors = bindings.filter((b) => b.device.kind === "motor");
  const servos = bindings.filter((b) => b.device.kind === "servo");
  const quad = d.flight?.type === "quad";
  const rotors = model.items.filter((p) => p.flightRole === "propeller");
  const motor = rotors.map((p, i) => {
    // Original Swift layout numbers the two aft branches before the nose.
    const slot =
      quad && d.rig === "swift-v1"
        ? (p.position[0] < 0 ? 1 : 2) + (p.position[2] > 0 ? 2 : 0)
        : i + 1;
    const m = motors.find((b) => b.device.drive === slot);
    return !!m && active.has(m.i) && channels.get(m.i) === (quad ? slot : 1);
  });
  const controls = servos.map(({ p, i, device }) => ({
    side: Math.sign(p.position[0]),
    drive: device.drive!,
    source: channels.get(i) ?? 0,
  }));
  return { motor, controls, requireSurfaces: d.rig === "kestrel-v1" };
}
