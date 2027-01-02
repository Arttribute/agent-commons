import type { ModelDesign } from "./designs.ts";
import { worldMatrix } from "../../commons-courses/lib/code-lab/assembly.ts";
import { material } from "../../commons-courses/components/code-lab/model-print.ts";

// A quick screening model. All dimensions in mm, forces in N, E in MPa.
export function beamCheck(
  length: number,
  width: number,
  depth: number,
  force: number,
  modulus: number,
) {
  if (
    ![length, width, depth, modulus].every(
      (n) => Number.isFinite(n) && n > 0,
    ) ||
    !Number.isFinite(force) ||
    force < 0
  )
    return;
  const inertia = (width * depth ** 3) / 12;
  return {
    deflection: (force * length ** 3) / (3 * modulus * inertia),
    stress: (force * length * depth) / (2 * inertia),
    moment: (force * length) / 1000,
  };
}

export const basis =
  "Concept dimensions only. Confirm the purchased parts, fasteners, load paths, wiring and tolerances with a qualified reviewer before fabrication or power.";
const kit = [
  [/ST3215$/, "ST3215 serial bus servo · 12 V"],
  [/MG90S$/, "MG90S micro servo"],
  [/^CAM\b/, "Camera Module 3 with compatible cable"],
  [/^U1\b/, "HC-SR04P · 3.3 V variant"],
  [/^E1\b/, "Latching stop input · 16 mm"],
  [/^A1\b/, "Raspberry Pi 5 · 4 GB"],
  [/^B1\b/, "BNO055 orientation board"],
  [/^B2\b/, "USB serial bus adapter"],
  [/^B3\b/, "PWM board for grippers"],
  [/^V1\b/, "5 V, 5 A logic supply · verify USB-C input"],
  [/^V2\b/, "Protected distribution · design required"],
  [/^P1\b/, "3S 2200 mAh battery envelope"],
] as const;
export function inventory(d: ModelDesign) {
  const groups = new Map<string, number[]>();
  d.items.forEach((p, i) => {
    if (material(p) !== "Hardware") return;
    const label =
      d.rig === "stride-v1"
        ? kit.find(([test]) => test.test(p.name))?.[1]
        : p.name;
    if (!label) return;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(i);
  });
  return Array.from(groups, ([name, parts]) => ({ name, parts }));
}
export function steps(d: ModelDesign) {
  const find = (re: RegExp) => d.items.findIndex((p) => re.test(p.name));
  const general = [
    {
      title: "Check the footprint",
      detail:
        "Compare the assembly to everyday objects in Real scale. Confirm dimensions and clearances in millimetres.",
      index: 0,
    },
    {
      title: "Prepare parts",
      detail:
        "Check each material, print orientation, support and shrinkage in your slicer. Test one mating pair before committing the full set.",
      index: d.items.findIndex((p) => material(p) !== "Hardware"),
    },
  ];
  const robot = [
    {
      title: "Fit the frame",
      detail:
        "Dry-fit the pelvis to the open chassis. Verify rail spacing, cable access and the rear panel before fitting any boards.",
      index: find(/hollow chassis/),
    },
    {
      title: "Check leg alignment",
      detail:
        "Compare the hip, knee and ankle centres on both sides. Test one unloaded joint for interference and confirm horn splines, threads and screw depth.",
      index: find(/Left knee ST3215/),
    },
    {
      title: "Check reach",
      detail:
        "Match the shoulder hubs to their cradles. Check the elbow, wrist and thumb stops by hand with power disconnected. Allow slack at each bend.",
      index: find(/Left shoulder ST3215/),
    },
    {
      title: "Plan internal mounts",
      detail:
        "Use Inside to trace logic and servo routes. Fit an insulated electronics tray and verify mounting holes, airflow and connector clearance against the actual boards.",
      index: find(/Raspberry Pi/),
    },
    {
      title: "Check sight lines",
      detail:
        "Align the visor openings with the camera and range sensor. Check cable bends and leave access for removal.",
      index: find(/sensor visor/),
    },
    {
      title: "Review before power",
      detail:
        "Resolve power distribution, protection, stop behaviour and thermal limits. Poses show joint geometry only. Support the frame for bench trials and keep people clear.",
      index: find(/stop input/),
    },
  ];
  const other = [
    {
      title: "Check attachments",
      detail:
        "Use Explode and Section to inspect interfaces. Verify holes, moving clearances and fastener access before joining parts.",
      index: d.items.findIndex((p) => !!p.parent),
    },
    {
      title: "Review the assembly",
      detail: basis,
      index: d.items.findIndex(
        (p) => p.layer === "cover" || p.layer === "equipment",
      ),
    },
  ];
  return [...general, ...(d.rig === "stride-v1" ? robot : other)]
    .filter(
      (s, i) =>
        s.index >= 0 || (d.rig !== "stride-v1" && i === general.length + 1),
    )
    .map((s) => ({ ...s, index: Math.max(0, s.index) }));
}
export const reviewNotes =
  "Check each shell and interface in your CAD tool. Verify wall thickness, holes, threads, fits, supports and material choice. Multi-solid parts may require a boolean union or separation in the slicer. Plate files contain geometry in millimetres. Choose your own slicer and printer settings.";
export const strideNotes =
  "Reference hardware only. Measure servo brackets and horns before specifying fasteners. The suggested M3 × 8 horn screws are unverified. Separate the servo and logic supplies. Resolve peak current, regulation, fusing, battery management and an independent power cut-off with a qualified engineer. The stop input alone cannot interrupt motor power. No validated wiring diagram, controller firmware, balance model or walking test is included.";
export function schedule(d: ModelDesign) {
  const rows = (table: (number | string | undefined)[][]) =>
    table
      .map((row) =>
        row
          .map((value) => {
            if (typeof value === "number") return String(+value.toFixed(4));
            const s = value ?? "";
            return (
              '"' +
              (/^\s*[=+\-@]/.test(s) ? "'" : "") +
              s.replaceAll('"', '""') +
              '"'
            );
          })
          .join(","),
      )
      .join("\r\n");
  const ports = new Map<string, string>();
  const placement = rows([
    [
      "Part",
      "Name",
      "Parent",
      "Category",
      "Material proposal",
      "Width mm",
      "Height mm",
      "Depth mm",
      "World X mm",
      "World Y mm",
      "World Z mm",
      "Joint",
      "Axis",
      "Color",
    ],
    ...d.items.map((p, i) => {
      p.contacts?.forEach((c) => ports.set(c.id, i + 1 + " " + p.name));
      return [
        i + 1,
        p.name,
        p.parent,
        p.layer,
        material(p),
        ...p.size,
        ...worldMatrix(d, i).elements.slice(12, 15),
        p.hinge?.id,
        p.hinge?.axis,
        p.color,
      ];
    }),
  ]);
  const connections = rows([
    ["From", "Port", "To", "Port", "Guide color"],
    ...(d.links ?? []).map((w) => [
      ports.get(w.from) ?? "Unmapped",
      w.from,
      ports.get(w.to) ?? "Unmapped",
      w.to,
      w.color,
    ]),
  ]);
  const components = rows([
    ["Component", "Quantity", "Part references"],
    ...inventory(d).map((r) => [
      r.name,
      r.parts.length,
      r.parts.map((i) => i + 1).join(" "),
    ]),
  ]);
  return { placement, connections, components };
}
