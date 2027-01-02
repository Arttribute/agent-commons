"use client";

import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { colors } from "../../../commons-courses/lib/code-lab/project";
import {
  position,
  wireColor,
} from "../../../commons-courses/lib/code-lab/wiring";
import {
  sockets,
  route,
  pathFor,
  boardCenter,
} from "../../../commons-courses/components/code-lab/geometry";
import {
  HardwareDefs,
  PartArt,
  BoardArt,
} from "../../../commons-courses/components/code-lab/hardware";
import { bom, netlist, circuitProject } from "@/lib/circuit-design";
import { dxf, vectorDrawing } from "@/lib/drawing";
import { drawio } from "@/lib/sketch-design";
import {
  designSchema,
  designName,
  exportFormats,
  type CircuitDesign,
  type Design,
} from "@/lib/designs";

function circuitVector(design: CircuitDesign) {
  const p = circuitProject(design),
    origin = p.boardAt ?? boardCenter,
    ends = sockets(p);
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;left:-5000px;top:0;visibility:hidden;pointer-events:none";
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="-100 -150 920 860"
          width={920}
          height={860}
        >
          <title>{design.name}</title>
          <HardwareDefs />
          <g transform={`translate(${origin.x} ${origin.y})`}>
            <BoardArt board={p.board} schematic={false} />
          </g>
          {p.components.map((c, i) => {
            const pt = position(c, i);
            return (
              <g
                key={i}
                transform={`translate(${pt.x} ${pt.y}) rotate(${c.rotation ?? 0})`}
              >
                {c.kind === "servo" && design.model && (
                  <text
                    textAnchor="middle"
                    y="-45"
                    fontSize={12}
                    fill="#273346"
                  >
                    {design.model.items
                      .find((item) =>
                        item.contacts?.some((t) => t.id === i + ".SIG"),
                      )
                      ?.name.split(" · ")
                      .slice(0, 2)
                      .join(" · ")
                      .slice(0, 16)}
                  </text>
                )}
                <PartArt
                  kind={c.kind}
                  value={c.value}
                  ohms={design.components[i].ohms}
                />
              </g>
            );
          })}
          {p.wires.map((w, i) => (
            <g key={i}>
              <path
                stroke="#fff"
                strokeWidth={7}
                fill="none"
                d={pathFor(route(w, ends, p))}
              />
              <path
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                stroke={colors[wireColor(w)]}
                d={pathFor(route(w, ends, p))}
              />
            </g>
          ))}
          {[...ends].map(([id, s]) => (
            <circle key={id} cx={s.x} cy={s.y} r={3} fill="#374151">
              <title>{id}</title>
            </circle>
          ))}
        </svg>,
      ),
    );
    const svg = host.firstElementChild as SVGSVGElement;
    const box = svg.getBBox();
    // A Pico with a single LED should fill the same preview as a full breadboard.
    if (box.width && box.height) {
      const width = Math.ceil(box.width) + 48,
        height = Math.ceil(box.height) + 48;
      svg.setAttribute(
        "viewBox",
        [Math.floor(box.x) - 24, Math.floor(box.y) - 24, width, height].join(
          " ",
        ),
      );
      svg.setAttribute("width", String(width * 2));
      svg.setAttribute("height", String(height * 2));
    }
    return new XMLSerializer().serializeToString(svg);
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function exportBlob(input: Design, format: string) {
  const d = designSchema.parse(input);
  if (!exportFormats(d).includes(format))
    throw Error("Choose an available file type.");
  if (format === "json")
    return new Blob([JSON.stringify(d)], { type: "application/json" });
  if (d.kind === "sketch") {
    if (format === "drawio")
      return new Blob([drawio(d)], { type: "application/xml" });
    const { sketchFile } = await import(
      "../../../commons-courses/components/code-lab/sketch-art"
    );
    return sketchFile(d.sketch, format === "png" ? "png" : "svg");
  }
  if (
    d.kind === "firmware" ||
    (d.kind === "circuit" && (format === "ino" || format === "py"))
  )
    return new Blob([d.code ?? ""], { type: "text/plain;charset=utf-8" });
  if (d.kind === "model" && (format === "3mf" || format === "zip")) {
    const { modelPack } = await import("@/lib/model-pack");
    return modelPack(d, format);
  }
  if (format === "zip" && d.kind === "circuit" && d.model) {
    const { buildPack } = await import("@/lib/striker-pack");
    return buildPack(d, circuitVector(d));
  }
  const assembly =
    d.kind === "model" ? d : d.kind === "circuit" ? d.model : undefined;
  if (assembly && (format === "stl" || format === "glb")) {
    const { exportModel } = await import(
      "../../../commons-courses/components/code-lab/model-files"
    );
    return exportModel(assembly, format === "stl" ? "stl" : "glb");
  }
  if (d.kind === "model") throw Error("Choose STL or GLB for this model.");
  if (d.kind === "cad" && format === "dxf")
    return new Blob([dxf(d)], { type: "image/vnd.dxf" });
  if (d.kind === "circuit" && format === "csv")
    return new Blob([bom(d)], { type: "text/csv;charset=utf-8" });
  if (d.kind === "circuit" && format === "net")
    return new Blob([netlist(d)], { type: "text/plain;charset=utf-8" });
  return new Blob([d.kind === "cad" ? vectorDrawing(d) : circuitVector(d)], {
    type: "image/svg+xml",
  });
}

export async function downloadDesign(d: Design, format: string) {
  const blob = await exportBlob(d, format);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download =
    format === "json"
      ? designName(d)
      : designName(d).replace(/\.\w+\.json$/, "." + format);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
