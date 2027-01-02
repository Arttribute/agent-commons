import * as T from "three";
import { harness, shell } from "./model-harness";
import type { Wire } from "../../lib/code-lab/project";
import { makeObject, disposeObject } from "./model-objects";
import type { Model3D } from "../../lib/code-lab/model";

export async function modelFile(scene: T.Group, format: "stl" | "glb") {
  const copy = scene.clone();
  if (new T.Box3().setFromObject(copy).isEmpty())
    throw Error("No geometry to export.");
  if (format === "stl") {
    // Rotate Y-up geometry to slicer Z-up, preserving millimeters.
    copy.rotation.x = Math.PI / 2;
    copy.position.z = -new T.Box3().setFromObject(copy, true).min.z;
    copy.updateMatrixWorld(true);
    const { STLExporter } = await import(
      "three/examples/jsm/exporters/STLExporter.js"
    );
    const data = new STLExporter().parse(copy, { binary: true });
    return new Blob([data.buffer as ArrayBuffer], { type: "model/stl" });
  }
  copy.scale.setScalar(0.001);
  copy.updateMatrixWorld(true);
  const { GLTFExporter } = await import(
    "three/examples/jsm/exporters/GLTFExporter.js"
  );
  const glb = await new GLTFExporter().parseAsync(copy, { binary: true });
  return new Blob([glb as ArrayBuffer], { type: "model/gltf-binary" });
}
function buildGroup(model: Model3D) {
  const group = new T.Group();
  const parts = model.items.map(makeObject);
  parts.forEach((node) =>
    (node.part.parent ? parts[node.part.parent - 1].body : group).add(
      node.root,
    ),
  );
  return group;
}

// A single frame for the Library. Release GPU resources immediately so a page
// of previews never retains a WebGL context for every model.
export function modelThumbnail(model: Model3D) {
  if (!model.items.length) return;
  const renderer = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  const group = buildGroup(model);
  try {
    const bounds = new T.Box3().setFromObject(group, true);
    if (bounds.isEmpty()) return;
    const size = bounds.getSize(new T.Vector3());
    const radius = Math.max(0.01, size.length() / 2);
    group.position.sub(bounds.getCenter(new T.Vector3()));
    const camera = new T.OrthographicCamera(
      -radius * 1.32,
      radius * 1.32,
      radius * 0.88,
      -radius * 0.88,
      0.001,
      radius * 10,
    );
    camera.position.set(0.6, 0.72, 1.35).multiplyScalar(radius * 3);
    camera.lookAt(0, 0, 0);
    const scene = new T.Scene();
    const light = new T.DirectionalLight(0xfff5de, 2.3);
    light.position.set(-2, 4, 3);
    const side = new T.DirectionalLight(0xc6e4ff, 1.8);
    side.position.set(3, 2, -2);
    scene.add(
      group,
      light,
      side,
      new T.HemisphereLight(0xffffff, 0xdbedff, 1.8),
    );
    renderer.setSize(720, 480, false);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  } finally {
    disposeObject(group);
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

export async function exportModel(model: Model3D, format: "stl" | "glb") {
  const group = buildGroup(model);
  try {
    return await modelFile(group, format);
  } finally {
    disposeObject(group);
  }
}

export async function assemblyFiles(
  model: Model3D,
  write: (name: string, file: Blob) => void,
  wires?: Wire[],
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
    if (wires?.length && model.items.some((p) => p.contacts?.length)) {
      group.updateMatrixWorld(true);
      const leads = harness(model, parts, wires);
      group.add(leads.group);
      leads.update(-1);
      parts.forEach((node) => shell(node, true, false, true));
      write("model/internal-connections.glb", await modelFile(group, "glb"));
    }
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
