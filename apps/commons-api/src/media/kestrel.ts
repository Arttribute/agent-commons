import { electronicModel } from './electronic-parts';
import type { ModelDesign } from './design-format';
type Part = ModelDesign['items'][number];
type Vec = Part['position'];
type Hinge = NonNullable<Part['hinge']>;
type Cable = NonNullable<ModelDesign['links']>[number];
const ink = '#1c3044',
  trim = '#ec6243',
  mint = '#009c97',
  steel = '#b6c7cc',
  shell = '#faf2df',
  rubber = '#192026',
  brass = '#e5b661';
const electronics = { layer: 'equipment' as const };
const cover = { layer: 'cover' as const };
const axle: Vec = [0, 0, 90];
const cross: Vec = [90, 0, 0];
function joint(
  id: number,
  axis: Hinge['axis'],
  label: string,
  limit: number,
  gain = 1,
  effect: Hinge['effect'] = 'turn',
): Hinge {
  return { id, axis, label, limit, gain, effect };
}
function parts() {
  const items: Part[] = [],
    links: Cable[] = [];
  // Local coordinates, one-based parent indices. X transverse, Y up, +Z nose.
  function add(
    name: string,
    position: Vec,
    size: Vec,
    color: string,
    parent?: number,
    options: Partial<Part> = {},
  ) {
    items.push({
      name,
      shape: 'round',
      position,
      size,
      color,
      rotation: [0, 0, 0],
      layer: 'frame',
      parent,
      ...options,
    });
    return items.length;
  }
  function port(n: number, id: string, offset: Vec = [0, 0, 0]) {
    const p = items[n - 1];
    (p.contacts ??= []).push({ id, offset });
  }
  function link(
    a: number,
    from: string,
    b: number,
    to: string,
    color: Cable['color'] = 'yellow',
  ) {
    port(a, from);
    port(b, to);
    links.push({ from, to, color });
  }
  function radio(origin: Vec, quad: boolean) {
    const r = add(
      'TX · hand controller',
      origin,
      [162, 39, 101],
      ink,
      undefined,
      { bevel: 13, flightRole: 'remote', ...electronics },
    );
    add('Transmitter face', [0, 20, 0], [156, 6, 96], steel, r, {
      ...cover,
      bevel: 3,
    });
    add('Link display', [0, 24, 21], [46, 3, 32], ink, r, electronics);
    for (let j = 0; j < 4; j++)
      add(
        'Signal bar ' + (j + 1),
        [-15 + j * 6, 26, 26 - j],
        [3, 1.5, 4 + j * 3],
        mint,
        r,
        electronics,
      );
    add('Antenna', [0, 1, -78], [8, 64, 8], rubber, r, {
      shape: 'cylinder',
      rotation: cross,
      ...electronics,
    });
    for (const side of [-1, 1]) {
      const left = side < 0,
        k = left ? 'Left' : 'Right',
        x = side * 47;
      add(k + ' grip', [side * 61, -1, 26], [37, 49, 90], rubber, r, {
        rotation: [0, -side * 9, 0],
        bevel: 16,
        ...electronics,
      });
      add(k + ' gimbal', [x, 24, -5], [48, 5, 48], rubber, r, {
        shape: 'cylinder',
        ...electronics,
      });
      add(k + ' gimbal rim', [x, 27, -5], [48, 3, 48], mint, r, {
        shape: 'ring',
        ...electronics,
      });
      const base = add(
        k + ' stick · lateral',
        [x, 26, -5],
        [13, 9, 13],
        steel,
        r,
        {
          shape: 'ball',
          hinge: joint(left ? 4 : 2, 'z', left ? 'Yaw' : 'Roll', 25, -0.6),
          ...electronics,
        },
      );
      const stick = add(
        k + ' stick · vertical',
        [0, 12, 0],
        [5, 25, 5],
        steel,
        base,
        {
          shape: 'cylinder',
          pivot: [0, -12, 0],
          hinge: joint(
            left ? 1 : 3,
            'x',
            left ? 'Throttle' : 'Pitch',
            left ? 100 : 25,
            left ? -0.22 : 0.65,
          ),
          ...electronics,
        },
      );
      add(k + ' stick cap', [0, 13, 0], [12, 7, 12], trim, stick, {
        shape: 'cylinder',
        ...electronics,
      });
    }
    if (!quad)
      add('Flap lever', [0, 32, -21], [4, 21, 6], ink, r, {
        pivot: [0, -10, 0],
        hinge: joint(5, 'x', 'Flaps', 25),
        ...electronics,
      });
  }
  return { items, links, add, link, radio };
}

// These are original concept geometries. Masses and propulsion data are
// illustrative priors, replace them with measured values for a specific build.
export function makeKestrel(name = 'Kestrel'): ModelDesign {
  const { items, links, add, link, radio } = parts();
  const body = add('Keel', [0, 71, 41], [58, 8, 330], ink, undefined, {
    massG: 32,
  });
  const board = add(
    'Receiver · 5 channels',
    [0, 15, 3],
    [34, 12, 45],
    mint,
    body,
    { detail: 'pcb', massG: 14, ...electronics },
  );
  const battery = add('Energy pack', [0, 24, 89], [39, 32, 84], ink, body, {
    ...electronics,
    detail: 'battery',
    massG: 120,
  });
  const esc = add('Speed controller', [0, 24, 151], [37, 14, 32], mint, body, {
    ...electronics,
    detail: 'pcb',
    massG: 22,
  });
  link(battery, 'PWR', esc, 'VIN', 'red');
  link(esc, 'CTRL', board, 'RX1');
  add('Firewall', [0, 32, 166], [68, 61, 8], steel, body, { massG: 9 });
  add('Drive shaft', [0, 32, 206], [6, 18, 6], steel, body, {
    shape: 'cylinder',
    rotation: cross,
    ...electronics,
  });
  const motor = add('Drive motor', [0, 32, 188], [49, 36, 49], trim, body, {
    ...electronics,
    shape: 'cylinder',
    rotation: cross,
    massG: 47,
  });
  link(motor, 'DRV', esc, 'OUT', 'orange');
  const hub = add('Propeller hub', [0, 32, 214], [19, 19, 16], ink, body, {
    shape: 'ball',
    flightRole: 'propeller',
    massG: 8,
    hinge: joint(1, 'z', 'Throttle', 100, 1, 'spin'),
    ...electronics,
  });
  add('Spinner', [0, 0, 17], [28, 29, 28], shell, hub, {
    rotation: cross,
    shape: 'cone',
    ...electronics,
  });
  add('Receiver hatch', [0, 62, 91], [68, 9, 144], shell, body, {
    ...cover,
    bevel: 4,
  });
  add('Cockpit glass', [0, 65, 95], [64, 40, 108], ink, body, {
    ...cover,
    shape: 'dome',
  });
  add('Rear fairing', [0, 52, -96], [64, 21, 68], shell, body, {
    ...cover,
    bevel: 7,
  });
  add('Main spar', [0, 56, -1], [488, 12, 14], brass, body, { massG: 38 });
  add('Tail boom', [0, 23, -218], [26, 40, 220], ink, body, { massG: 26 });
  add('Tail post', [0, 23, -319], [28, 42, 36], mint, body, { massG: 10 });
  const tail = add('Tailplane', [0, 43, -293], [306, 7, 57], shell, body, {
    flightRole: 'tail',
    massG: 16,
    shape: 'extrusion',
    outline: [
      [-153, -28],
      [153, -28],
      [147, -5],
      [48, 28],
      [-48, 28],
      [-147, -5],
    ],
  });
  add('Elevator', [0, 0, -42], [292, 6, 26], mint, tail, {
    pivot: [0, 0, 13],
    hinge: joint(3, 'x', 'Pitch', 20),
  });
  const fin = add('Fin', [0, 105, -293], [115, 7, 66], trim, body, {
    shape: 'extrusion',
    flightRole: 'fin',
    massG: 10,
    rotation: axle,
    outline: [
      [0, -33],
      [115, -33],
      [115, -11],
      [19, 33],
      [0, 33],
    ],
  });
  add('Fin stripe', [29, 0, -4], [14, 7.6, 30], shell, fin);
  add('Rudder', [0, 105, -339], [7, 112, 25], ink, body, {
    pivot: [0, 0, 12.5],
    hinge: joint(4, 'y', 'Yaw', 25),
  });
  add('Tail skid', [0, -15, -276], [8, 91, 12], ink, body, {
    rotation: [24, 0, 0],
  });
  add('Tail wheel', [0, -59, -295], [24, 10, 24], rubber, body, {
    ...electronics,
    shape: 'cylinder',
    rotation: axle,
  });
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'Starboard' : 'Port';
    add(k + ' prop blade', [s * 47, 0, 0], [89, 5, 16], ink, hub, {
      ...electronics,
      shape: 'extrusion',
      rotation: [s * 66, 0, 0],
      outline: [
        [0, 6],
        [58, 0],
        [89, 9],
        [87, 14],
        [57, 16],
        [0, 12],
      ],
    });
    add(k + ' side skin', [s * 31, 30, 21], [5, 60, 284], shell, body, {
      ...cover,
    });
    add(k + ' racing stripe', [s * 34, 21, 29], [1.5, 9, 254], mint, body, {
      ...cover,
    });
    const wing = add(
      k + ' wing',
      [s * 243, 69, -8],
      [424, 13, 146],
      shell,
      body,
      {
        shape: 'extrusion',
        ...cover,
        massG: 68,
        flightRole: 'wing',
        outline: [
          [0, -72],
          [s * 416, -72],
          [s * 424, -51],
          [s * 424, 27],
          [s * 401, 50],
          [s * 50, 74],
          [0, 74],
        ],
      },
    );
    add(k + ' tip', [s * 186, 6.6, -9], [33, 1, 122], trim, wing, { ...cover });
    add(k + ' band', [s * 152, 6.7, -4], [15, 1, 132], ink, wing, { ...cover });
    add(k + ' winglet', [s * 208, 21, -18], [5, 38, 97], mint, wing, {
      ...cover,
      rotation: [0, 0, -s * 10],
    });
    add(k + ' aileron', [s * 92, 0, -89], [217, 8, 31], mint, wing, {
      pivot: [0, 0, 15.5],
      hinge: joint(2, 'x', 'Roll', 22, -s),
    });
    add(k + ' flap', [-s * 116, 0, -89], [182, 8, 31], trim, wing, {
      pivot: [0, 0, 15.5],
      hinge: joint(5, 'x', 'Flaps', 25, -1),
    });
    add(k + ' outer spar', [s * 229, 55, -1], [337, 8, 13], brass, body, {
      massG: 12,
    });
    const unit = add(
      k + ' aileron servo',
      [s * 261, 51, -51],
      [24, 19, 13],
      ink,
      body,
      { ...electronics, detail: 'micro', massG: 10 },
    );
    const flap = add(
      k + ' flap servo',
      [s * 127, 51, -51],
      [24, 19, 13],
      ink,
      body,
      { ...electronics, detail: 'micro', massG: 10 },
    );
    const rear = add(
      k + ' ' + (s < 0 ? 'pitch' : 'yaw') + ' servo',
      [s * 12, 23, -103],
      [19, 22, 11],
      ink,
      body,
      { ...electronics, detail: 'micro', massG: 10 },
    );
    link(unit, 'AIL' + (s + 2), board, 'AR' + (s + 2), 'orange');
    link(flap, 'FLP' + (s + 2), board, 'FR' + (s + 2), 'green');
    link(rear, 'SV' + (s + 2), board, 'RC' + (s + 2), 'blue');
    add(k + ' landing strut', [s * 52, -24, 59], [7, 81, 13], steel, body, {
      rotation: [0, 0, s * 48],
      massG: 8,
    });
    add(k + ' tyre', [s * 88, -47, 59], [48, 18, 48], rubber, body, {
      ...electronics,
      shape: 'cylinder',
      rotation: axle,
      massG: 12,
    });
    add(k + ' wheel hub', [s * 88, -47, 59], [23, 19, 23], brass, body, {
      ...electronics,
      shape: 'cylinder',
      rotation: axle,
    });
  }
  radio([303, 25, 245], false);
  return electronicModel({
    kind: 'model',
    name,
    version: 1,
    items,
    links,
    rig: 'kestrel-v1',
    flight: {
      type: 'plane',
      massG: 690,
      thrustN: 6.4,
      powerW: 125,
      energyWh: 14.4,
      drag: 0.043,
      stallDeg: 14,
      liftSlope: 4.8,
      pitchSpeed: 26,
    },
  });
}

export function makeSwift(name = 'Swift'): ModelDesign {
  const { items, links, add, link, radio } = parts();
  const frame = add(
    'Centre deck',
    [0, 41.5, 0],
    [114, 6, 134],
    ink,
    undefined,
    {
      bevel: 3,
      massG: 62,
    },
  );
  const fc = add('Flight controller', [0, 14, -25], [42, 15, 40], mint, frame, {
    detail: 'pcb',
    ...electronics,
    massG: 25,
  });
  const battery = add(
    'Battery envelope',
    [0, -17, 0],
    [44, 28, 100],
    ink,
    frame,
    { detail: 'battery', ...electronics, massG: 178 },
  );
  link(battery, 'PWR', fc, 'VIN', 'red');
  add('Service cover', [0, 28, 0], [105, 16, 124], shell, frame, {
    ...cover,
    bevel: 7,
    massG: 24,
  });
  add('Heading mark', [0, 36, 25], [46, 1, 47], trim, frame, {
    ...cover,
    shape: 'extrusion',
    outline: [
      [-23, -22],
      [0, 0],
      [23, -22],
      [0, 25],
    ],
  });
  add('Front camera', [0, 7, 66], [34, 30, 18], rubber, frame, {
    ...electronics,
    detail: 'optic',
    massG: 14,
  });
  for (const s of [-1, 1]) {
    add(
      (s < 0 ? 'Right' : 'Left') + ' skid',
      [s * 38, -37, 0],
      [7, 9, 114],
      rubber,
      frame,
      { massG: 6 },
    );
    for (const t of [-1, 1]) {
      const k = (t > 0 ? 'Front ' : 'Rear ') + (s < 0 ? 'right' : 'left'),
        n = 1 + (s + 1) / 2 + (t + 1);
      const x = s * 121,
        z = t * 121,
        reverse = s * t;
      add(k + ' skid post', [s * 38, -20, t * 39], [8, 35, 9], steel, frame);
      add(k + ' arm', [s * 74, 4, t * 74], [17, 11, 149], ink, frame, {
        rotation: [0, 45 * s * t, 0],
        massG: 17,
      });
      const esc = add(
        k + ' ESC',
        [s * 73, 12, t * 73],
        [15, 7, 36],
        mint,
        frame,
        {
          ...electronics,
          detail: 'pcb',
          rotation: [0, 45 * s * t, 0],
          massG: 10,
        },
      );
      const motor = add(
        k + ' motor',
        [x, 23, z],
        [30, 27, 30],
        t > 0 ? trim : steel,
        frame,
        { ...electronics, shape: 'cylinder', massG: 29 },
      );
      link(fc, 'PWM' + n, esc, 'ESC' + n, 'yellow');
      link(esc, 'AC' + n, motor, 'M' + n, 'blue');
      const hub = add(k + ' rotor', [x, 42, z], [14, 10, 14], rubber, frame, {
        ...electronics,
        flightRole: 'propeller',
        shape: 'cylinder',
        massG: 6,
        rotation: [0, n * 28, 0],
        hinge: joint(1, 'y', 'Throttle', 100, reverse, 'spin'),
      });
      for (const dir of [-1, 1])
        add(
          k + ' blade ' + (dir < 0 ? 'A' : 'B'),
          [dir * 50, 0, 0],
          [94, 4, 19],
          t > 0 ? trim : ink,
          hub,
          {
            ...electronics,
            rotation: [dir * reverse * 11, 0, 0],
            shape: 'extrusion',
            outline: [
              [0, 4],
              [75, 0],
              [94, 11],
              [89, 18],
              [43, 19],
              [0, 10],
            ],
          },
        );
    }
  }
  radio([332, 25, 46], true);
  return electronicModel({
    kind: 'model',
    name,
    version: 1,
    items,
    links,
    rig: 'swift-v1',
    flight: {
      type: 'quad',
      massG: 620,
      thrustN: 4.5,
      powerW: 72,
      energyWh: 17.8,
      drag: 0.95,
    },
  });
}
