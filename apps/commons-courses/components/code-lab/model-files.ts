import * as T from "three";
import { makeObject, disposeObject } from "./model-objects";
import type { Model3D } from "@/lib/code-lab/model";

export async function modelFile(scene: T.Group, format: "stl" | "glb") {
  const copy = scene.clone();
  if (new T.Box3().setFromObject(copy).isEmpty())
    throw Error("No geometry to export.");
  if (format === "stl") {
    // Rotate Y-up geometry to slicer Z-up, preserving millimeters.
    copy.rotation.x = Math.PI / 2;
    copy.position.z = -new T.Box3().setFromObject(copy, true).min.z;
    copy.updateMatrixWorld(true);
    const { STLExporter } =
      await import("three/examples/jsm/exporters/STLExporter.js");
    const data = new STLExporter().parse(copy, { binary: true });
    return new Blob([data.buffer as ArrayBuffer], { type: "model/stl" });
  }
  copy.scale.setScalar(0.001);
  copy.updateMatrixWorld(true);
  const { GLTFExporter } =
    await import("three/examples/jsm/exporters/GLTFExporter.js");
  const glb = await new GLTFExporter().parseAsync(copy, { binary: true });
  return new Blob([glb as ArrayBuffer], { type: "model/gltf-binary" });
}
export async function assemblyFiles(
  model: Model3D,
  write: (name: string, file: Blob) => void,
) {
  const group = new T.Group();
  const parts = model.items.map(makeObject);
  parts.forEach((node) =>
    (node.part.parent ? parts[node.part.parent - 1].body : group).add(
      node.root,
    ),
  );
  try {
    write("model/assembly.glb", await modelFile(group, "glb"));
    write("model/assembly-mm.stl", await modelFile(group, "stl"));
    for (const [i, node] of parts.entries()) {
      if (node.part.opened) continue;
      const separate = makeObject({
        ...node.part,
        parent: undefined,
        position: [0, 0, 0],
      });
      const name = i + 1 + "-" + node.part.name.replace(/[^\w-]+/g, "-");
      const piece = new T.Group();
      piece.add(separate.root);
      try {
        write("model/parts/" + name + ".stl", await modelFile(piece, "stl"));
      } finally {
        disposeObject(piece);
      }
      if (i % 10 === 9) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    disposeObject(group);
  }
}
