import type { ModelDesign } from './design-format';
type Part = ModelDesign['items'][number];
type V = Part['size'];
// A 1:10 open-wheel study. Aerodynamic coefficients are inputs for comparison,
// not measurements from a particular car or predictions from the mesh.
export function makeVento(name = 'Vento'): ModelDesign {
  const items: Part[] = [];
  const carbon = '#202631',
    aqua = '#008881',
    yellow = '#fbbd2b',
    cream = '#f4f1de',
    steel = '#bac9d3';
  function part(
    name: string,
    position: V,
    size: V,
    color: string,
    parent?: number,
    extra: Partial<Part> = {},
  ) {
    items.push({
      shape: 'round',
      position,
      size,
      color,
      parent,
      rotation: [0, 0, 0],
      ...extra,
      name,
    });
    return items.length;
  }
  const hull = part(
    'Undertray',
    [0, 10, -22],
    [154, 5, 264],
    carbon,
    undefined,
    {
      shape: 'extrusion',
      outline: [
        [-25, 140],
        [-78, 57],
        [-78, -95],
        [-42, -151],
        [42, -151],
        [78, -95],
        [78, 57],
        [25, 140],
      ],
    },
  );
  part('Safety cell', [0, 16, 20], [58, 30, 212], aqua, hull, { bevel: 11 });
  part('Nose', [0, 19, 178], [46, 18, 158], aqua, hull, {
    shape: 'extrusion',
    outline: [
      [-23, -79],
      [-12, 68],
      [-8, 79],
      [8, 79],
      [12, 68],
      [23, -79],
    ],
  });
  part('Nose pinstripe', [0, 28, 179], [7, 1, 150], yellow, hull);
  part('Front plane', [0, 2, 258], [196, 4, 43], carbon, hull, {
    rotation: [9, 0, 0],
  });
  part('Front flap', [0, 9, 246], [188, 3, 21], yellow, hull, {
    rotation: [15, 0, 0],
  });
  part('Engine fairing', [0, 27, -69], [52, 54, 178], aqua, hull, {
    shape: 'dome',
    layer: 'cover',
  });
  part('Air intake', [0, 55, -29], [25, 21, 42], aqua, hull);
  part('Inlet', [0, 55, -7], [18, 15, 4], carbon, hull);
  part('Cockpit', [0, 32, 33], [38, 8, 70], carbon, hull, { bevel: 4 });
  part('Helmet', [0, 43, 20], [29, 30, 32], yellow, hull, { shape: 'ball' });
  part('Visor', [0, 44, 27], [29, 14, 24], carbon, hull, { shape: 'ball' });
  part('Halo', [0, 56, 28], [47, 3, 66], carbon, hull, { shape: 'ring' });
  part('Halo front post', [0, 44, 60], [4, 26, 4], carbon, hull);
  part('Transmission', [0, 16, -177], [27, 28, 95], carbon, hull);
  part('Rear foil', [0, 71, -203], [118, 5, 48], carbon, hull, {
    rotation: [16, 0, 0],
  });
  part('Upper flap', [0, 86, -219], [119, 4, 24], yellow, hull, {
    rotation: [21, 0, 0],
    hinge: { id: 1, axis: 'x', label: 'Flap', limit: 18 },
  });
  const yaw = { id: 2, axis: 'y' as const, label: 'Steering', limit: 22 };
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'Right' : 'Left';
    part(k + ' sidepod', [s * 46, 15, -8], [57, 31, 152], aqua, hull, {
      shape: 'extrusion',
      layer: 'cover',
      outline: [
        [0, 76],
        [s * 49, 76],
        [s * 57, 44],
        [s * 22, -76],
        [0, -76],
      ],
    });
    part(k + ' radiator', [s * 49, 18, 69], [38, 16, 4], carbon, hull);
    part(k + ' accent', [s * 59, 30, 28], [9, 2, 74], cream, hull, {
      rotation: [0, s * 10, 0],
    });
    part(k + ' halo brace', [s * 18, 44, 4], [4, 26, 6], carbon, hull);
    part(k + ' front endplate', [s * 97, 10, 261], [4, 21, 41], aqua, hull);
    part(k + ' rear endplate', [s * 60, 70, -203], [4, 38, 57], aqua, hull);
    part(k + ' wing support', [s * 10, 50, -204], [4, 46, 18], carbon, hull);
    for (const rear of [true, false]) {
      const id = k + (rear ? ' rear' : ' front');
      const z = rear ? -163 : 185;
      for (const t of [-1, 1]) {
        part(
          id + ' wishbone ' + t,
          [s * 43, 23, z + t * 12],
          [58, 4, 5],
          carbon,
          hull,
          { rotation: [0, 22 * t * s, 0] },
        );
      }
      const knuckle = part(
        id + ' upright',
        [s * 68, 26, z],
        [8, 21, 9],
        steel,
        hull,
        { hinge: rear ? undefined : yaw, layer: 'equipment' },
      );
      // The upright pivots with the wheel. End the spindle at the inner
      // face of the hub and clear the wishbones through the full lock.
      const offset = rear ? 32 : 28;
      const span = offset - (rear ? 20 : 16.5);
      part(
        id + ' spindle',
        [(s * span) / 2, 0, 0],
        [6, span, 6],
        steel,
        knuckle,
        {
          shape: 'cylinder',
          rotation: [0, 0, 90],
          layer: 'equipment',
        },
      );
      const tyre = part(
        id + ' slick',
        [s * offset, 0, 0],
        [72, rear ? 38 : 31, 72],
        '#1a1b21',
        knuckle,
        {
          shape: 'cylinder',
          rotation: [0, 0, 90],
          layer: 'equipment',
          motion: {
            signal: 'motor',
            channel: 0,
            effect: 'spin',
            axis: 'y',
            reverse: true,
            drive: true,
          },
        },
      );
      part(id + ' wheel', [0, 0, 0], [46, rear ? 39 : 32, 46], steel, tyre, {
        shape: 'cylinder',
        layer: 'equipment',
      });
      part(
        id + ' sidewall band',
        [0, -s * (rear ? 19.4 : 15.9), 0],
        [60, 0.65, 60],
        yellow,
        tyre,
        { shape: 'ring', layer: 'equipment' },
      );
      part(id + ' hub', [0, 0, 0], [38, rear ? 40 : 33, 38], carbon, tyre, {
        shape: 'cylinder',
        layer: 'equipment',
      });
    }
  }
  return {
    name,
    items,
    kind: 'model',
    version: 1,
    study: {
      kind: 'aero',
      inputs: {
        speed: 25,
        area: 0.015,
        liftArea: 0.015,
        Cl: -1.4,
        Cd: 0.8,
        length: 0.503,
      },
    },
  };
}
