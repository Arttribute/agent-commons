import type { Terrain } from "./ground-motion";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { disposeObject } from "./model-objects";

// Dimensions are real scene millimetres. No scale transforms touch the object.
export type Setting = "Desk" | "Room" | "Park" | "Workshop" | "Atelier";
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
    return plane;
  }
  function plant(x: number, y: number, z: number, k: number) {
    blockAt("Plant pot", x, z, 272 * k, 272 * k, 0, true);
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
  const terrain: Terrain = {
    minX: -4400,
    maxX: 4400,
    minZ: -3600,
    maxZ: 3600,
    blocks: [],
    grip: 0.55,
  };
  const blockAt = (
    name: string,
    x: number,
    z: number,
    width: number,
    depth: number,
    yaw = 0,
    round = false,
  ) =>
    terrain.blocks.push({
      name,
      x,
      z,
      halfX: width / 2,
      halfZ: depth / 2,
      yaw,
      round,
    });
  const boundsFor = (w: number, d: number) => {
    terrain.minX = -w / 2;
    terrain.maxX = w / 2;
    terrain.minZ = -d / 2;
    terrain.maxZ = d / 2;
  };
  const green = "#bbd448";
  function ball(x: number, z: number) {
    const g = new T.Group();
    scene.add(g);
    blockAt("Tennis ball", x, z, 67, 67, 0, true);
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
    boundsFor(Math.max(2000, span * 5), Math.max(1140, span * 3.2));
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
    blockAt("Mug", x, 0, 82, 82, 0, true);
    blockAt("Mug handle", x + 46, 0, 48, 10);
    blockAt("A4 notebook", -near - 132, -32, 212, 299, 0.098);
    blockAt("Books", -near - 75, anchor - 42, 240, 153, -0.08);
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
  } else if (kind === "Workshop") {
    const bench = texture(512, 512, (c) => {
      c.fillStyle = "#29545c";
      c.fillRect(0, 0, 512, 512);
      c.lineWidth = 1;
      for (let i = 0; i < 512; i += 16) {
        c.strokeStyle = i % 80 === 0 ? "#8caaa8" : "#49727a";
        c.beginPath();
        c.moveTo(i, 0);
        c.lineTo(i, 512);
        c.moveTo(0, i);
        c.lineTo(512, i);
        c.stroke();
      }
    });
    const width = Math.max(1536, span * 3),
      depth = Math.max(1024, span * 2.45);
    boundsFor(width, depth);
    blockAt("Tool case", near + 144, -behind - 141, 315, 187);
    if (size.y < 56) blockAt("Ruler", 0, behind + 50, 300, 24);
    bench.repeat.set(width / 512, depth / 512);
    block([0, -19, 0], [width, 38, depth], "#dfdfdf", 6, scene, bench);
    const z = -depth * 0.51;
    const wall = texture(192, 192, (c) => {
      c.fillStyle = "#cdb294";
      c.fillRect(0, 0, 192, 192);
      c.fillStyle = "#594e45";
      for (let j = 12; j < 192; j += 24)
        for (let i = 12; i < 192; i += 24) {
          c.beginPath();
          c.arc(i, j, 3, 0, Math.PI * 2);
          c.fill();
        }
    });
    wall.repeat.set(15, 8);
    block(
      [0, 688, z],
      [Math.max(2880, width * 2), 1536, 24],
      "#fff8ef",
      0,
      back,
      wall,
    );
    for (let i = 0; i < 6; i++) {
      const x = -560 + i * 61;
      block([x, 384, z + 22], [17, 125 + i * 17, 9], "#959daa", 4, back);
      const ring = add(
        new T.TorusGeometry(15, 6, 12, 36),
        [x, 448 + i * 8.5, z + 22],
        "#959daa",
        back,
      );
      ring.scale.y = 1.1;
      block(
        [x, 326 - i * 8.5, z + 23],
        [26, 81, 18],
        i % 2 ? "#252e39" : "#dc6130",
        6,
        back,
      );
    }
    const tools = new T.Group();
    back.add(tools);
    tools.position.set(near + 144, 0, -behind - 141);
    block([0, 72, 0], [315, 144, 176], "#bc4936", 12, tools);
    block([0, 135, 0], [317, 11, 178], "#343942", 2, tools);
    block([0, 161, 0], [315, 38, 172], "#df6432", 9, tools);
    for (const x of [-98, 98]) {
      block([x, 137, 91], [28, 41, 6], "#bbbdbd", 2, tools);
      block([x * 0.53, 195, 0], [13, 34, 18], "#313941", 3, tools);
    }
    block([0, 213, 0], [118, 14, 21], "#2c3543", 4, tools);
    shade(0, 0, 520, 338, 0.3, tools);
    const ruler = texture(1500, 120, (c) => {
      c.fillStyle = "#ebbd59";
      c.fillRect(0, 0, 1500, 120);
      c.fillStyle = "#392f28";
      c.font = "32px sans-serif";
      for (let i = 0; i < 300; i++) {
        c.fillRect(i * 5, 0, 1.4, i % 10 === 0 ? 51 : i % 5 === 0 ? 35 : 20);
        if (!(i % 10)) c.fillText(String(i / 10), i * 5 + 4, 89);
      }
    });
    block([0, 1.25, behind + 50], [300, 2.5, 24], "#ffffff", 0, scene, ruler);
    const spoolX = -near - 65;
    for (let i = 0; i < 2; i++) {
      const x = spoolX - 112 * i;
      blockAt("Filament spool", x, -86, 100, 100, 0, true);
      cyl([x, 38, -86], 43, 65, i ? "#cd5c31" : "#224769");
      for (const y of [3, 72]) cyl([x, y, -86], 50, 6, "#2d3438");
      cyl([x, 75, -86], 13, 1, "#15191a");
      shade(x, -86, 155, 153);
    }
    plant(near + 325, 0, z + 134, 0.51);
  } else if (kind === "Park") {
    boundsFor(16000, 16000);
    terrain.grip = 0.7;
    const grass = texture(512, 512, (c) => {
      c.fillStyle = "#92ac73";
      c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 17000; i++) {
        c.fillStyle = random() > 0.5 ? "#4d6c3536" : "#cad99479";
        c.fillRect(random() * 512, random() * 512, 1.2, 3 + 5 * random());
      }
    });
    grass.repeat.set(25, 25);
    block([0, -22, 0], [20000, 36, 20000], "#f5f0e8", 0, scene, grass);
    for (let i = -8; i <= 8; i++)
      block(
        [i * 970, -28, 0],
        [965, 56, 1640],
        i % 2 ? "#c8c0ac" : "#c9bfa8",
        4,
      );
    const seat = new T.Group();
    seat.position.set(-455, 0, Math.min(-1130, anchor - 355));
    back.add(seat);
    if (size.y > 432) blockAt("Bench", -455, seat.position.z, 1700, 522);
    for (const x of [-680, 680]) {
      for (const side of [-1, 1])
        blockAt("Bench leg", x - 455, seat.position.z + 202 * side, 53, 50);
      for (const z of [-202, 202])
        block([x, 202, z], [53, 465, 50], "#263e46", 7, seat);
      block([x, 411, 0], [56, 49, 544], "#263e46", 8, seat);
      block([x, 654, -256], [39, 510, 34], "#263e46", 3, seat).rotation.x =
        -0.1;
    }
    for (let i = 0; i < 5; i++)
      block([0, 456, -220 + 106 * i], [1700, 42, 99], "#a97040", 6, seat);
    for (let i = 0; i < 3; i++)
      block(
        [0, 580 + 112 * i, -210 - i * 10],
        [1700, 101, 33],
        "#b57e49",
        6,
        seat,
      ).rotation.x = -0.1;
    shade(0, 0, 2250, 971, 0.5, seat);
    for (let i = 0; i < 18; i++) {
      const x = i === 0 ? 860 : (i % 2 ? -1 : 1) * random() * 7400,
        z = i === 0 ? -1530 : -3600 - random() * 3800;
      const k = 0.71 + random() * 0.6;
      blockAt("Tree", x, z, 304 * k, 304 * k, 0, true);
      cyl([x, 928 * k, z], 94 * k, 1860 * k, "#786144", back, 152 * k);
      for (let j = 0; j < 6; j++) {
        const leaf = add(
          new T.IcosahedronGeometry(k * (500 + random() * 330), 2),
          [
            x + Math.sin(j * 2) * k * 361,
            (1700 + j * 125) * k,
            z + Math.cos(j * 2) * 399 * k,
          ],
          ["#577e58", "#6c9352", "#94ac65"][j % 3],
          back,
        );
        leaf.scale.y = 1.27;
      }
      shade(x, z, 2500 * k, 2300 * k, -3, back);
    }
    block([0, 1200, -8950], [24000, 3800, 100], "#bad4df", 0, back);
    const ball = new T.Group();
    const bx = -near - 160;
    scene.add(ball);
    ball.position.set(bx, 120, Math.min(behind, 155));
    blockAt("Basketball", bx, ball.position.z, 240, 240, 0, true);
    add(new T.SphereGeometry(120, 48, 32), [0, 0, 0], "#cb5a24", ball);
    for (const r of [
      [0, 0],
      [Math.PI * 0.5, 0],
      [0, Math.PI * 0.5],
    ]) {
      const seam = add(
        new T.TorusGeometry(119, 2.8, 6, 64),
        [0, 0, 0],
        "#422e23",
        ball,
      );
      seam.rotation.set(r[0], r[1], 0);
    }
    ball.rotation.set(-0.25, -0.32, 0.44);
    shade(bx, ball.position.z, 406, 330);
  } else if (kind === "Atelier") {
    const z = -Math.max(1090, behind + 920);
    terrain.minZ = z + 12;
    timber.repeat.set(5, 5);
    block([0, -21, 0], [8800, 42, 7200], "#efd6ab", 0, scene, timber);
    block([0, 1350, z], [8800, 2800, 24], "#ccdfdb", 0, back);
    block([0, 465, z + 15], [8800, 930, 14], "#528b8c", 0, back);
    block([0, 930, z + 37], [8800, 28, 72], "#eac489", 2, back);
    // Round workshop window, drawn at room scale.
    const sky = texture(512, 512, (c) => {
      const wash = c.createLinearGradient(0, 0, 0, 512);
      wash.addColorStop(0, "#8cd7ed");
      wash.addColorStop(1, "#fff8d3");
      c.fillStyle = wash;
      c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 26; i++) {
        c.fillStyle = i < 14 ? "#8fc0aa" : "#669796";
        c.beginPath();
        c.arc(
          random() * 512,
          445 + random() * 90,
          50 + 82 * random(),
          0,
          Math.PI * 2,
        );
        c.fill();
      }
    });
    const round = add(
      new T.CircleGeometry(465, 80),
      [94, 1490, z + 22],
      "#ffffff",
      back,
      sky,
    );
    round.material.emissive.set(0x273432);
    add(
      new T.TorusGeometry(465, 36, 12, 72),
      [94, 1490, z + 39],
      "#f7f6e6",
      back,
    );
    for (const x of [-121, 299])
      block([x, 1490, z + 43], [27, 840, 32], "#ffffed", 3, back);
    block([94, 1462, z + 42], [930, 28, 35], "#ffffed", 4, back);
    const deskX = -773,
      deskZ = z + 355;
    block([deskX, 744, deskZ], [1170, 52, 610], "#ebba86", 10, back, timber);
    if (size.y > 718) blockAt("Workbench", deskX, deskZ, 1170, 610);
    for (const dx of [-515, 515])
      for (const dz of [-225, 225]) {
        const x = deskX + dx,
          d = deskZ + dz;
        block([x, 359, d], [44, 718, 47], "#294452", 5, back);
        blockAt("Bench leg", x, d, 44, 47);
      }
    block([-936, 322, deskZ], [516, 644, 522], "#f6ebcf", 24, back);
    blockAt("Parts drawers", -936, deskZ, 516, 522);
    for (let i = 0; i < 4; i++) {
      const y = 97 + i * 151;
      block(
        [-936, y, deskZ + 264],
        [487, 143, 24],
        ["#ffb256", "#e77a57", "#fff9df", "#88bab0"][i],
        9,
        back,
      );
      block([-936, y, deskZ + 284], [106, 18, 26], "#314451", 5, back);
    }
    for (let j = 0; j < 3; j++)
      block(
        [-555, 789 + j * 38, deskZ],
        [292, 38, 210],
        ["#dc6239", "#4d8686", "#fce7cc"][j],
        5,
        back,
      ).rotation.y = 0.08 * j;
    plant(-1140, 770, deskZ, 0.7);
    shade(deskX, deskZ, 1700, 908, 0.25, back);
    const gx = Math.max(near + 94, 278);
    // One-metre rule. Horizontal marks every centimetre.
    const rule = texture(210, 2000, (c) => {
      c.fillStyle = "#ffe9b2";
      c.fillRect(0, 0, 210, 2000);
      c.fillStyle = "#4b3c31";
      c.font = "bold 56px sans-serif";
      for (let cm = 0; cm <= 100; cm++) {
        c.fillRect(
          0,
          1997 - 20 * cm,
          cm % 10 ? (cm % 5 ? 24 : 42) : 71,
          cm % 10 ? 3 : 6,
        );
        if (cm % 10 === 0 && cm > 0)
          c.fillText(String(cm), 78, Math.max(54, 2016 - 20 * cm));
      }
    });
    block([gx, 500, -behind - 38], [105, 1000, 21], "#fff", 5, scene, rule);
    block([gx, 11, -behind - 38], [162, 22, 139], "#24464e", 4);
    blockAt("Metre rule", gx, -behind - 38, 162, 139);
    plant(gx + 235, 0, z + 355, 1);
    ball(ballX, behind + 16);
  } else {
    timber.repeat.set(5, 6);
    block([0, -20, 0], [8800, 40, 7200], "#ebc7a9", 0, scene, timber);
    const wall = anchor - 860;
    terrain.minZ = wall + 15;
    blockAt("Reading chair", -795, anchor - 80, 806, 754, 0.39);
    blockAt("Lamp", 204, anchor - 420, 284, 284, 0, true);
    blockAt("Bookcase", 803, wall + 190, 811, 346);
    block([0, 1500, wall], [9000, 3000, 30], "#e2d5c4", 0, back);
    block([0, 50, wall + 19], [9000, 100, 29], "#f5edde", 2, back);
    const window = texture(512, 512, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, "#9bd3ef");
      g.addColorStop(1, "#fbf3dc");
      c.fillStyle = g;
      c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 73; i++) {
        c.fillStyle = i < 40 ? "#a5bfae" : "#779986";
        c.beginPath();
        c.arc(
          random() * 512,
          465 - random() * (i < 40 ? 135 : 60),
          27 + random() * 58,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
    });
    block([-715, 1300, wall + 23], [1870, 2170, 15], "#fff", 0, back, window);
    for (let i = 0; i < 5; i++)
      block(
        [-1650 + 467 * i, 1300, wall + 52],
        [35, 2190, 55],
        "#faf3e6",
        3,
        back,
      );
    for (let i = 0; i < 4; i++)
      block(
        [-715, 218 + 721 * i, wall + 52],
        [1900, 37, 59],
        "#faf3e6",
        3,
        back,
      );
    block([-715, 191, wall + 87], [2010, 50, 170], "#fff5de", 4, back);
    const chair = new T.Group();
    chair.position.set(-795, 0, anchor - 80);
    chair.rotation.y = 0.39;
    back.add(chair);
    shade(0, 0, 1330, 1220, 1, chair);
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        cyl([s * 290, 108, t * 270], 28, 216, "#824d2e", chair, 19);
    block([0, 260, 0], [806, 176, 753], "#c75e32", 62, chair, cloth);
    block(
      [0, 603, -285],
      [802, 703, 224],
      "#df713d",
      94,
      chair,
      cloth,
    ).rotation.x = -0.16;
    block([0, 387, 67], [624, 153, 603], "#ee9452", 69, chair, cloth);
    for (const s of [-1, 1])
      block([s * 350, 464, 10], [125, 326, 706], "#d77235", 58, chair, cloth);
    block(
      [88, 604, -76],
      [346, 338, 134],
      "#f6eacf",
      50,
      chair,
      cloth,
    ).rotation.set(-0.25, 0.24, -0.19);
    const rug = texture(1024, 512, (c) => {
      c.fillStyle = "#cfd6c3";
      c.fillRect(0, 0, 1024, 512);
      for (let i = 0; i < 22; i++) {
        c.strokeStyle = i % 2 ? "#72908b" : "#f0e2c0";
        c.lineWidth = 12;
        c.beginPath();
        c.arc(501, 782, 380 + i * 25, 0, Math.PI * 2);
        c.stroke();
      }
    });
    block([0, 1, anchor + 278], [2120, 2, 413], "#fff", 0, back, rug);
    const lamp = 204;
    cyl([lamp, 11, anchor - 420], 142, 22, "#a88553", back);
    cyl([lamp, 712, anchor - 420], 12, 1424, "#b18d58", back);
    cyl([lamp, 1370, anchor - 420], 148, 301, "#ffe4af", back, 220);
    const x = 803;
    block([x, 549, wall + 190], [811, 1098, 346], "#7d4e33", 12, back);
    for (let row = 0; row < 3; row++) {
      const y = row * 350 + 58;
      block([x, y + 156, wall + 364], [748, 307, 2], "#54392c", 0, back);
      let at = x - 365;
      for (let i = 0; i < 13; i++) {
        const h = 157 + random() * 135,
          b = 27 + random() * 26;
        block(
          [at + b / 2, y + h / 2, wall + 378],
          [b - 1, h, 73],
          ["#2f6972", "#eee2c7", "#b75c43", "#79755d", "#c18d59"][
            Math.floor(random() * 5)
          ],
          2,
          back,
        );
        block(
          [at + b / 2, y + h - 32, wall + 416],
          [b - 7, 4, 3],
          "#eec891",
          1,
          back,
        );
        at += b;
      }
      block([x, y - 8, wall + 230], [772, 22, 387], "#8b6143", 3, back);
    }
    plant(633, 0, anchor + 72, 0.9);
    plant(x + 83, 1099, wall + 226, 0.48);
    ball(ballX, behind + 29);
  }
  const course = new T.Group();
  scene.add(course);
  course.visible = false;
  const courseBlocks: Terrain["blocks"] = [];
  // The obstacle course only exists during a driving test. Its extents
  // and positions come from the same dimensions as its colliders.
  const unit = Math.min(270, Math.max(45, Math.max(size.x, size.z) * 0.67));
  const gap = Math.min(Math.max(165, unit * 3.4), terrain.maxZ - behind - unit);
  if (gap > unit * 0.6) {
    for (const sign of [1, -1]) {
      const x = sign === 1 ? 0 : -unit * 1.48,
        z = behind + gap + (sign < 0 ? unit * 2.3 : 0);
      if (z + unit >= terrain.maxZ) continue;
      block(
        [x, unit * 0.5, z],
        [unit, unit, unit],
        sign > 0 ? "#ea6b36" : "#3c92a2",
        unit * 0.09,
        course,
      );
      block(
        [x, unit * 0.54, z],
        [unit * 1.011, unit * 0.19, unit * 1.011],
        "#fff6d6",
        unit * 0.04,
        course,
      );
      shade(x, z, 2 * unit, 1.7 * unit, 0.3, course);
      courseBlocks.push({
        x,
        z,
        halfX: unit * 0.5055,
        halfZ: unit * 0.5055,
        yaw: 0,
        name: sign > 0 ? "Orange block" : "Teal block",
      });
    }
  }
  const contactShadow = shade(
    0,
    0,
    Math.max(104, size.x * 1.5),
    Math.max(78, size.z * 1.35),
  );
  return {
    scene,
    back,
    terrain,
    course,
    courseBlocks,
    contactShadow,
    span:
      desk || kind === "Workshop"
        ? Math.max(245, span * 1.55)
        : Math.max(
            size.y < size.x * 0.8 ? 540 : 830,
            span * (size.y < size.x * 0.8 ? 0.94 : 1.43),
          ),
    minWidth:
      kind === "Workshop"
        ? Math.max(425, span + 260)
        : kind === "Park"
          ? 2 * near + 665
          : desk
            ? Math.max(432, 2 * near + 336)
            : Math.abs(ballX) * 2 + 270,
    dispose() {
      scene.removeFromParent();
      textures.forEach((t) => t.dispose());
      disposeObject(scene);
    },
  };
}
