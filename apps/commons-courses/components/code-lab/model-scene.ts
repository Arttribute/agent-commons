import { jointGuard } from "./model-contact";
import { drivingRig, type Rig, type DriveSettings } from "./model-drive";
import { sectionOverlay, probeCut, type CutAxis } from "./model-section";
import { scaleSetting, type Setting } from "./model-setting";
import { appearance, articulate, type Inspection } from "./model-inspection";
import { harness } from "./model-harness";
import type { Wire } from "../../lib/code-lab/project";
import { modelFile, exportModel } from "./model-files";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type { Component } from "../../lib/code-lab/project";
import {
  signalLevel,
  type Model3D,
  type ModelItem,
  type Triple,
} from "../../lib/code-lab/model";
import { disposeObject, makeObject } from "./model-objects";

export type View = "Home" | "Top" | "Front" | "Right" | "Back";
export type Tool = "translate" | "rotate" | "scale";
export type SceneState = Inspection & {
  inspecting?: boolean;
  driver?: DriveSettings;
  disabledMotors?: ReadonlySet<number>;
  disabledJoints?: ReadonlySet<number>;
  onContact?: (label: string, targets: Map<number, number>) => void;
  telemetry?: (rig: Rig) => void;
  setting?: Setting;
  model: Model3D;
  selected: number;
  tool: Tool;
  snap: boolean;
  grid: boolean;
  locked: boolean;
  active: boolean;
  frozen: boolean;
  preview: boolean;
  components: Component[];
  values: number[];
  select: (i: number) => void;
  reviewed?: boolean;
  inside?: boolean;
  owner?: number;
  inspect?: (inside: boolean, section?: number, sectionAxis?: CutAxis) => void;
  sectionAxis?: CutAxis;
  reportCut?: (text: string) => void;
  point?: (index: number, at: Triple) => void;
  wires?: Wire[];
  trace?: Wire;
  section?: number;
  edit: (index: number, patch: Partial<ModelItem>) => void;
};
const rnd = (n: number) => Math.round(n * 100) / 100;
function triple(v: T.Vector3, min: number, max: number): Triple {
  return v.toArray().map((n) => T.MathUtils.clamp(rnd(n), min, max)) as Triple;
}
function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createScene(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  canvas.dataset.labModel = "true";
  const still = () => renderer.render(scene, drawingCamera());
  canvas.addEventListener("lab-still", still);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-70, 70, 70, -70, 0.1, 5000);
  const lens = new T.PerspectiveCamera(38, 1, 0.35, 18000);
  let rig: Rig | undefined;
  let stage: ReturnType<typeof scaleSetting> | undefined;
  const drawingCamera = () => (stage ? lens : camera);
  const orbit = new OrbitControls(camera, canvas);
  orbit.minZoom = 0.09;
  orbit.maxZoom = 30;
  orbit.zoomToCursor = true;
  const handle = new TransformControls(camera, canvas);
  handle.size = 0.76;
  const model = new T.Group();
  const outline = new T.Box3Helper(new T.Box3(), 0xe97919);
  outline.visible = false;
  (outline.material as T.LineBasicMaterial).setValues({
    depthTest: false,
    transparent: true,
    depthWrite: false,
  });
  outline.renderOrder = 8;
  scene.add(outline);
  const grid = new T.GridHelper(1800, 180, 0x99adb8, 0xbecfd6);
  const mat = grid.material as T.LineBasicMaterial;
  mat.transparent = true;
  mat.opacity = 0.53;
  const floor = new T.Mesh(
    new T.PlaneGeometry(3000, 3000),
    new T.ShadowMaterial({ opacity: 0.18, color: 0x24374f }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.07;
  floor.receiveShadow = true;
  const shadow = new T.DirectionalLight(0xfff5de, 2.25);
  shadow.castShadow = true;
  shadow.shadow.mapSize.set(1024, 1024);
  shadow.shadow.normalBias = 0.08;
  shadow.shadow.bias = -0.00015;
  shadow.shadow.radius = 4;
  const rim = new T.DirectionalLight(0xc6e4ff, 1.7);
  rim.position.set(65, 90, -145);
  const fill = new T.DirectionalLight(0xe0f5ff, 1.15);
  fill.position.set(30, 15, 100);
  const lane = new T.Group();
  for (const side of [-1, 1]) {
    for (let i = -6; i <= 6; i++) {
      const stripe = new T.Mesh(
        new T.BoxGeometry(2, 0.2, 14),
        new T.MeshBasicMaterial({ color: 0xffffff }),
      );
      stripe.position.set(side * 41, 0.16, i * 29);
      lane.add(stripe);
    }
  }
  scene.add(
    new T.HemisphereLight(0xffffff, 0xdbedff, 1.65),
    shadow,
    shadow.target,
    rim,
    fill,
    floor,
    grid,
    model,
    lane,
    handle.getHelper(),
  );
  let guard: ReturnType<typeof jointGuard> | undefined;
  let parts: ReturnType<typeof makeObject>[] = [];
  let state: SceneState;
  let tick = 0;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let leads: ReturnType<typeof harness> | undefined;
  const caps = sectionOverlay();
  scene.add(caps.group);
  const plane = new T.Plane(new T.Vector3(-1, 0, 0), 0);
  const bounds = new T.Box3();
  function clearLeads() {
    if (leads) {
      leads.group.removeFromParent();
      disposeObject(leads.group);
      leads = undefined;
    }
  }
  let height = 140,
    frame = 0,
    last = 0,
    elapsed = 0,
    travel = 0,
    disposed = false;
  let down: T.Vector2 | undefined;
  let handled = false;

  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.left = (-height * w) / (2 * h);
    camera.right = -camera.left;
    camera.bottom = -height / 2;
    camera.top = height / 2;
    camera.updateProjectionMatrix();
    request();
  }
  function fit(
    view: View | "Harness" = "Home",
    selection = false,
    mount?: number,
    retainDirection = false,
  ) {
    model.updateMatrixWorld(true);
    // Frame the two parts at the mounting interface. Including the entire
    // moving branch can push the actual contact out to the edge of the view.
    const child = parts[state.selected];
    const parent = mount === undefined ? undefined : parts[mount];
    const envelope = (o: (typeof parts)[number]) => {
      const half = new T.Vector3(...o.part.size).multiplyScalar(0.5);
      return new T.Box3(half.clone().negate(), half).applyMatrix4(
        o.body.matrixWorld,
      );
    };
    const box =
      parent && child
        ? envelope(parent).union(envelope(child))
        : new T.Box3().setFromObject(
            selection ? (child?.root ?? model) : model,
            true,
          );
    const center = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const span = Math.max(selection ? 12 : 45, size.length());
    height =
      (box.isEmpty() ? 125 : span * (parent ? 1.65 : 1.14)) /
      Math.min(1, Math.max(0.25, aspect));
    const direction =
      parent && child
        ? [
            center.x < 0 ? -1 : 1,
            parent.body.matrixWorld.elements[13] <
            child.body.matrixWorld.elements[13]
              ? -0.46
              : 0.46,
            center.z < 0 ? -0.52 : 0.52,
          ]
        : view === "Harness"
          ? [1, 0.45, 0.52]
          : view === "Back"
            ? [0, 0, -1]
            : view === "Top"
              ? [0, 1, 0.0001]
              : view === "Front"
                ? [0, 0, 1]
                : view === "Right"
                  ? [1, 0, 0]
                  : [0.75, size.y > size.x * 1.4 ? 0.43 : 0.87, 1.36];
    if (retainDirection) camera.position.sub(orbit.target);
    else camera.position.fromArray(direction);
    camera.position.normalize().multiplyScalar(1600).add(center);
    camera.zoom = 1;
    orbit.target.copy(center);
    orbit.update();
    if (state.reviewed && !selection && !box.isEmpty()) {
      // Frame the projected shape bounds, including narrow and tall assemblies.
      camera.updateMatrixWorld();
      const projected = new T.Box3();
      const measure = () =>
        model.traverse((object) => {
          if (object instanceof T.Mesh) {
            if (!object.geometry.boundingBox)
              object.geometry.computeBoundingBox();
            if (object.geometry.boundingBox)
              projected.union(
                object.geometry.boundingBox
                  .clone()
                  .applyMatrix4(
                    camera.matrixWorldInverse
                      .clone()
                      .multiply(object.matrixWorld),
                  ),
              );
          }
        });
      measure();
      if (state.preview && state.active) {
        // Frame the sweep once before the preview. Keep the camera steady
        // throughout the animation, even when a child overhangs the pivot.
        const joints = parts.filter(
          (n) => n.part.motion && n.part.motion.effect !== "glow",
        );
        const rest = joints.map((n) => ({
          position: n.joint.position.clone(),
          rotation: n.joint.rotation.clone(),
        }));
        if (joints.length) {
          for (let sample = 0; sample <= 16; sample++) {
            for (const n of joints) {
              const m = n.part.motion!;
              const level =
                (sample / 16 - (m.neutral ?? 0)) * (m.reverse ? -1 : 1);
              if (m.effect === "slide")
                n.joint.position[m.axis] =
                  n.rest[m.axis] + level * (m.travel ?? 30);
              else
                n.joint.rotation[m.axis] =
                  level * (m.effect === "spin" ? 2 : 1) * Math.PI;
            }
            model.updateMatrixWorld(true);
            measure();
          }
          joints.forEach((n, i) => {
            n.joint.position.copy(rest[i].position);
            n.joint.rotation.copy(rest[i].rotation);
          });
          model.updateMatrixWorld(true);
        }
      }
      if (!projected.isEmpty()) {
        const extents = projected.getSize(new T.Vector3());
        height =
          Math.max(16, extents.y, extents.x / Math.max(0.25, aspect)) * 1.22;
        const pan = projected.getCenter(new T.Vector3());
        pan.z = 0;
        pan.applyQuaternion(camera.quaternion);
        camera.position.add(pan);
        orbit.target.add(pan);
        orbit.update();
      }
    }
    if (stage && !selection) {
      height = Math.max(
        rig ? size.z * 4.7 : 0,
        stage.span,
        stage.minWidth / Math.max(0.25, aspect),
      );
      if (view === "Home") {
        camera.position
          .copy(
            rig
              ? new T.Vector3(0.95, 1.12, 0.51)
              : state.setting === "Room" ||
                  state.setting === "Park" ||
                  state.setting === "Atelier"
                ? size.y < size.x * 0.8
                  ? new T.Vector3(0.46, 0.58, 1)
                  : new T.Vector3(
                      state.setting === "Atelier" ? 0.4 : 0.22,
                      0.22,
                      1,
                    )
                : new T.Vector3(0.33, 0.88, 1),
          )
          .normalize()
          .multiplyScalar(1600)
          .add(center);
        orbit.target.copy(center);
        orbit.update();
      }
    }
    shadow.position.copy(center).add(new T.Vector3(-350, 620, 280));
    shadow.target.position.copy(center);
    Object.assign(shadow.shadow.camera, {
      left: -span,
      right: span,
      top: span,
      bottom: -span,
      far: 2600,
    });
    shadow.shadow.camera.updateProjectionMatrix();
    resize();
  }
  function request() {
    if (!frame && !disposed) frame = requestAnimationFrame(render);
  }
  function render(now: number) {
    frame = 0;
    if (!state || disposed) return;
    const playing = state.active && !state.frozen;
    const dt = playing && last ? Math.min((now - last) / 1000, 0.065) : 0;
    last = playing ? now : 0;
    elapsed += dt;
    const frameTime = Math.min(0.07, Math.max(0.001, (now - tick) / 1000));
    let moving = articulate(
      parts,
      state.angles,
      frameTime,
      reduced.matches || !state.angles,
    );
    tick = now;
    if (!rig) model.position.y = 0;
    if ((state.angles || moving) && !state.spread) {
      model.updateMatrixWorld(true);
      let lowest = Infinity;
      for (const node of parts)
        if (node.part.detail === "sole") {
          const half = new T.Vector3(...node.part.size).multiplyScalar(0.5);
          lowest = Math.min(
            lowest,
            new T.Box3(half.clone().negate(), half).applyMatrix4(
              node.body.matrixWorld,
            ).min.y,
          );
        }
      if (Number.isFinite(lowest)) model.position.y = -lowest;
    }
    let speed = 0;
    let animated = false;
    for (const node of parts) {
      const m = node.part.motion;
      if (!m) continue;
      animated = true;
      const current =
        state.active &&
        !(
          state.preview &&
          ((m.signal === "motor" && state.disabledMotors?.has(m.channel + 1)) ||
            (m.signal === "servo" && state.disabledJoints?.has(m.channel + 1)))
        );
      const ratio = current
        ? state.preview
          ? m.effect === "spin"
            ? 0.75
            : (Math.sin(elapsed * 2.1) + 1) / 2
          : signalLevel(state.components, state.values, m)
        : 0;
      if (rig && m.drive && m.effect === "spin") continue;
      const dir = m.reverse ? -1 : 1;
      const joint = node.joint;
      if (!current) node.angle = 0;
      joint.rotation.set(0, 0, 0);
      joint.position.copy(node.rest);
      if (m.effect === "spin") {
        node.angle = node.angle + dt * dir * ratio * 2 * Math.PI;
        joint.rotation[m.axis] = node.angle;
        if (m.drive) {
          const diameter = node.part.size[m.axis === "y" ? 2 : 1];
          const rate = dir * diameter * Math.PI * ratio;
          if (Math.abs(rate) > Math.abs(speed)) speed = rate;
        }
      } else if (m.effect === "swing") {
        joint.rotation[m.axis] =
          (current ? ratio - (m.neutral ?? 0) : 0) * Math.PI * dir;
      } else if (m.effect === "slide") {
        if (current)
          joint.position[m.axis] +=
            (ratio - (m.neutral ?? 0)) * dir * (m.travel ?? 30);
      } else
        for (const mat of node.lights) {
          mat.emissive.set(node.part.color);
          mat.emissiveIntensity = ratio * 1.8;
          mat.color
            .set(node.part.color)
            .multiplyScalar(state.active ? 0.22 + ratio * 0.78 : 1);
        }
    }
    if (state.angles || (state.active && animated)) {
      guard ??= jointGuard(parts);
      const { hit, targets, bouncing } = guard(frameTime, reduced.matches);
      if (hit) {
        const names = parts[hit.a].part.name + " · " + parts[hit.b].part.name;
        state.onContact?.(
          (hit.overlap ? "Overlap at rest" : "Contact") + " · " + names,
          targets,
        );
        moving = false;
      }
      moving ||= bouncing;
    } else guard = undefined;
    if (rig && state.driver) {
      const { s, delta, output } = rig.drive(
        dt,
        state.driver,
        state.preview
          ? undefined
          : (p) => signalLevel(state.components, state.values, p.motion!),
      );
      model.rotation.y = s.yaw;
      model.position
        .copy(rig.center)
        .applyAxisAngle(new T.Vector3(0, 1, 0), s.yaw)
        .negate()
        .add(rig.center);
      model.position.x += s.x;
      model.position.z += s.z;
      camera.position.add(delta);
      orbit.target.add(delta);
      orbit.update();
      const target = rig.center.clone().add(new T.Vector3(s.x, 0, s.z));
      shadow.position.add(target.clone().sub(shadow.target.position));
      shadow.target.position.copy(target);
      if (output || !state.active) state.telemetry?.(rig);
    }
    lane.visible =
      !stage &&
      state.active &&
      parts.some(
        (p) => p.part.motion?.drive && p.part.motion.effect === "spin",
      );
    travel = (travel + speed * dt) % 29;
    lane.position.z = -travel;
    orbit.autoRotate =
      playing &&
      state.preview &&
      !animated &&
      !stage &&
      parts.length > 0 &&
      !handle.dragging;
    if (orbit.autoRotate) orbit.update(dt);
    if (leads && state.inside) {
      model.updateMatrixWorld(true);
      leads.update(state.owner ?? -1, state.trace);
    }
    const selected = state.reviewed && parts[state.selected];
    outline.visible = !!selected && !state.hidden?.includes(state.selected);
    if (selected) {
      const half = new T.Vector3(...selected.part.size).multiplyScalar(0.5);
      outline.box
        .set(half.clone().negate(), half)
        .applyMatrix4(selected.body.matrixWorld);
    }
    if (stage) {
      lens.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      lens.position
        .copy(camera.position)
        .sub(orbit.target)
        .normalize()
        .multiplyScalar(
          height / (2 * camera.zoom * Math.tan((lens.fov * Math.PI) / 360)),
        )
        .add(orbit.target);
      lens.quaternion.copy(camera.quaternion);
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      stage.back.visible = !!rig || camera.position.z > orbit.target.z;
      stage.scene.visible = lens.position.y > stage.scene.position.y;
    }
    if (state.section !== undefined && !bounds.isEmpty()) {
      caps.update(
        model,
        state.sectionAxis ?? "x",
        plane.constant,
        height / camera.zoom / 33,
      );
    }
    renderer.render(scene, drawingCamera());
    if (state.reviewed) canvas.dispatchEvent(new Event("lab-view"));
    if (moving || (playing && (animated || orbit.autoRotate))) request();
  }

  // Surface notes are anchored in the moving body's coordinate system.
  // Keep the original world point and normal for measurement and discussion.
  function pick(x: number, y: number) {
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(2 * x - 1, 1 - 2 * y), drawingCamera());
    const hit = ray
      .intersectObjects([model, caps.group], true)
      .find(
        (h) =>
          h.object.visible &&
          (h.object.userData.cut ||
            state.section === undefined ||
            plane.distanceToPoint(h.point) >= 0) &&
          (!state.inside ||
            h.object.type !== "Mesh" ||
            (h.object as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>)
              .material.opacity === 1),
      );
    if (!hit) return;
    let target: T.Object3D | undefined = hit?.object;
    while (target && target.userData.partIndex === undefined)
      target = target.parent ?? undefined;
    const index: number | undefined = target?.userData.partIndex;
    if (index === undefined || !parts[index]) return;
    const world = hit.point;
    return {
      index,
      cut: hit.object.userData.cut
        ? Object.entries(probeCut(hit.object.userData.cut, world))
            .filter(([, n]) => n !== undefined)
            .map(([axis, n]) => axis.toUpperCase() + " " + rnd(n!) + " mm")
            .join(" · ")
        : "",
      world: triple(world, -100000, 100000),
      local: triple(
        parts[index].body.worldToLocal(world.clone()),
        -100000,
        100000,
      ),
      normal: hit.face
        ? triple(
            hit.face.normal.clone().transformDirection(hit.object.matrixWorld),
            -1,
            1,
          )
        : undefined,
    };
  }
  function pose() {
    return {
      eye: triple(camera.position, -100000, 100000),
      target: triple(orbit.target, -100000, 100000),
      span: height / camera.zoom,
      ...(state.inside ? { inside: true as boolean } : {}),
      ...(state.section !== undefined
        ? { section: state.section, sectionAxis: state.sectionAxis }
        : {}),
    };
  }
  function project(index: number, local: Triple = [0, 0, 0]) {
    if (!parts[index]) return;
    const v = parts[index].body
      .localToWorld(new T.Vector3(...local))
      .project(drawingCamera());
    return { x: (1 + v.x) / 2, y: (1 - v.y) / 2 };
  }
  function toLocal(index: number, x: number, y: number, through: Triple) {
    const body = parts[index].body;
    const p = new T.Vector3(
      2 * x - 1,
      1 - 2 * y,
      new T.Vector3(...through).project(drawingCamera()).z,
    ).unproject(drawingCamera());
    return triple(body.worldToLocal(p), -100000, 100000);
  }
  function focus(index?: number, view?: ReturnType<typeof pose>) {
    if (index !== undefined && parts[index]) state.select(index);
    if (view && view.span >= 0.01) {
      state.inspect?.(!!view.inside, view.section, view.sectionAxis);
      camera.position.fromArray(view.eye);
      orbit.target.fromArray(view.target);
      height = view.span;
      camera.zoom = 1;
      orbit.update();
      resize();
    } else if (index !== undefined && parts[index]) {
      const node = parts[index];
      const half = new T.Vector3(...node.part.size).multiplyScalar(0.5);
      const box = new T.Box3(half.clone().negate(), half).applyMatrix4(
        node.body.matrixWorld,
      );
      if (["processor", "pcb"].includes(node.part.detail ?? "")) {
        const direction = new T.Vector3(-0.38, 0.28, -1);
        camera.position
          .copy(orbit.target)
          .addScaledVector(direction.normalize(), 1600);
      }
      const center = box.getCenter(new T.Vector3());
      camera.position.add(center.clone().sub(orbit.target));
      orbit.target.copy(center);
      camera.zoom = 1;
      height =
        Math.max(12, box.getSize(new T.Vector3()).length() * 1.5) /
        Math.min(
          1,
          Math.max(0.25, canvas.clientWidth / Math.max(canvas.clientHeight, 1)),
        );
      orbit.update();
      resize();
    }
  }
  function selectAt(e: PointerEvent) {
    if (
      !down ||
      handled ||
      (state.locked && !state.reviewed) ||
      down.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 5
    )
      return;
    down = undefined;
    const r = canvas.getBoundingClientRect();
    const hit = pick(
      (e.clientX - r.left) / r.width,
      (e.clientY - r.top) / r.height,
    );
    state.reportCut?.(hit?.cut || "");
    state.select(hit?.index ?? -1);
    if (hit) state.point?.(hit.index, hit.local);
  }
  function start(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) {
      down = undefined;
      return;
    }
    down = new T.Vector2(e.clientX, e.clientY);
    handled = false;
  }
  canvas.addEventListener("pointerdown", start, true);
  canvas.addEventListener("pointerup", selectAt);
  handle.addEventListener("mouseDown", () => {
    handled = true;
    orbit.enabled = false;
  });
  handle.addEventListener("mouseUp", () => {
    orbit.enabled = true;
    const i = state.selected,
      node = parts[i];
    if (!node || state.locked) return;
    const { root, part } = node;
    const rotation = new T.Vector3(
      root.rotation.x,
      root.rotation.y,
      root.rotation.z,
    ).multiplyScalar(180 / Math.PI);
    const size = new T.Vector3().fromArray(part.size).multiply(root.scale);
    const patch = {
      position: triple(root.position, -500, 500),
      rotation: triple(rotation, -360, 360),
      size: triple(size, 0.01, 500),
    };
    root.scale.setScalar(1);
    state.edit(i, patch);
  });
  orbit.addEventListener("change", request);
  handle.addEventListener("change", request);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  function update(next: SceneState) {
    const previous = state;
    state = next;
    const newRig =
      previous?.model.items !== state.model.items ||
      previous?.setting !== state.setting ||
      previous?.driver?.run !== state.driver?.run ||
      previous?.driver?.course !== state.driver?.course;
    if (rig && newRig) {
      rig.release();
      rig = undefined;
      model.position.set(0, 0, 0);
      model.rotation.y = 0;
      model.updateMatrixWorld(true);
    }
    canvas.dataset.selection =
      next.selected >= 0 ? "part " + (next.selected + 1) : "";
    if (previous?.model.items !== state.model.items) {
      handle.detach();
      guard = undefined;
      const old = parts;
      for (const node of old) node.root.removeFromParent();
      parts = state.model.items.map((item, i) =>
        item === old[i]?.part ? old[i] : makeObject(item),
      );
      for (const node of old)
        if (!parts.includes(node)) disposeObject(node.root);
      model.clear();
      parts.forEach((node, i) => {
        node.root.userData.partIndex = i;
        const parent = node.part.parent;
        (parent ? parts[parent - 1].body : model).add(node.root);
      });
      if (
        !previous ||
        previous.model.name !== state.model.name ||
        !previous.model.items.length
      )
        fit();
    }
    if (
      previous?.model !== state.model ||
      previous?.wires !== state.wires ||
      previous?.inside !== state.inside ||
      previous?.transparent !== state.transparent ||
      previous?.spread !== state.spread ||
      previous?.isolate !== state.isolate ||
      previous?.hidden !== state.hidden ||
      previous?.selected !== state.selected
    ) {
      if (
        previous?.model.items !== state.model.items ||
        previous?.wires !== state.wires
      ) {
        clearLeads();
        bounds.setFromObject(model, true);
      }
      if (state.inside && !leads && state.wires?.length) {
        leads = harness(state.model, parts, state.wires);
        scene.add(leads.group);
      }
      if (leads)
        leads.group.visible = !!state.inside && (state.isolate ?? -1) < 0;
      appearance(parts, state.selected, !!state.inside, state);
      if (previous?.spread !== state.spread)
        fit("Home", false, undefined, true);
      if (previous?.isolate !== state.isolate && (state.isolate ?? -1) >= 0) {
        const current = parts[state.isolate!];
        if (current) {
          const center = current.body.getWorldPosition(new T.Vector3());
          camera.position.add(center.clone().sub(orbit.target));
          orbit.target.copy(center);
          height =
            (Math.max(...current.part.size) * 1.95) /
            Math.min(
              1,
              Math.max(0.35, canvas.clientWidth / canvas.clientHeight),
            );
          camera.zoom = 1;
          orbit.update();
          resize();
        }
      }
    }
    if (
      previous?.setting !== state.setting ||
      (stage && previous?.model.items !== state.model.items)
    ) {
      stage?.dispose();
      stage =
        state.setting && !bounds.isEmpty()
          ? scaleSetting(state.setting, bounds)
          : undefined;
      if (stage) scene.add(stage.scene);
      orbit.zoomToCursor = !stage;
      if (previous?.setting !== state.setting) fit();
    }
    if (stage && state.driver && newRig && !bounds.isEmpty()) {
      model.updateMatrixWorld(true);
      rig = drivingRig(parts, bounds, stage, state.driver);
      fit();
    }
    if (state.section !== undefined && !bounds.isEmpty()) {
      const axis = state.sectionAxis ?? "x";
      plane.normal.set(0, 0, 0)[axis] = -1;
      plane.constant = T.MathUtils.lerp(
        bounds.min[axis],
        bounds.max[axis],
        state.section / 100,
      );
      renderer.clippingPlanes = [plane];
    } else {
      renderer.clippingPlanes = [];
      caps.clear();
    }
    if (previous?.setting !== state.setting && (state.isolate ?? -1) >= 0)
      focus(state.isolate);
    canvas.dataset.inside = String(!!state.inside);
    const target = parts[state.selected]?.root;
    if (
      !target ||
      stage ||
      state.locked ||
      state.inspecting ||
      state.transparent !== undefined ||
      state.spread ||
      state.angles ||
      (state.isolate ?? -1) >= 0 ||
      state.inside ||
      state.section !== undefined
    ) {
      if (handle.object) handle.detach();
      orbit.enabled = true;
    } else if (handle.object !== target) handle.attach(target);
    if (handle.mode !== state.tool) handle.setMode(state.tool);
    if (
      previous &&
      previous.active !== state.active &&
      !rig &&
      state.reviewed &&
      state.preview &&
      parts.some((p) => p.part.motion)
    ) {
      if (!state.active) {
        for (const n of parts)
          if (n.part.motion) {
            n.joint.rotation.set(0, 0, 0);
            n.joint.position.copy(n.rest);
          }
      } else elapsed = 0;
      fit("Home", false, undefined, true);
    }
    handle.translationSnap = state.snap ? 1 : null;
    handle.rotationSnap = state.snap ? Math.PI / 12 : null;
    handle.scaleSnap = state.snap ? 0.05 : null;
    grid.visible = !stage && state.grid;
    floor.visible = !stage && !state.spread;
    if (state.spread) grid.visible = false;
    mat.opacity =
      state.inside || state.transparent !== undefined
        ? 0.14
        : state.reviewed
          ? 0.26
          : 0.53;
    request();
  }
  function drop(index: number) {
    const node = parts[index];
    if (!node) return;
    const y = new T.Box3().setFromObject(node.root, true).min.y;
    if (!Number.isFinite(y)) return;
    const v = node.root.getWorldPosition(new T.Vector3());
    v.y -= y;
    node.root.parent?.worldToLocal(v);
    state.edit(index, { position: triple(v, -500, 500) });
  }

  async function exportFile(format: "stl" | "glb") {
    const name = state.model.name.replace(/[^a-z0-9_-]+/gi, "-");
    // Inspection offsets, outlines and clipped sections never enter a build.
    const file =
      stage ||
      state.inside ||
      state.spread ||
      state.transparent !== undefined ||
      (state.isolate ?? -1) >= 0 ||
      state.hidden?.length
        ? await exportModel(state.model, format)
        : await modelFile(model, format);
    saveBlob(file, name + "." + format);
  }

  function dispose() {
    disposed = true;
    rig?.release();
    caps.clear();
    clearLeads();
    stage?.dispose();
    cancelAnimationFrame(frame);
    observer.disconnect();
    canvas.removeEventListener("pointerdown", start, true);
    canvas.removeEventListener("pointerup", selectAt);
    handle.detach();
    scene.remove(handle.getHelper());
    handle.dispose();
    orbit.dispose();
    disposeObject(scene);
    shadow.shadow.dispose();
    canvas.removeEventListener("lab-still", still);
    renderer.dispose();
  }
  return {
    limits: (axis: CutAxis) =>
      bounds.isEmpty() ? [0, 0] : [bounds.min[axis], bounds.max[axis]],
    dimensions: () =>
      bounds
        .getSize(new T.Vector3())
        .toArray()
        .map((n) => Math.round(n * 10) / 10),
    update,
    dispose,
    fit,
    drop,
    exportFile,
    review: {
      canvas,
      pick,
      pose,
      project,
      toLocal,
      focus,
      selection: () => state?.selected ?? -1,
    },
  };
}
