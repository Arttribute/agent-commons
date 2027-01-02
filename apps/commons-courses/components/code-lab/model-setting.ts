import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { disposeObject } from "./model-objects";

// Dimensions are real scene millimetres. No scale transforms touch the object.
export type Setting = "Desk" | "Room";
export function scaleSetting(kind: Setting, bounds: T.Box3) {
  const scene = new T.Group(),
    back = new T.Group();
  scene.name = "Scale references";
  scene.add(back);
  const textures: T.Texture[] = [];
  const size = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3());
  scene.position.set(center.x, bounds.min.y, center.z);
  let seed = 7113;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  function texture(
    w: number,
    h: number,
    paint: (c: CanvasRenderingContext2D) => void,
  ) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")!;
    paint(c);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.SRGBColorSpace;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 4;
    textures.push(tex);
    return tex;
  }
  const timber = texture(1024, 512, (c) => {
    c.fillStyle = "#c59360";
    c.fillRect(0, 0, 1024, 512);
    for (let j = 0; j < 8; j++) {
      c.fillStyle = `rgba(255,238,179,${random() * 0.22})`;
      c.fillRect(0, 64 * j, 1024, 64);
      c.fillStyle = "#634a3870";
      c.fillRect(0, j * 64, 1024, 1);
      c.fillRect(Math.floor(random() * 1024), j * 64, 1, 64);
      for (let i = 0; i < 160; i++) {
        const y = j * 64 + random() * 63,
          x = random() * 1200 - 300;
        c.strokeStyle = random() > 0.45 ? "#552d141a" : "#fff3c52a";
        c.lineWidth = 0.15 + random() * 0.88;
        c.beginPath();
        c.moveTo(x, y);
        c.bezierCurveTo(
          x + 100,
          y + random() * 7 - 4,
          x + 250,
          y + random() * 7 - 4,
          x + 500,
          y,
        );
        c.stroke();
      }
    }
  });
  const cloth = texture(128, 128, (c) => {
    for (let i = 0; i < 128; i++)
      for (let j = 0; j < 128; j++) {
        const v = 170 + random() * 80;
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.fillRect(i, j, 1, 1);
      }
  });
  cloth.repeat.set(4, 4);
  const shadow = texture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 1, 64, 64, 63);
    g.addColorStop(0, "#332213bd");
    g.addColorStop(0.57, "#39281956");
    g.addColorStop(1, "#47352800");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  type At = [number, number, number];
  function add(
    g: T.BufferGeometry,
    at: At,
    color: string,
    group = scene,
    map?: T.Texture,
  ) {
    const m = new T.Mesh(
      g,
      new T.MeshStandardMaterial({ color, map: map ?? null, roughness: 0.82 }),
    );
    m.position.fromArray(at);
    m.receiveShadow = true;
    group.add(m);
    return m;
  }
  function block(
    at: At,
    dim: At,
    color: string,
    r = 0,
    group = scene,
    map?: T.Texture,
  ) {
    return add(
      r ? new RoundedBoxGeometry(...dim, 3, r) : new T.BoxGeometry(...dim),
      at,
      color,
      group,
      map,
    );
  }
  const cyl = (
    at: At,
    r: number,
    h: number,
    c: string,
    group = scene,
    r2 = r,
  ) => add(new T.CylinderGeometry(r, r2, h, 36), at, c, group);
  function shade(
    x: number,
    z: number,
    w: number,
    d: number,
    y = 0.24,
    group = scene,
  ) {
    const plane = new T.Mesh(
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({
        map: shadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.68,
      }),
    );
    plane.position.set(x, y, z);
    plane.rotation.x = -Math.PI / 2;
    group.add(plane);
  }
  function plant(x: number, y: number, z: number, k: number) {
    const pot = new T.Group();
    back.add(pot);
    pot.scale.setScalar(k);
    pot.position.set(x, y, z);
    shade(2, 0, 650, 480, 0.4, pot);
    cyl([0, 118, 0], 136, 236, "#d3c3a6", pot, 101);
    cyl([0, 237, 0], 114, 2, "#493a2a", pot);
    for (let j = 0; j < 32; j++) {
      const a = j * 2.399,
        t = 0.1 + random() * 0.68,
        h = 240 + random() * 480;
      const n = new T.Vector3(
        Math.cos(a) * Math.sin(t),
        Math.cos(t),
        Math.sin(a) * Math.sin(t),
      );
      const leaf = add(
        new T.SphereGeometry(1, 10, 16),
        [n.x * h * 0.48, 228 + n.y * h * 0.47, n.z * h * 0.48],
        ["#376841", "#67914e", "#315942", "#83a85c"][j % 4],
        pot,
      );
      leaf.scale.set(24 + random() * 28, h * 0.52, 7);
      leaf.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), n);
      leaf.rotateY(a);
    }
  }
  const desk = kind === "Desk",
    span = Math.max(size.x, size.y, size.z);
  const near = Math.max(46, size.x * 0.5 + 12),
    behind = size.z * 0.5;
  const ballX = -Math.max(
    desk ? near + 49 : Math.max(220, near + 65),
    size.y * 0.32,
  );
  const green = "#bbd448";
  function ball(x: number, z: number) {
    const g = new T.Group();
    scene.add(g);
    g.position.set(x, 33.5, z);
    add(new T.SphereGeometry(33.5, 40, 28), [0, 0, 0], green, g);
    const pts = Array.from({ length: 96 }, (_, i) => {
      const u = (i * Math.PI) / 48,
        lat = 0.81 * Math.cos(u * 2);
      return new T.Vector3(
        Math.cos(u) * Math.cos(lat),
        Math.sin(lat),
        Math.sin(u) * Math.cos(lat),
      ).multiplyScalar(33.4);
    });
    add(
      new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 96, 1.2, 6, true),
      [0, 0, 0],
      "#fff9ea",
      g,
    );
    g.rotation.z = 0.55;
    shade(x, z, 113, 80);
  }
  const anchor = -Math.max(behind + 170, desk ? 200 : 720);
  if (desk) {
    timber.repeat.set(3.5, 3.5);
    block(
      [0, -18, 0],
      [Math.max(2000, span * 5), 36, Math.max(1140, span * 3.2)],
      "#ffebce",
      8,
      scene,
      timber,
    );
    block(
      [0, 780, -Math.max(600, span * 1.6)],
      [Math.max(3200, span * 8), 2200, 16],
      "#c8d4d0",
      0,
      back,
    );
    const x = near + 62;
    shade(x, 0, 156, 130);
    cyl([x, 48, 0], 41, 96, "#ebe8d9", scene, 37);
    cyl([x, 96.1, 0], 37.5, 0.3, "#51301b");
    const handle = add(
      new T.TorusGeometry(24, 5, 12, 32),
      [x + 44, 47, 0],
      "#ece8dc",
    );
    handle.scale.x = 0.87;
    const paper = new T.Group();
    paper.position.set(-near - 132, 0, -32);
    paper.rotation.y = 0.098;
    scene.add(paper);
    block([0, 5, 0], [212, 10, 299], "#244250", 1, paper);
    block([0, 11, 0], [210, 2, 297], "#fffefa", 0.8, paper);
    for (let i = 0; i < 29; i++)
      block([0, 12.05, -105 + i * 8], [183, 0.1, 0.24], "#bfcbd0", 0, paper);
    const pen = cyl([76, 16.2, 14], 3.9, 159, "#e6a640", paper);
    pen.rotation.x = Math.PI / 2;
    pen.rotation.z = 0.16;
    plant(near + 122, 0, anchor, 0.29);
    for (let i = 0; i < 3; i++)
      block(
        [-near - 75, 12 + i * 24, anchor - 42],
        [240, 24, 153],
        ["#9a5a37", "#edefdc", "#284952"][i],
        2,
        back,
      ).rotation.y = (i - 1) * 0.08;
  } else {
    timber.repeat.set(5, 6);
    block([0, -20, 0], [8800, 40, 7200], "#fff2e5", 0, scene, timber);
    block([0, 1530, anchor - 1020], [7500, 3060, 24], "#d8ddd4", 0, back);
    block([0, 54, anchor - 996], [7500, 108, 27], "#fdfff5", 3, back);
    const sofa = new T.Group();
    sofa.position.set(-460, 0, anchor - 380);
    back.add(sofa);
    shade(0, 0, 2920, 1580, 1, sofa);
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        cyl([s * 856, 77, t * 297], 30, 154, "#805038", sofa, 20);
    block([0, 221, 0], [2050, 184, 802], "#598181", 42, sofa, cloth);
    block([0, 535, -302], [2010, 664, 187], "#789698", 57, sofa, cloth);
    for (const s of [-1, 1]) {
      block([s * 438, 374, 96], [871, 168, 644], "#94adab", 68, sofa, cloth);
      block(
        [s * 438, 663, -177],
        [874, 488, 219],
        "#8ca8a8",
        84,
        sofa,
        cloth,
      ).rotation.x = -0.12;
      block([s * 943, 421, 45], [181, 445, 782], "#769898", 64, sofa, cloth);
      const cushion = block(
        [s * 621, 642, 78],
        [392, 390, 155],
        s > 0 ? "#f1ddba" : "#e6a560",
        74,
        sofa,
        cloth,
      );
      cushion.rotation.set(-0.38, 0.3 * s, -0.16 * s);
    }
    block([-380, 3, anchor + 60], [2460, 6, 550], "#c8cec5", 3, back, cloth);
    for (const t of [-1, 1])
      block(
        [-380, 6.1, anchor + 60 + t * 228],
        [2450, 0.35, 6],
        "#9ca598",
        0,
        back,
      );
    const books = ["#2d506b", "#fff3df", "#bc552f"];
    for (let i = 0; i < 3; i++)
      block(
        [-510, 24 + i * 36, anchor + 174],
        [251, 36, 176],
        books[i],
        3,
        back,
      ).rotation.y = (i - 1) * 0.14;
    plant(784, 0, anchor - 0.5, 1.12);
    const deskX = 1230;
    block([deskX, 513, anchor + 39], [584, 39, 494], "#e5bf94", 11, back);
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        cyl(
          [deskX + s * 230, 247, anchor + 39 + t * 184],
          22,
          494,
          "#ac8055",
          back,
          16,
        );
    block([1240, 1300, anchor - 966], [1150, 2110, 18], "#f1f9ff", 0, back);
    for (const s of [-1, 0, 1])
      block(
        [1240 + s * 560, 1300, anchor - 930],
        [38, 2200, 58],
        "#fff5e5",
        2,
        back,
      );
    block([1240, 1120, anchor - 930], [1150, 35, 58], "#fff5e5", 2, back);
    ball(ballX, behind + 29);
  }
  shade(0, 0, Math.max(104, size.x * 1.5), Math.max(78, size.z * 1.35));
  return {
    scene,
    back,
    span: desk
      ? Math.max(245, span * 1.55)
      : Math.max(
          size.y < size.x * 0.8 ? 540 : 830,
          span * (size.y < size.x * 0.8 ? 0.94 : 1.43),
        ),
    minWidth: desk ? Math.max(432, 2 * near + 336) : Math.abs(ballX) * 2 + 270,
    dispose() {
      scene.removeFromParent();
      textures.forEach((t) => t.dispose());
      disposeObject(scene);
    },
  };
}
