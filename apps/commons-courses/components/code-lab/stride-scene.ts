import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { disposeObject, makeObject } from "./model-objects";
import { articulate } from "./model-inspection";
import {
  cameraTilt,
  fieldOfView,
  football,
  frameHeight,
  frameWidth,
  goalZ,
  locateBall,
  radius,
} from "./stride-field";
import type { Model3D } from "../../lib/code-lab/model";

function trainingPitch(scene: T.Scene) {
  const paint = (
    geo: T.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
  ) => {
    const m = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({ color, roughness: 0.8 }),
    );
    scene.add(m);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    return m;
  };
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
  ) {
    return paint(new T.BoxGeometry(w, h, d), color, x, y, z);
  }
  scene.background = new T.Color(0xe6f1fa);
  scene.fog = new T.FogExp2(0xe6f1fa, 0.00016);
  const chalk = 0xf4ffec;
  box(0, -35, 760, 18000, 64, 17000, 0xc4ccbf);
  for (let i = 0; i < 12; i++)
    box(0, -8, -535 + i * 250, 1800, 16, 250, i % 2 ? 0x5eab8d : 0x56a487);
  for (const x of [-1, 1]) {
    box(x * 880, 1, 840, 10, 2, 2980, chalk);
    box(x * 913, 58, 840, 26, 116, 3000, 0x164553);
    box(x * 914, 117, 840, 36, 5, 3000, 0x86ded2);
    box(x * 530, 1, 1760, 10, 2, 440, chalk);
    box(x * 370, 180, goalZ, 20, 360, 20, chalk);
    box(x * 370, 12, goalZ + 125, 20, 24, 250, chalk);
    box(x * 370, 180, goalZ + 250, 12, 360, 12, chalk);
    for (let i = 0; i < 17; i++) {
      const z = i * 304 - 1410;
      const h = 690 + 300 * Math.sin(i * 5 + x);
      box(x * 2600, h / 2, z, 100, h, 310, 0x9ab9ad);
      if (i % 3 === 0) {
        box(x * 2050, 275, z, 45, 550, 45, 0x956654);
        paint(
          new T.IcosahedronGeometry(360, 1),
          i % 2 ? 0x568677 : 0x458475,
          x * 2050,
          h,
          z,
        );
      }
    }
  }
  box(0, 1, 1540, 1070, 2, 10, chalk);
  box(0, 1, goalZ, 1780, 2, 10, chalk);
  box(0, 370, goalZ, 760, 20, 20, chalk);
  box(0, 360, goalZ + 250, 740, 12, 12, chalk);
  for (let i = -9; i <= 9; i++) box(i * 40, 180, goalZ + 245, 3, 360, 4, chalk);
  for (let i = 1; i < 9; i++) box(0, i * 40, goalZ + 244, 740, 3, 4, chalk);
  const ring = paint(new T.RingGeometry(324, 335, 88), chalk, 0, 2, 660);
  ring.rotation.x = -Math.PI / 2;
  box(0, 1, 660, 1770, 2, 10, chalk);
  const ball = paint(
    new T.SphereGeometry(radius, 40, 26),
    0xff5414,
    0,
    radius,
    0,
  );
  // Use a saturated marker finish to distinguish the ball from the grass.
  ball.material.emissive.set(0x932600);
  ball.castShadow = true;
  // Contrast patches at the vertices of an icosahedron.
  const pattern = new T.IcosahedronGeometry(1),
    points = pattern.getAttribute("position");
  const seen = new Set<string>();
  for (let i = 0; i < points.count; i++) {
    const n = new T.Vector3().fromBufferAttribute(points, i),
      key = n.toArray().join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    const patch = paint(new T.CircleGeometry(14, 5), 0x322737, 0, 0, 0);
    patch.position.copy(n).multiplyScalar(radius + 0.2);
    patch.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), n);
    ball.add(patch);
  }
  pattern.dispose();
  const barrier = box(0, 365, 492, 1080, 730, 40, 0x224059);
  barrier.castShadow = true;
  return { ball, barrier };
}

export type FieldOptions = {
  obstacle: boolean;
  camera: boolean;
  view: "Follow" | "Side" | "Orbit";
  x: number;
  z: number;
  running: boolean;
  slow: boolean;
  pace: number;
};
export function training(
  canvas: HTMLCanvasElement,
  video: HTMLCanvasElement,
  model: Model3D,
  opts: FieldOptions,
  report: (summary: string, done: boolean) => void,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(),
    body = new T.Group();
  const { ball, barrier } = trainingPitch(scene);
  const sun = new T.DirectionalLight(0xffedd2, 2.15);
  sun.position.set(-1420, 2700, 2100);
  sun.target.position.set(0, 0, 850);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    near: 100,
    far: 5700,
    left: -1560,
    right: 1560,
    top: 1560,
    bottom: -1560,
  });
  sun.shadow.mapSize.setScalar(1024);
  sun.shadow.normalBias = 1;
  scene.add(
    body,
    sun,
    sun.target,
    new T.HemisphereLight(0xf6fdff, 0x97b8b5, 1.85),
  );
  const parts = model.items.map((p) => makeObject(p));
  parts.forEach((n) =>
    (n.part.parent ? parts[n.part.parent - 1].body : body).add(n.root),
  );
  const locate = (id: string) =>
    parts.find((n) => n.part.contacts?.some((c) => c.id === id))!.body;
  const optic = locate("CAM"),
    sonar = locate("ECHO");
  const camera = new T.PerspectiveCamera(37, 1, 5, 15000);
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 310;
  controls.maxDistance = 6050;
  controls.maxPolarAngle = Math.PI * 0.49;
  const sensor = new T.PerspectiveCamera(
    fieldOfView,
    frameWidth / frameHeight,
    10,
    4300,
  );
  const view = new T.WebGLRenderTarget(frameWidth, frameHeight, {
    colorSpace: T.SRGBColorSpace,
  });
  const pixels = new Uint8Array(frameWidth * frameHeight * 4);
  const ctx = video.getContext("2d")!,
    image = ctx.createImageData(frameWidth, frameHeight);
  const ray = new T.Raycaster();
  let game = football(model, opts.x, opts.z);
  let found: ReturnType<typeof locateBall>,
    range = Infinity;
  const pos = new T.Vector3();
  function sample() {
    found = undefined;
    range = Infinity;
    if (barrier.visible) {
      ray.set(
        sonar.getWorldPosition(pos),
        sonar.getWorldDirection(new T.Vector3()),
      );
      range = ray.intersectObject(barrier)[0]?.distance ?? Infinity;
    }
    if (!opts.camera) {
      ctx.clearRect(0, 0, frameWidth, frameHeight);
      return;
    }
    optic.getWorldPosition(sensor.position);
    sensor.position.addScaledVector(
      optic.getWorldDirection(new T.Vector3()),
      20,
    );
    sensor.rotation.set(-cameraTilt, Math.PI, 0, "YXZ");
    sensor.quaternion.premultiply(optic.getWorldQuaternion(new T.Quaternion()));
    renderer.setRenderTarget(view);
    renderer.render(scene, sensor);
    renderer.readRenderTargetPixels(
      view,
      0,
      0,
      frameWidth,
      frameHeight,
      pixels,
    );
    renderer.setRenderTarget(null);
    found = locateBall(pixels, sensor.position);
    if (found) {
      // Back-project the observed centroid through the current mount,
      // including rotations introduced by the designer or a parent joint.
      ray.setFromCamera(
        new T.Vector2(
          (2 * found.u) / frameWidth - 1,
          1 - (2 * found.v) / frameHeight,
        ),
        sensor,
      );
      const point = ray.ray.intersectPlane(
        new T.Plane(new T.Vector3(0, 1, 0), -radius),
        pos,
      );
      found = point ? { ...found, x: point.x, z: point.z } : undefined;
    }
    for (let i = 0; i < frameHeight; i++) {
      const row = frameWidth * 4;
      image.data.set(
        pixels.subarray(i * row, (i + 1) * row),
        (frameHeight - 1 - i) * row,
      );
    }
    ctx.putImageData(image, 0, 0);
    if (found) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(found.u, found.v, 11, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  function place() {
    const { s } = game;
    body.position.copy(s.body);
    articulate(parts, s.angles, 0, true);
    ball.position.copy(s.ball);
    barrier.visible = opts.obstacle;
    scene.updateMatrixWorld(true);
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  let dirty = true,
    frame = 0,
    last = 0,
    next = 0;
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  controls.addEventListener("change", () => {
    dirty = true;
  });
  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const dt = last
      ? Math.min(0.08, (now - last) / 1000) * (opts.slow ? 0.33 : 1)
      : 0;
    last = now;
    if (!opts.running && !dirty) return;
    const { s } = game;
    if (now >= next || (dirty && !opts.running)) {
      sample();
      next = now + 84;
      const status =
        s.done || s.contact
          ? s.phase
          : !opts.camera
            ? "Camera off"
            : opts.obstacle && range < 500
              ? "Obstacle · holding"
              : !found
                ? "Searching"
                : opts.running
                  ? s.phase
                  : "Ball detected";
      const distance = found
        ? Math.round(Math.hypot(found.x - s.body.x, found.z - s.body.z)) + " mm"
        : "—";
      const speed = (s.peak / 1000).toFixed(2) + " m/s peak";
      report(
        [
          status,
          s.steps + (s.steps === 1 ? " step" : " steps"),
          s.contact ? speed : "Ball " + distance,
          "Range " +
            (Number.isFinite(range) ? Math.round(range) + " mm" : "clear"),
        ].join(" · "),
        s.done,
      );
    }
    if (opts.running && !s.done) {
      game.advance(dt, found, range, opts.pace);
      place();
      ball.rotation.x += (s.velocity.z * dt) / radius;
      ball.rotation.z -= (s.velocity.x * dt) / radius;
      if (s.done) next = 0;
    }
    controls.enabled = opts.view === "Orbit";
    if (!controls.enabled) {
      const side = opts.view === "Side",
        travel = clampLead(s.ball.z - s.body.z),
        z = side ? 945 : s.body.z + 295 + travel;
      const span = side
        ? Math.max(1230, 2610 / camera.aspect)
        : Math.max(1100 + travel * 1.25, (1450 + travel * 2.2) / camera.aspect);
      controls.target.set(side ? 0 : s.body.x * 0.35, 245, z);
      camera.position
        .set(1, side ? 0.32 : 0.59, side ? 0 : 0.58)
        .normalize()
        .multiplyScalar(span * 1.52)
        .add(controls.target);
    }
    controls.update();
    renderer.render(scene, camera);
    dirty = false;
  }
  function clampLead(z: number) {
    return Math.max(0, Math.min(450, (z - 925) * 0.8));
  }
  place();
  resize();
  frame = requestAnimationFrame(draw);
  return {
    refresh() {
      place();
      dirty = true;
      next = 0;
    },
    restart() {
      game = football(model, opts.x, opts.z);
      ball.rotation.set(0, 0, 0);
      place();
      dirty = true;
      next = 0;
      last = 0;
    },
    dispose() {
      cancelAnimationFrame(frame);
      ro.disconnect();
      controls.dispose();
      view.dispose();
      disposeObject(scene);
      renderer.dispose();
    },
  };
}
