import type { ModelDesign } from "./designs.ts";
import type { Part, Role } from "./electronics.ts";
import { subsetModel } from "./module-library.ts";
import {
  makeServoBench,
  radioParts,
} from "../../commons-api/src/media/electronic-parts.ts";

type Terminal = [string, Role, string, number?];
function part(
  name: string,
  device: NonNullable<Part["device"]>,
  size: Part["size"],
  detail: Part["detail"],
  terminals: Terminal[],
  color: string,
): Part {
  const [w, h, t] = size;
  return {
    name,
    device,
    size,
    detail,
    color,
    position: [0, h / 2, 0],
    rotation: [0, 0, 0],
    shape: "round",
    layer: "equipment",
    contacts: terminals.map(([id, role, pin, channel], n) => ({
      id,
      role,
      pin,
      channel,
      offset: [
        (n - (terminals.length - 1) / 2) * Math.min(w / terminals.length, 2.54),
        h * 0.38,
        t / 2,
      ],
    })),
  };
}

// Board envelopes allow space for headers. These are signal endpoints for
// virtual continuity and do not define drill centres or connector orientation.
const pi = part(
  "Raspberry Pi 5",
  { kind: "controller", part: "Raspberry Pi 5", volts: 5 },
  [85, 56, 19],
  "processor",
  [
    ["CIN", "dcIn", "USB-C 5 V / return"],
    ["CSI", "dataIn", "CSI · CAM0"],
    ["3V3", "logic", "3V3 · pin 1"],
    ["GND", "minus", "GND · pin 6"],
    ["SDA", "sda", "SDA · pin 3"],
    ["SCL", "scl", "SCL · pin 5"],
    ["USB", "dataIn", "USB · host"],
  ],
  "#0b7150",
);
const camera = part(
  "Camera Module 3",
  { kind: "camera", part: "Camera Module 3" },
  [25, 24, 11.5],
  "optic",
  [["CAM", "data", "CSI · camera ribbon"]],
  "#047a56",
);
const imu = part(
  "BNO055 orientation sensor",
  { kind: "sensor", part: "Adafruit 2472" },
  [27, 20, 4],
  "pcb",
  [
    ["VIN", "logicIn", "VIN"],
    ["G", "ground", "GND"],
    ["DA", "sda", "SDA"],
    ["CL", "scl", "SCL"],
  ],
  "#6544a1",
);
const adapter = part(
  "USB bus servo adapter",
  { kind: "hub", part: "Bus Servo Adapter (A)", volts: 12 },
  [42, 33, 12],
  "pcb",
  [
    ["HOST", "data", "USB · device"],
    ["PWR", "dcIn", "DC + / return"],
    ["TTL", "bus", "TTL · bus"],
  ],
  "#183d78",
);
const servo = part(
  "ST3215 serial servo",
  { kind: "servo", part: "ST3215 12V", volts: 12, drive: 1 },
  [45.22, 35, 24.72],
  "busZ",
  [["BUS", "bus", "TTL · bus", 1]],
  "#1d3241",
);
const usb = part(
  "USB-C supply · 5 V 5 A",
  { kind: "supply", volts: 5, amps: 5 },
  [65, 45, 30],
  "battery",
  [["USB5", "dcOut", "5 V USB-C / return"]],
  "#213849",
);
const dc = part(
  "Bench supply · 12 V",
  { kind: "supply", volts: 12 },
  [78, 46, 29],
  "battery",
  [["DC12", "dcOut", "DC + / return"]],
  "#243247",
);
function kit(
  name: string,
  items: Part[],
  links: ModelDesign["links"],
): ModelDesign {
  const nodes = items.map((p, i) => ({
    ...p,
    position: [
      ((i % 3) - 1) * 106,
      Math.floor(i / 3) * 80 + 35,
      0,
    ] as Part["position"],
  }));
  return { kind: "model", version: 1, name, items: nodes, links };
}
const piCamera = kit(
  "Pi camera and orientation",
  [pi, camera, imu, usb],
  [
    { from: "USB5", to: "CIN", color: "red" },
    { from: "CSI", to: "CAM", color: "blue" },
    { from: "3V3", to: "VIN", color: "red" },
    { from: "GND", to: "G", color: "black" },
    { from: "SDA", to: "DA", color: "green" },
    { from: "SCL", to: "CL", color: "yellow" },
  ],
);
const busBench = kit(
  "Pi and serial servo",
  [pi, adapter, servo, usb, dc],
  [
    { from: "USB5", to: "CIN", color: "red" },
    { from: "USB", to: "HOST", color: "blue" },
    { from: "DC12", to: "PWR", color: "red" },
    { from: "TTL", to: "BUS", color: "orange" },
  ],
);
const bench = makeServoBench();
const radio = radioParts();
export const radioBench = kit(
  "RC motor and steering",
  [radio[0], radio[1], radio[2], radio[5], radio[6]],
  [
    { from: "PWR", to: "VIN", color: "red" },
    { from: "CTRL", to: "RX1", color: "orange" },
    { from: "OUT", to: "DRV", color: "blue" },
    { from: "AR1", to: "AIL1", color: "green" },
  ],
);
function entry(group: string, model: ModelDesign) {
  const terms = model.items.flatMap((p) => [
    p.name,
    p.device?.part,
    p.device?.kind,
    ...(p.contacts?.map((c) => c.pin) ?? []),
  ]);
  return {
    group,
    model,
    keywords: [group, model.name, ...terms].join(" ").toLowerCase(),
  };
}
function singles(group: string, parts: Part[]) {
  return parts.map((p) =>
    entry(group, subsetModel({ ...bench, items: [p], links: [] }, [0], p.name)),
  );
}
export const catalog = [
  ...[bench, piCamera, busBench, radioBench].map((m) => entry("Kits", m)),
  ...singles("Boards", [bench.items[0], bench.items[1], pi, adapter]),
  ...singles("Sensors", [camera, imu]),
  ...singles("Motors", [bench.items[4], servo, radio[5], radio[6]]),
  ...singles("Power", [bench.items[2], bench.items[3], usb, dc, radio[0]]),
  ...singles("RC", [radio[1], radio[2], radio[3], radio[4]]),
];
