import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { disposeObject } from "./model-objects";
import { tunnelModel } from "./tunnel-model";
import { nx, ny, nz, nu, sliceSize, type Snapshot } from "./tunnel-grid";
import type { Model3D as ModelDesign } from "../../lib/code-lab/model";
export type Options = {
  lines: boolean;
  paused: boolean;
  field: "Velocity" | "Pressure" | "Vorticity";
  plane: "Vertical" | "Horizontal" | "Across";
  cut: number;
  visible: boolean;
};
export function renderVolume(
  canvas: HTMLCanvasElement,
  design: ModelDesign,
  angle: number,
  inlet: number,
  colors: number[][],
  options: Options,
  update: (status: string) => void,
  warn: (error: string) => void,
) {
  const scene = new T.Scene();
  const grid = tunnelModel(design, angle);
  scene.add(grid.root);
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x0e1d2b);
  const camera = new T.PerspectiveCamera(36, 2, 0.1, 460);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(35, 15.5, 23.5);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 13;
  controls.maxDistance = 146;
  const sun = new T.DirectionalLight(0xfff4de, 2);
  sun.position.set(1, 3, 2);
  const rim = new T.DirectionalLight(0x80d7ff, 1.5);
  rim.position.set(-2, 1, -1);
  scene.add(new T.HemisphereLight(0xffffff, 0xb7c5e2, 1.85), sun, rim);
  const box = new T.Box3Helper(
    new T.Box3(new T.Vector3(), new T.Vector3(nx - 1, ny - 1, nz - 1)),
    0x518696,
  );
  const floor = new T.GridHelper(nx, 21, 0x2a5061, 0x234053);
  floor.position.set(nx / 2, 0, nz / 2);
  floor.scale.z = nz / nx;
  scene.add(box, floor);
  const palette = colors.map(([r, g, b]) =>
    new T.Color().setRGB(r / 255, g / 255, b / 255, T.SRGBColorSpace),
  );
  // Keep voxel colors and vector traces in the same units as the 2D controls.
  const color = new T.Color();
  const velocity = new T.Vector3();
  function sample(field: Float32Array, x: number, y: number, z: number) {
    const i =
      (Math.floor(x) + nx * Math.floor(y) + sliceSize * Math.floor(z)) * 4;
    if (field[i + 3] === 0) return false;
    const X = x % 1,
      Y = y % 1,
      Z = z % 1;
    velocity.set(0, 0, 0);
    for (let k = 0; k < 8; k++) {
      const j = i + 4 * ((k & 1) + (k & 2 ? nx : 0) + (k & 4 ? sliceSize : 0));
      const weight =
        (k & 1 ? X : 1 - X) * (k & 2 ? Y : 1 - Y) * (k & 4 ? Z : 1 - Z);
      velocity.x += field[j] * weight;
      velocity.y += field[j + 1] * weight;
      velocity.z += field[j + 2] * weight;
    }
    let fraction = velocity.length() / (2 * inlet);
    if (options.field === "Pressure")
      fraction = 0.5 + (field[i + 3] - 1) / (6 * inlet * inlet);
    if (options.field === "Vorticity") {
      const d = (axis: number, component: number) =>
        (field[i + 4 * axis + component] - field[i - 4 * axis + component]) /
        (2 * inlet);
      fraction =
        Math.hypot(
          d(nx, 2) - d(sliceSize, 1),
          d(sliceSize, 0) - d(1, 2),
          d(1, 1) - d(nx, 0),
        ) / 0.55;
    }
    color.copy(palette[Math.min(255, Math.max(0, Math.round(fraction * 255)))]);
    return true;
  }
  const path = new T.BufferGeometry();
  const points = new T.BufferAttribute(
    new Float32Array(90 * 160 * 2 * 3),
    3,
  ).setUsage(T.DynamicDrawUsage);
  const tint = new T.BufferAttribute(
    new Float32Array(points.array.length),
    3,
  ).setUsage(T.DynamicDrawUsage);
  path.setAttribute("position", points);
  path.setAttribute("color", tint);
  path.setDrawRange(0, 0);
  const streaks = new T.LineSegments(
    path,
    new T.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    }),
  );
  streaks.frustumCulled = false;
  scene.add(streaks);
  const sheet = document.createElement("canvas");
  const ink = sheet.getContext("2d")!;
  const texture = new T.CanvasTexture(sheet);
  texture.colorSpace = T.SRGBColorSpace;
  texture.magFilter = T.LinearFilter;
  const section = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  scene.add(section);
  let last: Snapshot | undefined;
  function draw(flow: Snapshot) {
    last = flow;
    const { field } = flow;
    const { plane, cut, visible, lines } = options;
    streaks.visible = lines;
    section.visible = visible;
    let pos = 0;
    if (lines) {
      for (let iz = 0; iz < 10; iz++)
        for (let iy = 0; iy < 8; iy++) {
          let x = 1,
            y = 6.75 + 2.5 * iy,
            z = 5.5 + 4 * iz;
          for (let s = 0; s < 160; s++) {
            if (
              x < 1 ||
              y < 1 ||
              z < 1 ||
              x >= nx - 1 ||
              y >= ny - 1 ||
              z >= nz - 1 ||
              !sample(field, x, y, z) ||
              velocity.length() < inlet * 0.012
            )
              break;
            velocity.setLength(0.68);
            points.setXYZ(pos, x, y, z);
            tint.setXYZ(pos++, color.r, color.g, color.b);
            x += velocity.x;
            y += velocity.y;
            z += velocity.z;
            points.setXYZ(pos, x, y, z);
            tint.setXYZ(pos++, color.r, color.g, color.b);
          }
        }
      path.setDrawRange(0, pos);
      points.needsUpdate = true;
      tint.needsUpdate = true;
    }
    if (visible) {
      const across = plane === "Across",
        horizontal = plane === "Horizontal";
      const w = across ? nz : nx,
        h = horizontal ? nz : ny;
      const offset =
        1 + ((across ? nx - 3 : horizontal ? ny - 3 : nz - 3) * cut) / 100;
      if (sheet.width !== w || sheet.height !== h) {
        sheet.width = w;
        sheet.height = h;
        texture.dispose();
      }
      const image = ink.createImageData(w, h);
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          if (
            !sample(
              field,
              across ? offset : x,
              horizontal ? offset : h - 1 - y,
              across ? w - 1 - x : horizontal ? y : offset,
            )
          )
            continue;
          const i = (x + w * y) * 4;
          color.convertLinearToSRGB();
          image.data[i] = 255 * color.r;
          image.data[i + 1] = 255 * color.g;
          image.data[i + 2] = 255 * color.b;
          image.data[i + 3] = 255;
        }
      ink.putImageData(image, 0, 0);
      texture.needsUpdate = true;
      section.scale.set(w, h, 1);
      section.rotation.set(
        horizontal ? -Math.PI / 2 : 0,
        across ? Math.PI / 2 : 0,
        0,
      );
      section.position.set(
        across ? offset : (nx - 1) / 2,
        horizontal ? offset : (ny - 1) / 2,
        !horizontal && !across ? offset : (nz - 1) / 2,
      );
    }
    update(
      "Re " +
        Math.round((grid.chord * inlet) / nu) +
        " · " +
        grid.spacing.toFixed(1) +
        " mm cells · Step " +
        flow.iteration,
    );
  }
  let first = true;
  function size() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    if (first) {
      camera.position
        .set(-0.48, 0.53, 1)
        .normalize()
        .multiplyScalar(Math.max(78, 124 / camera.aspect))
        .add(controls.target);
      first = false;
    }
    controls.update();
    redraw();
  }
  const resize = new ResizeObserver(size);
  let disposed = false,
    frame = 0;
  let worker: Worker | undefined;
  let ready = false;
  function redraw() {
    if (!frame && !disposed)
      frame = requestAnimationFrame(() => {
        frame = 0;
        controls.update();
        renderer.render(scene, camera);
      });
  }
  function ask() {
    if (worker && ready && !document.hidden && !options.paused) {
      ready = false;
      worker.postMessage(null);
    }
  }
  function stop() {
    disposed = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
    document.removeEventListener("visibilitychange", ask);
    worker?.terminate();
    controls.dispose();
    texture.dispose();
    disposeObject(scene);
    renderer.dispose();
  }
  controls.addEventListener("change", redraw);
  document.addEventListener("visibilitychange", ask);
  resize.observe(canvas);
  size();
  try {
    worker = new Worker(new URL("./flow.worker.ts", import.meta.url));
    worker.onerror = () => {
      warn("The volume solver could not start. Switch to 2D flow or restart.");
      worker?.terminate();
    };
    worker.onmessage = ({ data }: { data: Snapshot & { error?: string } }) => {
      if (disposed) return;
      if (data.error) {
        warn(data.error);
        worker?.terminate();
        return;
      }
      draw(data);
      redraw();
      ready = true;
      ask();
    };
    worker.postMessage({ mask: grid.mask, inlet }, [grid.mask.buffer]);
  } catch (e) {
    stop();
    throw e;
  }
  return {
    stop,
    edit(next: Options) {
      options = next;
      if (last) draw(last);
      redraw();
      ask();
    },
  };
}
