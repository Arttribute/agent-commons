import { conductorList } from "./model-conductors.ts";
import {
  attach,
  worldMatrix,
} from "../../commons-courses/lib/code-lab/assembly.ts";
import type { ModelDesign } from "./designs.ts";
import {
  traceElectronics,
  resolveParts,
  type Part,
  roleNames,
} from "./electronics.ts";

const sources = new Map([
  [
    "Raspberry Pi 5",
    [
      "Raspberry Pi",
      "https://www.raspberrypi.com/products/raspberry-pi-5/",
      "Check the mounting drawing and allow space for cooling and USB connectors.",
    ],
  ],
  [
    "Camera Module 3",
    [
      "Raspberry Pi",
      "https://www.raspberrypi.com/products/camera-module-3/",
      "Pi 5 needs a standard-to-mini camera cable. Check lens clearance and ribbon routing.",
    ],
  ],
  [
    "Adafruit 2472",
    [
      "Adafruit · 2472",
      "https://www.adafruit.com/product/2472",
      "BNO055 breakout. Verify header orientation, I²C address and host compatibility.",
    ],
  ],
  [
    "Bus Servo Adapter (A)",
    [
      "Waveshare",
      "https://docs.waveshare.com/Bus_Servo_Adapter_A",
      "USB control and separate servo supply. Check the board connectors and power budget.",
    ],
  ],
  [
    "ST3215 12V",
    [
      "Waveshare",
      "https://www.waveshare.com/wiki/ST3215_Servo",
      "Check the exact voltage variant, shaft, mounting drawing and bus ID.",
    ],
  ],
  [
    "FS90",
    [
      "Pololu · 2818",
      "https://www.pololu.com/product/2818",
      "23.2 × 12.5 × 22 mm body. Approx. 120° total travel. Check horn and shaft clearance.",
    ],
  ],
  [
    "XIAO ESP32S3 Sense",
    [
      "Seeed Studio",
      "https://www.seeedstudio.com/XIAO-ESP32S3-Sense-p-5639.html",
      "21 × 17.8 × 15 mm with expansion board. Check camera and USB clearance.",
    ],
  ],
  [
    "Adafruit 815",
    [
      "Adafruit · 815",
      "https://www.adafruit.com/product/815",
      "62.5 × 25.4 × 3 mm board only. Allow extra room for headers and terminals.",
    ],
  ],
  [
    "Adafruit 1466",
    [
      "Adafruit · 1466",
      "https://www.adafruit.com/product/1466",
      "External supply. Check connector, adapter and regional requirements.",
    ],
  ],
]);
export function supplier(p: Part) {
  const code = p.device?.part;
  const ref = code && sources.get(code);
  if (ref) return { label: ref[0], url: ref[1], notes: ref[2] };
  if (!code) return;
  return {
    label: "Search DigiKey",
    url:
      "https://www.digikey.com/en/products/result?keywords=" +
      encodeURIComponent(code),
    notes: "Confirm the exact supplier part and footprint.",
  };
}
export function electronicsFiles(input: ModelDesign) {
  const d = resolveParts(input);
  const { devices, ports, links, reason } = traceElectronics(d);
  if (!devices.length) return {};
  const csv = (rows: (string | number | undefined)[][]) =>
    rows
      .map((row) =>
        row
          .map((v) => {
            const raw = String(v ?? "");
            return (
              '"' +
              (/^[\s=+@-]/.test(raw) ? "'" : "") +
              raw.replaceAll('"', '""') +
              '"'
            );
          })
          .join(","),
      )
      .join("\r\n");
  return {
    "conductors.csv": csv([
      ["Plug A", "Plug B", "Conductor", "From", "To", "State"],
      ...(d.links ?? []).flatMap((w) =>
        conductorList(w, ports).map((pin, i) => [
          w.from,
          w.to,
          i + 1,
          pin.source,
          pin.target,
          w.openPins?.includes(i + 1) ? "open" : "linked",
        ]),
      ),
    ]),
    "electronic-parts.csv": csv([
      [
        "Part",
        "Name",
        "Device",
        "Manufacturer reference",
        "Size mm",
        "V nominal",
        "A rating",
        "Drive",
        "Source or search",
        "Check before ordering",
      ],
      ...devices.map(({ i, p, device: v }) => [
        i + 1,
        p.name,
        v.kind,
        v.part,
        p.size.join(" x "),
        v.volts,
        v.amps,
        v.drive,
        supplier(p)?.url,
        supplier(p)?.notes,
      ]),
    ]),
    "terminals.csv": csv([
      [
        "Part",
        "Port",
        "Pin or bundle",
        "Function",
        "Channel",
        "To part",
        "To port",
        "To pin",
        "Virtual state",
      ],
      ...Array.from(ports.values(), (p) => {
        const a = links.get(p.id);
        return [
          p.index + 1,
          p.id,
          p.pin,
          p.role && roleNames[p.role],
          p.channel,
          a && a.index + 1,
          a?.id,
          a?.pin,
          reason(p.index),
        ];
      }),
    ]),
    "verify.txt":
      "Connector continuity and command routing only. Unassigned pins have no electrical model. These are reference envelopes. Verify fit, loads, power, wiring, control limits and protection against component drawings and with a qualified engineer before fabrication or energizing. Supplier links identify references or searches, not stock or compatibility.",
  };
}

export function subsetModel(
  input: ModelDesign,
  indices: number[],
  name: string,
): ModelDesign {
  const d = resolveParts(input);
  const keep = new Set(indices);
  const items: Part[] = [],
    ids = new Set<string>();
  const map = new Map<number, number>();
  for (const [i, p] of d.items.entries())
    if (keep.has(i)) map.set(i + 1, map.size + 1);
  for (const [i, p] of d.items.entries()) {
    if (!keep.has(i)) continue;
    const parent = p.parent && map.get(p.parent);
    const part = p.parent && !parent ? attach(d, i).items[i] : p;
    items.push({ ...part, parent });
    for (const c of part.contacts ?? []) ids.add(c.id);
  }
  if (!items.length) throw Error("Choose a component.");
  // Move the extracted set as one. Preserve local pivots and all child offsets.
  const roots = items.filter((p) => !p.parent);
  for (let k = 0; k < 3; k++) {
    const xs = roots.map((p) => p.position[k]);
    const shift =
      k === 1
        ? Math.min(...roots.map((p) => p.position[k] - p.size[k] / 2))
        : (Math.min(...xs) + Math.max(...xs)) / 2;
    for (const p of roots) {
      p.position = [...p.position];
      p.position[k] -= shift;
    }
  }
  return {
    kind: "model",
    version: 1,
    name,
    items,
    links: d.links?.filter((w) => ids.has(w.from) && ids.has(w.to)),
  };
}

// Imported modules are snapshots. Remap only their own IDs and parent indices.
// Never silently attach an actuator to an already commissioned channel.
export function insertModule(
  target: ModelDesign,
  asset: ModelDesign,
): ModelDesign {
  const d = resolveParts(target),
    source = resolveParts(asset);
  if (!source.items.length) throw Error("This model is empty.");
  if (d.items.length + source.items.length > 200)
    throw Error("The assembly would exceed 200 parts.");
  if ((d.links?.length ?? 0) + (source.links?.length ?? 0) > 64)
    throw Error("The assembly would exceed 64 cables.");
  const ids = new Set(
    d.items.flatMap((p) => p.contacts?.map((c) => c.id) ?? []),
  );
  const newIds = new Map<string, string>();
  const occupied = new Set(
    d.items.map((p) => p.device?.drive).filter((n) => n != null),
  );
  const hinges = new Set(d.items.flatMap((p) => (p.hinge ? [p.hinge.id] : [])));
  const remap = new Map<number, number>();
  for (const p of source.items) {
    const id = p.hinge?.id;
    if (!id || remap.has(id)) continue;
    let next = id;
    if (hinges.has(id) || occupied.has(id)) {
      next = 1;
      while (hinges.has(next) || occupied.has(next)) next++;
    }
    if (next > 20) throw Error("No unassigned control channels remain.");
    remap.set(id, next);
    hinges.add(next);
  }
  const span = (m: ModelDesign, k: number, sign: number) =>
    Math.max(
      ...m.items.map(
        (p, i) =>
          worldMatrix(m, i).elements[12 + k] * sign + Math.hypot(...p.size) / 2,
      ),
    );
  const roots = source.items.filter((p) => !p.parent);
  const delta = [0, 0, 0];
  if (d.items.length) {
    const place = [0, 2, 1].some((k) =>
      [1, -1].some((sign) => {
        const at = sign * (span(d, k, sign) + span(source, k, -sign) + 8);
        if (roots.some((p) => Math.abs(p.position[k] + at) > 500)) return false;
        delta[k] = at;
        return true;
      }),
    );
    if (!place) throw Error("Make room around this model first.");
  }
  const reserved = new Set(
    source.items.flatMap((p) => p.contacts?.map((c) => c.id) ?? []),
  );
  const items = source.items.map((p): Part => {
    const contacts = p.contacts?.map((c) => {
      let id = c.id;
      // Keep the function recognizable on a second copy (e.g. CSI2).
      // Reserve all original terminals so later leads don't change identity.
      if (ids.has(id)) {
        const prefix = c.id.replace(/[^A-Z0-9]/g, "") || "P";
        let serial = 2;
        do {
          const suffix = (serial++).toString(36).toUpperCase();
          id = prefix.slice(0, 5 - suffix.length) + suffix;
        } while (ids.has(id) || reserved.has(id));
      }
      ids.add(id);
      newIds.set(c.id, id);
      return { ...c, id, pin: c.pin ?? (id !== c.id ? c.id : undefined) };
    });
    const drive = p.device?.drive;
    return {
      ...p,
      contacts,
      parent: p.parent && p.parent + d.items.length,
      position: p.parent
        ? p.position
        : (p.position.map((v, k) => v + delta[k]) as Part["position"]),
      hinge: p.hinge && { ...p.hinge, id: remap.get(p.hinge.id)! },
      device: p.device && {
        ...p.device,
        drive:
          drive &&
          (remap.get(drive) ?? (occupied.has(drive) ? undefined : drive)),
      },
    };
  });
  const links =
    source.links?.map((w) => ({
      ...w,
      from: newIds.get(w.from)!,
      to: newIds.get(w.to)!,
    })) ?? [];
  return {
    ...d,
    items: [...d.items, ...items],
    links: [...(d.links ?? []), ...links],
  };
}
