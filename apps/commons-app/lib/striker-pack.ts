import { guide } from "./striker-guide.ts";
import { schedule, originalGeometry, templates } from "./striker-plans.ts";
import { vision } from "./striker-vision.ts";
import { dxf, vectorDrawing } from "./drawing.ts";
import type { CircuitDesign } from "./designs.ts";
import { assemblyFiles } from "../../commons-courses/components/code-lab/model-files";
import { zipSync, strToU8 } from "fflate";
import { netlist, bom } from "./circuit-design.ts";
export async function buildPack(d: CircuitDesign, drawing: string) {
  if (!d.model || !d.code) throw Error("Add the robot assembly and controller");
  const queue: Record<string, Blob> = {};
  await assemblyFiles(
    d.model,
    (name, file) => {
      queue[name] = file;
    },
    d.wires,
  );
  const { parts, wiring } = schedule(d);
  const reference = originalGeometry(d);
  const { sheets, list } = templates();
  const files: Record<string, Uint8Array> = {
    "README.md": strToU8(
      reference
        ? guide
        : "# Modified design\n\nThe saved geometry, code or wiring differs from Striker 1. The reference guide and stock drawings apply only to the original design. Compare placement.csv, connections.csv and the sketch against it. Recheck all dimensions, wiring, calibration, commands and clearances before any bench test.\n\n" +
            guide,
    ),
    "placement.csv": strToU8(parts),
    "connections.csv": strToU8(wiring),
    "reference/stock.csv": strToU8(list),
    "vision.py": strToU8(vision),
    "Striker/Striker.ino": strToU8(d.code),
    "wiring.svg": strToU8(drawing),
    "wiring.net": strToU8(netlist(d)),
    "electronics.csv": strToU8(bom(d)),
    "assembly.circuit.json": strToU8(JSON.stringify(d)),
  };
  for (const [name, sheet] of sheets) {
    files["reference/" + name + ".dxf"] = strToU8(dxf(sheet));
    files["reference/" + name + ".svg"] = strToU8(vectorDrawing(sheet));
  }
  for (const [path, file] of Object.entries(queue))
    files[path] = new Uint8Array(await file.arrayBuffer());
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], {
    type: "application/zip",
  });
}
