import { zipSync, strToU8 } from "fflate";
import type { ModelDesign } from "./designs.ts";
import { electronicsFiles } from "./module-library.ts";
import { strideFiles } from "./stride-circuit.ts";
import { assemblyFiles } from "../../commons-courses/components/code-lab/model-files";
import {
  geometry,
  material,
  plates,
} from "../../commons-courses/components/code-lab/model-print.ts";
import { threeMF, facetedStep } from "./fabrication.ts";
import {
  basis,
  steps,
  schedule,
  reviewNotes,
  strideNotes,
} from "./model-plan.ts";

export function singlePart(d: ModelDesign, index: number) {
  const p = geometry(d, index);
  if (!p.solids.length) throw Error("Choose a solid part.");
  return new Blob([facetedStep(p.solids, p.part.name)], { type: "model/step" });
}
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
export function printLayout(d: ModelDesign, width: number, colors: boolean) {
  const parts = d.items.flatMap((p, i) =>
    p.opened || material(p) === "Hardware" ? [] : [geometry(d, i)],
  );
  return plates(parts, width, colors);
}
export async function modelPack(
  d: ModelDesign,
  format: "3mf" | "zip",
  width = 256,
  colors = false,
) {
  if (format === "3mf") {
    const rows = d.items.flatMap((p, i) =>
      p.opened ? [] : [{ x: 0, y: 0, piece: geometry(d, i, true) }],
    );
    return new Blob([threeMF(rows, d.name) as Uint8Array<ArrayBuffer>], {
      type: "model/3mf",
    });
  }
  const queue: Record<string, Blob> = {};
  const files: Record<string, Uint8Array> = {};
  const notes = [
    d.name,
    "",
    basis,
    "",
    "Model files show the rest assembly. The GLB uses metres. Coordinates in placement.csv are Y up, measured at part centres in millimetres. STL and 3MF are Z up in millimetres. Print parts separately. Equipment models are fit references. Connections are logical guides only. Match the part numbers in placement.csv to the individual meshes.",
    "",
    reviewNotes,
    "",
  ];
  if (d.rig === "stride-v1" && format === "zip") {
    notes.push(
      strideNotes,
      "See circuit/README.txt for the wiring schedule and offline tests.",
      "",
    );
    for (const [path, text] of Object.entries(strideFiles(d)))
      files["circuit/" + path] = strToU8(text);
  }
  for (const [path, txt] of Object.entries(electronicsFiles(d)))
    if (txt) files["circuit/" + path] = strToU8(txt);
  notes.push(
    ...steps(d).map(
      ({ title, detail }, i) => i + 1 + ". " + title + "\n" + detail + "\n",
    ),
  );
  try {
    const layout = printLayout(d, width, colors);
    notes.push(
      "Print layout for a " +
        width +
        " mm cube. Includes a 5 mm spacing allowance.",
    );
    for (const [i, s] of layout.entries()) {
      const name = "Plate " + String(i + 1).padStart(2, "0") + " " + s.material;
      notes.push(
        name + " · parts " + s.rows.map((p) => p.piece.index + 1).join(", "),
      );
      files["plates/" + name + ".3mf"] = threeMF(s.rows, name, colors);
      await pause();
    }
  } catch (e) {
    if (
      !(
        e instanceof Error &&
        e.message.endsWith("exceeds the selected print volume.")
      )
    )
      throw e;
    notes.push(
      "Individual STLs only. " +
        e.message +
        " Try another orientation or a larger build volume.",
    );
  }
  await assemblyFiles(
    d,
    (path, blob) => {
      const match = path.match(/\/parts\/(\d+)-/);
      if (match && material(d.items[Number(match[1]) - 1]) === "Hardware")
        return;
      queue[path] = blob;
    },
    d.links,
  );
  for (const [path, blob] of Object.entries(queue))
    files[path] = new Uint8Array(await blob.arrayBuffer());
  for (const [name, data] of Object.entries(schedule(d)))
    files[name + ".csv"] = strToU8(data);
  files["README.txt"] = strToU8(notes.join("\n"));
  files["assembly.model.json"] = strToU8(JSON.stringify(d));
  await pause();
  return new Blob([zipSync(files, { level: 2 }) as Uint8Array<ArrayBuffer>], {
    type: "application/zip",
  });
}
