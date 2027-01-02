import * as T from "three";
import { disposeObject, makeObject } from "./model-objects";
import type { FlightState, Frame } from "./flight-dynamics";
import type { Model3D } from "../../lib/code-lab/model";

export type FlightView = "Chase" | "Orbit" | "Overhead";
export function airfield(canvas: HTMLCanvasElement, model: Model3D, f: Frame) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(1.7, devicePixelRatio));
  const scene = new T.Scene();
  const soft = new T.Color(0xdcebf0);
  scene.fog = new T.FogExp2(soft, 0.0033);
  scene.background = soft;
  const sun = new T.DirectionalLight(0xffefd2, 2.4);
  sun.position.set(-6, 10, 4);
  const rim = new T.DirectionalLight(0xd9f3ff, 0.95);
  rim.position.set(-1, 2, -4);
  scene.add(sun, rim, new T.HemisphereLight(0xfcfcff, 0xabb8a8, 1.85));
  const camera = new T.PerspectiveCamera(42, 1, 0.01, 1800);
  const pivot = new T.Group(),
    body = new T.Group();
  scene.add(pivot);
  pivot.add(body);
  body.scale.setScalar(0.001);
  body.position.copy(f.cg).negate();
  const parts = model.items.map((p, i) =>
    f.remote.has(i) ? undefined : makeObject(p),
  );
  parts.forEach((node) => {
    if (!node) return;
    const parent = node.part.parent ? parts[node.part.parent - 1]?.body : body;
    parent?.add(node.root);
  });
  const span = Math.max(0.12, f.extent.x, f.extent.z, f.extent.y);
  let seed = 810;
  const rand = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  // Instanced scenery keeps the draw count low even on a phone.
  function instances(
    geometry: T.BufferGeometry,
    n: number,
    create: (
      i: number,
    ) => [number, number, number, number, number, number, number],
  ) {
    const mesh = new T.InstancedMesh(geometry, new T.MeshLambertMaterial(), n);
    const m = new T.Matrix4();
    for (let i = 0; i < n; i++) {
      const [x, y, z, a, b, c, color] = create(i);
      mesh.setMatrixAt(i, m.makeScale(a, b, c).setPosition(x, y, z));
      mesh.setColorAt(i, new T.Color(color));
    }
    scene.add(mesh);
    return mesh;
  }
  const boxes = new T.BoxGeometry();
  const meadow = instances(boxes, 1, () => [
    0, -0.15, 0, 2500, 0.2, 2500, 0x96ab76,
  ]);
  const strips = instances(boxes, 52, (i) => [
    (i - 26) * 39,
    -0.07,
    0,
    39,
    0.08,
    2200,
    [0x91ad77, 0x92a974, 0xa1b675, 0x829e6d][i % 4],
  ]);
  instances(boxes, 1, () => [0, -0.015, 0, 13, 0.025, 230, 0x59696c]);
  instances(boxes, 2, (i) => [
    (i ? 1 : -1) * 6,
    0.001,
    0,
    0.14,
    0.005,
    226,
    0xf3f1d9,
  ]);
  instances(boxes, 34, (i) => [
    0,
    0.002,
    i * 6.4 - 106,
    0.25,
    0.005,
    3.1,
    0xffffed,
  ]);
  instances(boxes, 10, (i) => [
    ((i % 5) - 2) * 1.75,
    0.003,
    i > 4 ? -111 : 111,
    1.2,
    0.006,
    5,
    0xfffbea,
  ]);
  const trees = instances(new T.ConeGeometry(0.5, 1, 9), 560, (i) => {
    const h = 2 + rand() * 10;
    return [
      (i % 2 ? 1 : -1) * (19 + rand() * 196),
      h * 0.48,
      rand() * 650 - 210,
      h * 0.49,
      h,
      h * 0.49,
      [0x48785a, 0x306251, 0x658454][i % 3],
    ];
  });
  const mountains = instances(new T.IcosahedronGeometry(0.5, 1), 88, (i) => {
    const r = 240 + rand() * 340,
      h = 70 + rand() * 180;
    return [
      Math.sin(i * 0.49) * r,
      -12,
      Math.cos(i * 0.49) * r,
      228,
      h,
      214,
      i % 2 ? 0x728e8b : 0x657f79,
    ];
  });
  const shadow = new T.Mesh(
    new T.CircleGeometry(0.5, 32),
    new T.MeshBasicMaterial({
      color: 0x192d31,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.scale.set(span, span * 0.62, 1);
  scene.add(shadow);
  const tail = new T.BufferGeometry();
  const trail = new Float32Array(360 * 3);
  tail.setAttribute("position", new T.BufferAttribute(trail, 3));
  const line = new T.Line(
    tail,
    new T.LineBasicMaterial({
      color: 0xfbf8de,
      opacity: 0.67,
      transparent: true,
    }),
  );
  line.frustumCulled = false;
  scene.add(line);
  let last = -1,
    count = 0;
  const centre = new T.Vector3(),
    aim = new T.Vector3(),
    Y = new T.Vector3(0, 1, 0);
  let azimuth = -0.65,
    altitude = 0.41,
    distance = 1;
  let drag: { x: number; y: number } | undefined;
  const press = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    azimuth -= (e.clientX - drag.x) * 0.01;
    altitude = T.MathUtils.clamp(
      altitude + (e.clientY - drag.y) * 0.008,
      -1.18,
      1.45,
    );
    drag = { x: e.clientX, y: e.clientY };
  };
  const release = () => {
    drag = undefined;
  };
  const zoom = (e: WheelEvent) => {
    e.preventDefault();
    distance = T.MathUtils.clamp(
      distance * Math.exp(e.deltaY * 0.001),
      0.52,
      3.5,
    );
  };
  canvas.addEventListener("pointerdown", press);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("lostpointercapture", release);
  canvas.addEventListener("wheel", zoom, { passive: false });
  let width = 0,
    height = 0;
  function draw(s: FlightState, view: FlightView) {
    if (width !== canvas.clientWidth || height !== canvas.clientHeight) {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      renderer.setSize(width, height, false);
      camera.aspect = Math.max(0.1, width / Math.max(1, height));
      camera.updateProjectionMatrix();
    }
    if (!width || !height) return;
    const u = s.pilot;
    const channels = [0, u.throttle, u.roll, u.pitch, u.yaw, u.flaps];
    for (const [i, node] of parts.entries()) {
      const h = node?.part.hinge;
      if (!node || !h) continue;
      const rotor = f.rotors.findIndex((b) => b.i === i);
      const gain = h.gain ?? 1;
      if (rotor >= 0) {
        const prev = node.joint.userData.t ?? 0;
        node.joint.rotation[h.axis] +=
          Math.max(0, s.time - prev) * s.motors[rotor] * gain * 32;
        node.joint.userData.t = s.time;
      } else if (h.effect === "slide")
        node.joint.position[h.axis] =
          node.rest[h.axis] + (channels[f.source[i]] ?? 0) * gain;
      else
        node.joint.rotation[h.axis] = T.MathUtils.degToRad(
          (channels[f.source[i]] ?? 0) * gain,
        );
    }
    pivot.position.copy(s.pos);
    pivot.quaternion.copy(s.orientation);
    if (last > s.time) {
      count = 0;
      last = -1;
    }
    if (s.time - last > 0.06) {
      last = s.time;
      trail.copyWithin(3, 0);
      s.pos.toArray(trail, 0);
      count = Math.min(count + 1, 360);
      tail.setDrawRange(0, count);
      tail.attributes.position.needsUpdate = true;
    }
    line.visible = view !== "Chase";
    shadow.position.set(s.pos.x, 0.01, s.pos.z);
    shadow.material.opacity = 0.42 / (1 + s.pos.y * 0.5);
    meadow.position.z = strips.position.z = mountains.position.z = s.pos.z;
    meadow.position.x = mountains.position.x = s.pos.x;
    centre.copy(s.pos);
    const yaw = new T.Euler().setFromQuaternion(s.orientation, "YXZ").y;
    const radius = span * distance * Math.max(1, 1 / camera.aspect);
    if (view === "Overhead") aim.set(0, 4.6, -0.001);
    else if (view === "Orbit")
      aim
        .set(
          Math.sin(azimuth) * Math.cos(altitude),
          Math.sin(altitude),
          Math.cos(azimuth) * Math.cos(altitude),
        )
        .multiplyScalar(2.5);
    else aim.set(0.24, 0.7, -2.45).applyAxisAngle(Y, yaw);
    camera.position.copy(centre).addScaledVector(aim, radius);
    camera.position.y = Math.max(0.12, camera.position.y);
    camera.lookAt(centre);
    renderer.render(scene, camera);
  }
  return {
    draw,
    dispose() {
      canvas.removeEventListener("pointerdown", press);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("lostpointercapture", release);
      canvas.removeEventListener("wheel", zoom);
      scene.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose();
      });
      disposeObject(scene);
      renderer.dispose();
    },
  };
}
