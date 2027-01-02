import type { ModelDesign } from "./designs.ts";

// Each 3D lead represents a bundle. Terminal names are logical functions except
// for A1's numbered 40-pin header. Never infer connector order from placement.
export function strideCircuit(d: ModelDesign) {
  const ports = new Map<string, number>();
  const duplicate = new Set<string>();
  d.items.forEach((p, i) =>
    p.contacts?.forEach(({ id }) => {
      if (ports.has(id)) duplicate.add(id);
      ports.set(id, i);
    }),
  );
  const leads = new Map(
    d.links?.flatMap((w) => [
      [w.from + "-" + w.to, w] as const,
      [w.to + "-" + w.from, w] as const,
    ]),
  );
  const board = new Map<string, number>();
  const wires: {
    from: string;
    to: string;
    net: string;
    a: string;
    b: string;
    ok: boolean;
  }[] = [];
  const bundles = new Map<string, boolean>();
  function connect(
    from: string,
    to: string,
    left: string,
    right: string,
    rows: string[][],
  ) {
    const key = from + "-" + to;
    const ok =
      leads.has(key) &&
      [from, to].every((id) => ports.has(id) && !duplicate.has(id));
    const open = leads.get(key)?.openPins ?? [];
    bundles.set(key, ok && !open.length);
    if (ports.has(from)) board.set(left, ports.get(from)!);
    if (ports.has(to)) board.set(right, ports.get(to)!);
    for (const [index, [net, a, b]] of rows.entries())
      wires.push({
        from,
        to,
        net,
        a: left + "." + a,
        b: right + "." + b,
        ok: ok && !open.includes(index + 1),
      });
    return key;
  }
  const g = ["GND", "GND", "GND"];
  const supply = connect("BAT", "INPUT", "P1", "V2", [
    ["PACK", "POS", "IN+"],
    ["GND", "NEG", "GND"],
  ]);
  const stop = connect("STOP", "EN", "E1", "V2", [
    ["STOP_OUT", "COM", "LOOP+"],
    ["STOP_RETURN", "NC", "LOOP-"],
  ]);
  const logic = [
    supply,
    connect("LOGIC", "VIN", "V2", "V1", [["LOGIC_IN", "LOGIC+", "IN+"], g]),
    connect("VOUT", "CIN", "V1", "A1", [["PI_SUPPLY", "USB-C", "USB-C"]]),
  ];
  connect("CSI", "CAM", "A1", "CAM1", [["CSI_RIBBON", "CAM0", "FFC"]]);
  connect("IO", "ECHO", "A1", "U1", [
    ["3V3", "1", "VCC"],
    ["GND", "6", "GND"],
    ["TRIG", "16", "TRIG"],
    ["ECHO_3V3", "18", "ECHO"],
  ]);
  const i2c = [
    ["3V3", "1", "VCC"],
    ["GND", "6", "GND"],
    ["SDA", "3", "SDA"],
    ["SCL", "5", "SCL"],
  ];
  connect("I2C", "IMU", "A1", "B1", i2c);
  const bus = connect("USB", "DATA", "A1", "B2", [
    ["USB_DATA", "USB-A", "USB"],
  ]);
  const pwm = connect("PWM", "PWI", "A1", "B3", i2c);
  const aux = connect("AUX", "GPW", "V2", "B3", [["GRIP_5V", "AUX+", "V+"], g]);
  const channels: {
    id: number;
    ref: string;
    label: string;
    path: string[];
    index: number;
    open: string[];
    signal: string;
    rail: string;
  }[] = [];
  const motor = (id: number) => "M" + String(id).padStart(2, "0");
  function joint(id: number, path: string[], signal: string, rail: string) {
    const ref = motor(id),
      index = ports.get(ref) ?? -1;
    const label = d.items[index]?.name ?? ref + " missing";
    const open = path.filter((k) => !bundles.get(k));
    if (!d.items.some((p) => p.hinge?.id === id)) open.push("joint " + id);
    channels.push({ id, ref, label, path, index, open, signal, rail });
  }
  for (const [branch, start, n] of [
    ["LL", 1, 6],
    ["RL", 7, 6],
    ["LA", 13, 3],
    ["RA", 16, 3],
  ] as const) {
    const path = [...logic, stop, bus];
    for (let i = start; i < start + n; i++) {
      const m = motor(i),
        prev = motor(i - 1),
        first = i === start;
      path.push(
        connect(first ? "S" + branch : prev, m, first ? "B2" : prev, m, [
          ["TTL_DATA", "DATA", "DATA"],
          g,
        ]),
        connect(first ? branch : prev + "P", m + "P", first ? "V2" : prev, m, [
          ["SERVO_" + branch, first ? branch + "+" : "V+", "V+"],
          g,
        ]),
      );
      joint(i, [...path], "TTL · ID " + i, "SERVO_" + branch);
    }
  }
  for (const i of [19, 20]) {
    const output = "PWM" + (i - 19);
    const finger = connect(i === 19 ? "GL" : "GR", motor(i), "B3", motor(i), [
      [output, output, "SIG"],
      ["GRIP_5V", "V+", "V+"],
      g,
    ]);
    joint(i, [...logic, stop, pwm, aux, finger], output, "GRIP_5V");
  }
  return { board, wires, channels, bundles };
}

export const hookupNotes = [
  "Concept harness • No physical outputs. Confirm controller variants, pin order, voltage levels and polarity against the hardware before assembly.",
  "A1 • Pi 5 header pins 1 (3V3), 6 (GND), 3 (SDA) and 5 (SCL). B1 and B3 share I²C. Check addresses, pull-ups and clock compatibility. Plan for a BNO055 breakout and PCA9685 with 3.3 V logic.",
  "U1 • Use a verified 3.3 V compatible range module. TRIG is GPIO23 (pin 16), ECHO GPIO24 (pin 18). Level conversion is required for a 5 V return.",
  "CAM1 • Use a compatible Pi 5 camera ribbon. USB and CSI lines represent complete shielded or keyed cables. V1 must support the Pi 5 USB-C power profile.",
  "B2 • One half-duplex TTL bus with unique addresses 1–18. Check fanout, return paths, cable length and terminators with the adapter vendor. Keep bus power separate from USB power. B3 • PWM0 and PWM1 use an independent regulated gripper rail.",
  "V2 • Required functions only. Protection, branch regulation, overcurrent devices, disconnects, supply capacity, conductors and stop circuit still require design and validation. Do not connect the raw pack to the drives. E1 represents a normally closed inhibit input. A real stop requires an independently verified hardware path.",
  "This is a connectivity test. It cannot verify current, torque, balance, collision clearance or safe motion.",
];

const controller = String.raw`"""Stride offline signal test. No serial, PWM or GPIO output."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--joint", type=int, choices=range(1, 21))
parser.add_argument("--angle", type=int, choices=range(-20, 21), default=10)
parser.add_argument("--stop", action="store_true")
parser.add_argument("--disconnect", help="Bundle to open, e.g. USB-DATA")
args = parser.parse_args()
channels = json.loads(Path(__file__).with_name("channels.json").read_text())
for c in channels:
    if args.joint and c["id"] != args.joint:
        continue
    blocked = c["open"].copy()
    if args.stop:
        blocked.append("stop")
    if args.disconnect in c["path"]:
        blocked.append(args.disconnect)
    if blocked:
        print(c["ref"], "INHIBITED", ", ".join(blocked))
    else:
        print(c["ref"], c["rail"], c["signal"], args.angle, "degrees (simulated)")
`;

export function strideFiles(d: ModelDesign) {
  const { board, wires, channels } = strideCircuit(d);
  const escape = (s: string) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const nets = new Map<string, Set<string>>();
  for (const { net, a, b, ok } of wires) {
    if (!ok) continue;
    const pins = nets.get(net) ?? new Set<string>();
    pins.add(a).add(b);
    nets.set(net, pins);
  }
  const components = Array.from(
    board,
    ([ref, i]) =>
      `<comp ref="${ref}"><value>${escape(d.items[i].name)}</value></comp>`,
  ).join("\n");
  const netlist = Array.from(
    nets,
    ([name, pins], i) =>
      `<net code="${i + 1}" name="${name}">${Array.from(pins, (pin) => {
        const [ref, n] = pin.split(".");
        return `<node ref="${ref}" pin="${n}"/>`;
      }).join("")}</net>`,
  ).join("\n");
  return {
    "controller.py": controller,
    "channels.json": JSON.stringify(channels, null, 2),
    "wiring.csv": [
      "From,To,Net,Bundle,Status",
      ...wires.map((w) =>
        [w.a, w.b, w.net, w.from + "-" + w.to, w.ok ? "linked" : "open"].join(
          ",",
        ),
      ),
    ].join("\r\n"),
    "logical-netlist.xml": `<?xml version="1.0" encoding="UTF-8"?>\n<export version="D"><components>${components}</components>\n<nets>${netlist}</nets></export>`,
    "README.txt": [
      "Stride | Electrical review",
      "",
      ...hookupNotes,
      "The CSV lists each conductor or complete keyed cable by model bundle. GND names a shared reference. Repeated GND entries can share a conductor in a 3-wire lead. Logical XML uses KiCad-style component and net records for review. No footprints or PCB layout are assigned.",
      "Offline check with Python 3",
      "python3 controller.py --joint 13 --angle 15",
      "python3 controller.py --stop",
      "python3 controller.py --disconnect USB-DATA",
      "https://www.raspberrypi.com/documentation/computers/raspberry-pi.html",
      "https://learn.adafruit.com/16-channel-pwm-servo-driver/pinouts",
      "https://www.waveshare.com/wiki/ST3215_Servo",
    ].join("\n\n"),
  };
}
