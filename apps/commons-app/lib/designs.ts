import {
  designSchema,
  type Design,
} from "../../commons-api/src/media/design-format.ts";
export * from "../../commons-api/src/media/design-format.ts";

export function readDesign(text?: string): Design | undefined {
  if (!text || text.length > 50000) return;
  try {
    const parsed = designSchema.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
  } catch {
    /* Non-design JSON opens in the regular source viewer. */
  }
}

export const formatLabels: Record<string, string> = {
  ino: "Arduino source · INO",
  py: "MicroPython source · PY",
  png: "Image · PNG",
  drawio: "Editable diagram · draw.io",
  stl: "Print mesh · STL",
  glb: "Color model · GLB",
  "3mf": "Color assembly · 3MF",
  zip: "Robot build pack · ZIP",
  json: "Editable design · JSON",
  net: "KiCad netlist · NET",
  csv: "Parts list · CSV",
  svg: "Vector drawing · SVG",
  dxf: "AutoCAD drawing · DXF",
};

export async function saveDesign(design: Design, fileId?: string) {
  const parsed = designSchema.safeParse(design);
  if (!parsed.success) throw Error(parsed.error.issues[0].message);
  const result = await fetch("/api/canvas/designs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ design: parsed.data, fileId }),
  });
  const data = await result.json().catch(() => null);
  const id = data?.data?.fileId ?? data?.fileId;
  if (!result.ok || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
    throw Error(
      typeof data?.message === "string"
        ? data.message
        : "This design couldn’t be saved. Try again.",
    );
  return id;
}
