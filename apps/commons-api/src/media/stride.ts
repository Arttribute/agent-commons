import type { ModelDesign } from './design-format';

type Part = ModelDesign['items'][number];
type Vec = Part['size'];
type Cable = NonNullable<ModelDesign['links']>[number];

// Independent, editable study. Dimensions are millimetres. Modules are
// envelopes, and the links describe harness functions, not pin assignments.
export function makeStride(name = 'Stride'): ModelDesign {
  const items: Part[] = [],
    centres: Vec[] = [],
    links: Cable[] = [];
  const white = '#fffaf0',
    lagoon = '#0b807d',
    apricot = '#ff9b50',
    mint = '#70e3c1',
    steel = '#bdcdd1',
    graphite = '#293445',
    black = '#15192b',
    green = '#13775f';
  function part(
    name: string,
    at: Vec,
    size: Vec,
    color: string,
    parent?: number,
    extra: Partial<Part> = {},
  ) {
    const position = parent
      ? (at.map((v, i) => +(v - centres[parent - 1][i]).toFixed(3)) as Vec)
      : // The sole pads sit 25 mm below the pelvis drawing datum.
        ([at[0], at[1] + 25, at[2]] as Vec);
    centres.push(at);
    items.push({
      name,
      position,
      size,
      parent,
      shape: 'round',
      rotation: [0, 0, 0],
      color,
      bevel: Math.min(3, Math.min(...size) * 0.2),
      layer: 'frame',
      ...extra,
    });
    return items.length;
  }
  const cover = { layer: 'cover' as const },
    hw = { layer: 'equipment' as const };
  function ports(ids: string, at: Vec, axis = 0, step = 4) {
    return ids.split(' ').map((id, i) => ({
      id,
      offset: at.map(
        (v, k) => +(v + (k === axis ? step * i : 0)).toFixed(3),
      ) as Vec,
    }));
  }
  function lead(from: string, to: string, color: Cable['color'] = 'blue') {
    links.push({ from, to, color });
  }
  const belt = part(
    'Pelvis · crossmember',
    [0, 407, 0],
    [136, 14, 68],
    lagoon,
    undefined,
    { detail: 'plate' },
  );
  const core = part(
    'Torso · hollow chassis',
    [0, 483, 0],
    [136, 138, 98],
    white,
    belt,
    { detail: 'sleeve', bevel: 21, ...cover },
  );
  part('Chest · service panel', [0, 483, 51], [135, 137, 4], white, core, {
    detail: 'plate',
    bevel: 20,
    ...cover,
  });
  part('Back · access panel', [0, 483, -51], [135, 137, 4], lagoon, core, {
    detail: 'plate',
    bevel: 20,
    ...cover,
  });
  part('Chest · bezel', [0, 510, 54], [30, 2, 30], lagoon, core, {
    shape: 'cylinder',
    rotation: [90, 0, 0],
    ...cover,
  });
  part('Chest · indicator', [0, 510, 55.5], [24, 1.2, 24], mint, core, {
    shape: 'cylinder',
    rotation: [90, 0, 0],
    ...cover,
  });
  for (const s of [-1, 1]) {
    part(
      'Frame · ' + (s > 0 ? 'left' : 'right') + ' rail',
      [s * 58, 483, 0],
      [6, 130, 68],
      steel,
      core,
      { bevel: 1 },
    );
    for (let j = 0; j < 4; j++)
      part(
        'Air slot ' + s + ' · ' + (j + 1),
        [s * 49, 442 + j * 6, 53.5],
        [14, 2, 1],
        graphite,
        core,
        { ...cover },
      );
  }
  const head = part('Neck · riser', [0, 560, 0], [46, 16, 46], graphite, core, {
    shape: 'cylinder',
  });
  const shell = part(
    'Head · removable housing',
    [0, 611, 0],
    [102, 86, 90],
    lagoon,
    head,
    { detail: 'sleeve', bevel: 25, ...cover },
  );
  part('Head · back cap', [0, 611, -47], [101, 85, 4], mint, shell, {
    detail: 'plate',
    bevel: 24,
    ...cover,
  });
  part('Face · sensor visor', [0, 611, 47], [100, 84, 4], white, shell, {
    detail: 'mask',
    bevel: 23,
    ...cover,
  });
  // The range transducers are the two eyes. Leave their apertures
  // completely clear. The curved smile and cheek pads sit on the faceplate.
  const smile: number[][] = [];
  for (let x = -1; x <= 1.001; x += 0.125) smile.push([x, 1 - x * x]);
  for (let x = 1; x >= -1.001; x -= 0.125) smile.push([x, 1.55 - x * x]);
  part('Face · smile inlay', [0, 582, 50], [20, 2, 9], black, shell, {
    shape: 'extrusion',
    outline: smile as [number, number][],
    rotation: [90, 0, 0],
    ...cover,
  });
  for (const s of [-1, 1]) {
    part(
      s > 0 ? 'Left cheek' : 'Right cheek',
      [s * 31, 588, 50],
      [12, 5, 2],
      '#ff9476',
      shell,
      { bevel: 2, ...cover },
    );
    part(
      s > 0 ? 'Left ear cushion' : 'Right ear cushion',
      [s * 59, 608, 0],
      [40, 11, 40],
      mint,
      shell,
      {
        shape: 'dome',
        rotation: [0, 0, -s * 90],
        ...cover,
      },
    );
    part(
      s > 0 ? 'Left ear cap' : 'Right ear cap',
      [52.25 * s, 608, 0],
      [42, 2.5, 42],
      graphite,
      shell,
      { shape: 'cylinder', rotation: [0, 0, 90], ...cover },
    );
  }
  part('CAM · Camera Module 3', [0, 631, 43], [25, 24, 15], green, shell, {
    detail: 'optic',
    contacts: ports('CAM', [0, 0, -7]),
    ...hw,
  });
  part('U1 · HC-SR04P', [0, 599, 41], [45, 20, 18], green, shell, {
    detail: 'range',
    contacts: ports('ECHO', [0, 0, -9]),
    ...hw,
  });
  part('E1 · latching stop input', [0, 654, 0], [25, 30, 25], apricot, shell, {
    shape: 'cylinder',
    contacts: ports('STOP', [0, -15, 0]),
    ...hw,
  });
  part('A1 · Raspberry Pi 5', [0, 508, -33], [85, 56, 19], green, core, {
    detail: 'processor',
    contacts: ports('CIN CSI IO I2C USB PWM', [-32, 26, 0], 0, 12),
    ...hw,
  });
  part('B1 · BNO055 orientation', [0, 471, -30], [26, 16, 5], lagoon, core, {
    detail: 'pcb',
    contacts: ports('IMU', [0, 7, 0]),
    ...hw,
  });
  part('B2 · USB bus adapter', [-24, 519, 25], [52, 37, 12], lagoon, core, {
    detail: 'pcb',
    contacts: ports('DATA SLA SRA SLL SRL', [-16, -17, 0], 0, 8),
    ...hw,
  });
  part('B3 · gripper PWM board', [26, 487, 26], [46, 24, 8], green, core, {
    detail: 'pcb',
    contacts: ports('PWI GL GR GPW', [-16, -11, 0], 0, 10),
    ...hw,
  });
  part('V1 · logic converter', [26, 521, 27], [42, 31, 17], graphite, core, {
    detail: 'pcb',
    contacts: ports('VIN VOUT', [-9, 15, 0], 0, 18),
    ...hw,
  });
  part(
    'V2 · protected distribution',
    [-28, 482, 22],
    [40, 24, 15],
    graphite,
    core,
    {
      detail: 'pcb',
      contacts: ports('INPUT EN LOGIC AUX LA RA LL RL', [-17, -11, 0], 0, 5),
      ...hw,
    },
  );
  part(
    'P1 · 3S 2200 mAh envelope',
    [0, 439, 0],
    [106, 35, 28],
    '#e1a442',
    core,
    { detail: 'battery', contacts: ports('BAT', [-50, 0, 0]), ...hw },
  );

  lead('BAT', 'INPUT', 'red');
  lead('STOP', 'EN', 'orange');
  lead('LOGIC', 'VIN', 'red');
  lead('VOUT', 'CIN', 'red');
  lead('CSI', 'CAM', 'green');
  lead('IO', 'ECHO', 'yellow');
  lead('I2C', 'IMU', 'green');
  lead('USB', 'DATA');
  lead('PWM', 'PWI', 'green');
  lead('AUX', 'GPW', 'orange');
  // Rotating members pivot about the drive axes. Product dimensions and
  // routing allowances must be confirmed on the actual hardware.
  function motor(
    parent: number,
    id: number,
    label: string,
    at: Vec,
    axis: 'x' | 'y' | 'z',
    side: number,
    prev: string,
    feed?: string,
  ) {
    const [x, y, z] = at,
      tag = 'M' + String(id).padStart(2, '0');
    const dim: Vec =
      axis === 'x' ? [40, 40, 21] : axis === 'z' ? [21, 40, 40] : [40, 40, 21];
    part(tag + ' · ' + label + ' ST3215', at, dim, graphite, parent, {
      ...hw,
      detail: axis === 'x' ? 'busX' : axis === 'z' ? 'busZ' : 'busY',
      contacts: ports(tag + ' ' + tag + 'P', [-6, -6, -dim[2] / 2], 0, 10),
    });
    lead(prev, tag, 'violet');
    lead(feed ?? prev + 'P', tag + 'P', 'red');
    const v: Vec =
      axis === 'x'
        ? [23 * side, 0, 0]
        : axis === 'y'
          ? [0, -23, 0]
          : [0, 0, 23];
    const center: Vec = [x + v[0], y + v[1], z + v[2]];
    const rotor = part(
      tag + ' · ' + label + ' hub',
      center,
      axis === 'x' ? [6, 24, 24] : axis === 'z' ? [24, 24, 6] : [24, 6, 24],
      steel,
      parent,
      {
        detail: 'hub',
        ...hw,
        metal: 0.38,
        hinge: { id, axis },
        pivot: v.map((a) => -a) as Vec,
      },
    );
    return rotor;
  }
  for (const side of [-1, 1]) {
    const sideName = side > 0 ? 'Left' : 'Right',
      code = side > 0 ? 'L' : 'R';
    function label(s: string) {
      return sideName + ' ' + s;
    }
    const x = side * 98;
    const m = side > 0 ? 13 : 16;
    const shoulder = motor(
      core,
      m,
      label('shoulder'),
      [x, 526, 0],
      'x',
      side,
      'S' + code + 'A',
      code + 'A',
    );
    part(
      label('shoulder cradle'),
      [side * 73, 526, 0],
      [10, 38, 35],
      apricot,
      core,
      { bevel: 2 },
    );
    part(label('shoulder guard'), [x, 526, 0], [40, 46, 28], mint, core, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    part(
      label('shoulder link'),
      [side * 127, 502, 0],
      [6, 70, 29],
      white,
      shoulder,
      { detail: 'strut' },
    );
    const roll = motor(
      shoulder,
      m + 1,
      label('arm roll'),
      [x, 473, 0],
      'z',
      side,
      'M' + m,
    );
    part(label('arm roll cage'), [x, 473, 0], [52, 46, 40], white, shoulder, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    part(label('upper arm'), [x, 418, 0], [38, 38, 38], white, roll, {
      detail: 'sleeve',
      bevel: 10,
    });
    part(label('shoulder strap'), [x, 452, 29], [28, 65, 6], white, roll, {
      detail: 'strut',
    });
    const elbow = motor(
      roll,
      m + 2,
      label('elbow'),
      [x, 376, 0],
      'x',
      side,
      'M' + (m + 1),
    );
    part(label('elbow cage'), [x, 376, 0], [40, 46, 28], white, roll, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    part(label('elbow link'), [127 * side, 351, 0], [6, 74, 27], white, elbow, {
      detail: 'strut',
    });
    part(label('forearm'), [x, 315, 0], [52, 60, 39], white, elbow, {
      detail: 'sleeve',
      bevel: 7,
    });
    part(label('wrist cuff'), [x, 282, 0], [48, 6, 38], lagoon, elbow);
    part(label('palm'), [x, 269, 0], [41, 20, 24], graphite, elbow);
    const id = side > 0 ? 19 : 20;
    part(
      'M' + id + ' · ' + label('thumb MG90S'),
      [x, 301, 0],
      [24, 24, 13],
      graphite,
      elbow,
      { detail: 'micro', ...hw, contacts: ports('M' + id, [0, 0, -6]) },
    );
    lead('G' + code, 'M' + id, 'yellow');
    part(
      label('thumb link'),
      [x - 15 * side, 280, 13],
      [6, 41, 4],
      steel,
      elbow,
    );
    part(
      label('thumb'),
      [x - side * 18, 232.5, 0],
      [12, 43, 25],
      apricot,
      elbow,
      {
        detail: 'grip',
        hinge: { id, axis: 'z' },
        pivot: [0, 31.5, 0],
      },
    );
    part(
      label('thumb pin'),
      [x - side * 18, 264, 14],
      [10, 6, 10],
      steel,
      elbow,
      { shape: 'cylinder', rotation: [90, 0, 0], ...hw },
    );
    for (let i = -1; i <= 1; i++)
      part(
        label('finger ' + (i + 2)),
        [x + side * 15, 236, i * 10],
        [13, 46, 8],
        white,
        elbow,
        { detail: 'grip' },
      );
    const a = side > 0 ? 1 : 7,
      hipX = side * 36;
    function prev(offset: number) {
      return 'M' + String(a + offset - 1).padStart(2, '0');
    }
    const yaw = motor(
      belt,
      a,
      label('hip yaw'),
      [hipX, 380, 0],
      'y',
      side,
      'S' + code + 'L',
      code + 'L',
    );
    part(label('hip socket'), [hipX, 380, 0], [50, 40, 40], apricot, belt, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    const hip = motor(
      yaw,
      a + 1,
      label('hip roll'),
      [hipX, 325, 0],
      'z',
      side,
      prev(1),
    );
    part(label('hip roll cradle'), [hipX, 325, 0], [28, 46, 40], lagoon, yaw, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    part(label('pelvic yoke'), [hipX, 298.5, 29], [32, 82, 6], apricot, hip, {
      detail: 'strut',
    });
    const thigh = motor(
      hip,
      a + 2,
      label('hip pitch'),
      [hipX, 272, 0],
      'x',
      side,
      prev(2),
    );
    part(label('hip pitch cage'), [hipX, 272, 0], [40, 46, 28], lagoon, hip, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    function limb(title: string, y: number, parent: number) {
      for (const s of [-1, 1])
        part(
          label(title + (s === side ? ' · outer' : ' · inner')),
          [hipX + s * 29, y, 0],
          [6, 128, 31],
          white,
          parent,
          { detail: 'strut' },
        );
      part(
        label(title + ' · bridge'),
        [hipX, y - 6, 0],
        [52, 41, 39],
        white,
        parent,
        { detail: 'sleeve', bevel: 10 },
      );
      part(
        label(title + ' · trim'),
        [hipX, y, 20],
        [34, 8, 2],
        lagoon,
        parent,
        {
          ...cover,
        },
      );
    }
    limb('thigh', 221, thigh);
    const shin = motor(
      thigh,
      a + 3,
      label('knee'),
      [hipX, 170, 0],
      'x',
      side,
      prev(3),
    );
    part(label('knee housing'), [hipX, 170, 0], [40, 46, 40], white, thigh, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    for (const s of [-1, 1])
      part(
        label('shin ' + (s === side ? 'outer' : 'inner')),
        [hipX + s * 23, 119, 0],
        [5, 74, 28],
        white,
        shin,
        { detail: 'strut' },
      );
    part(label('shin guard'), [hipX, 114, 0], [41, 40, 43], white, shin, {
      detail: 'sleeve',
      bevel: 10,
    });
    const ankle = motor(
      shin,
      a + 4,
      label('ankle pitch'),
      [hipX, 68, 0],
      'x',
      side,
      prev(4),
    );
    part(label('ankle housing'), [hipX, 68, 0], [40, 46, 28], lagoon, shin, {
      detail: 'sleeve',
      bevel: 8,
      ...cover,
    });
    part(
      label('ankle fork'),
      [hipX + side * 29, 42, 0],
      [6, 78, 28],
      lagoon,
      ankle,
      { detail: 'strut' },
    );
    const foot = motor(
      ankle,
      a + 5,
      label('ankle roll'),
      [hipX, 16, 0],
      'z',
      side,
      prev(5),
    );
    part(
      label('ankle roll cradle'),
      [hipX, 16, 0],
      [28, 46, 40],
      lagoon,
      ankle,
      {
        detail: 'sleeve',
        bevel: 8,
        ...cover,
      },
    );
    part(label('toe brace'), [hipX, 6, 29], [30, 40, 6], lagoon, foot, {
      detail: 'strut',
    });
    part(label('foot'), [hipX, -18.5, 14], [66, 9, 112], lagoon, foot, {
      detail: 'sole',
      bevel: 12,
    });
    part(label('sole pad'), [hipX, -24, 14], [65, 2, 111], apricot, foot, {
      detail: 'sole',
      bevel: 12,
    });
  }
  return { version: 1, kind: 'model', name, rig: 'stride-v1', items, links };
}
