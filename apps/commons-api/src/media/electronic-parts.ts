import type { ModelDesign } from './design-format';

type Part = ModelDesign['items'][number];
type Device = NonNullable<Part['device']>;
type Plug = NonNullable<Part['contacts']>[number];
type Port = [string, NonNullable<Plug['role']>, string, number?];
type Vec = Part['size'];

// Terminal names describe the local part. IDs identify a socket in one assembly.
// A keyed plug may carry multiple conductors, including the common return.
function modulePart(
  name: string,
  device: Device,
  size: Vec,
  ports: Port[],
  detail: Part['detail'] = 'pcb',
  color = '#087969',
): Part {
  const [width, , depth] = size;
  return {
    name,
    device,
    size,
    layer: 'equipment',
    color,
    detail,
    shape: 'round',
    rotation: [0, 0, 0],
    position: [0, 0, 0],
    contacts: ports.map(([id, role, pin, channel], i) => ({
      id,
      role,
      pin,
      channel,
      offset: [
        (i - (ports.length - 1) / 2) * Math.min(width / ports.length, 2.54),
        0,
        depth / 2,
      ],
    })),
  };
}
function servo(id: string, drive: number): Part {
  return {
    ...modulePart(
      'FEETECH FS90',
      { kind: 'servo', part: 'FS90', drive, volts: 5 },
      [23.2, 12.5, 22],
      [[id, 'servo', 'GND / V+ / signal']],
      'micro',
      '#293957',
    ),
    massG: 9,
  };
}

// Manufacturer envelopes, not drill drawings. Positions in the bench are
// arranged for inspection. Only the wired pins of the XIAO are broken out.
export function makeServoBench(name = 'Camera and four servos'): ModelDesign {
  const cam = modulePart(
    'XIAO ESP32S3 Sense',
    { kind: 'controller', part: 'XIAO ESP32S3 Sense' },
    [17.8, 21, 15],
    [
      ['USB', 'dcIn', 'USB-C 5V / GND'],
      ['3V3', 'logic', '3V3'],
      ['GND', 'minus', 'GND'],
      ['D4', 'sda', 'D4 / GPIO5'],
      ['D5', 'scl', 'D5 / GPIO6'],
    ],
    'processor',
    '#1e3543',
  );
  const driver = modulePart(
    'PCA9685 servo driver',
    { kind: 'driver', part: 'Adafruit 815' },
    [62.5, 25.4, 3],
    [
      ['VCC', 'logicIn', 'VCC'],
      ['DGND', 'ground', 'GND'],
      ['SDA', 'sda', 'SDA'],
      ['SCL', 'scl', 'SCL'],
      ['VP', 'dcIn', 'V+ / GND'],
      ...Array.from(
        { length: 16 },
        (_, i): Port => ['CH' + i, 'pwm', 'PWM ' + i + ' / V+ / GND', i + 1],
      ),
    ],
  );
  const feed = modulePart(
    'Servo supply · 5 V',
    { kind: 'supply', part: 'Adafruit 1466', volts: 5, amps: 4 },
    [91.5, 45.5, 30.2],
    [['DC', 'dcOut', 'DC + / return']],
    'battery',
    '#30394a',
  );
  const usb = modulePart(
    'USB supply · 5 V',
    { kind: 'supply', volts: 5 },
    [25, 17, 9],
    [['VBUS', 'dcOut', 'VBUS / GND']],
    'battery',
    '#52647b',
  );
  const items = [
    cam,
    driver,
    feed,
    usb,
    ...Array.from({ length: 4 }, (_, i) => servo('S' + i, i + 1)),
  ];
  const locations: Vec[] = [
    [-39, 82, 0],
    [25, 82, 0],
    [81, 26, 0],
    [-75, 82, 0],
    [-85, 29, 0],
    [-53, 29, 0],
    [-21, 29, 0],
    [11, 29, 0],
  ];
  items.forEach((p, i) => (p.position = locations[i]));
  return {
    version: 1,
    kind: 'model',
    name,
    items,
    links: [
      { from: 'VBUS', to: 'USB', color: 'blue' },
      { from: 'DC', to: 'VP', color: 'red' },
      { from: '3V3', to: 'VCC', color: 'orange' },
      { from: 'GND', to: 'DGND', color: 'black' },
      { from: 'D4', to: 'SDA', color: 'green' },
      { from: 'D5', to: 'SCL', color: 'yellow' },
      ...Array.from({ length: 4 }, (_, i) => ({
        from: 'CH' + i,
        to: 'S' + i,
        color: 'violet' as const,
      })),
    ],
  };
}

export function radioParts(): Part[] {
  return [
    modulePart(
      'Flight battery',
      { kind: 'battery', volts: 11.1 },
      [39, 32, 84],
      [['PWR', 'dcOut', 'Pack + / return']],
      'battery',
      '#263751',
    ),
    modulePart(
      'ESC with BEC',
      { kind: 'esc' },
      [37, 14, 32],
      [
        ['VIN', 'dcIn', 'DC + / return'],
        ['CTRL', 'bec', 'GND / 5V / pulse'],
        ['OUT', 'phases', 'U / V / W'],
      ],
    ),
    modulePart(
      'Radio receiver',
      { kind: 'receiver' },
      [37, 12, 24],
      [
        ['RX1', 'throttle', 'CH1 signal / 5V / GND', 1],
        ['AR1', 'pwm', 'CH2 right', 2],
        ['AR3', 'pwm', 'CH2 left', 2],
        ['RC1', 'pwm', 'CH3 elevator', 3],
        ['RC3', 'pwm', 'CH4 rudder', 4],
        ['FR1', 'pwm', 'CH5 right', 5],
        ['FR3', 'pwm', 'CH5 left', 5],
      ],
    ),
    modulePart(
      'Flight controller + distribution',
      { kind: 'flight' },
      [36, 9, 36],
      [
        ['VIN', 'dcIn', 'Pack + / return'],
        ...Array.from(
          { length: 4 },
          (_, i): Port => [
            'PWM' + (i + 1),
            'branch',
            'ESC ' + (i + 1) + ' / DC / GND',
            i + 1,
          ],
        ),
      ],
    ),
    modulePart(
      'Brushless speed controller',
      { kind: 'esc' },
      [15, 7, 36],
      [
        ['ESC1', 'esc', 'PWM / DC / GND'],
        ['AC1', 'phases', 'U / V / W'],
      ],
    ),
    {
      ...modulePart(
        'Brushless motor',
        { kind: 'motor', drive: 1 },
        [30, 27, 30],
        [['DRV', 'motor', 'U / V / W']],
      ),
      shape: 'cylinder',
      detail: undefined,
      color: '#d56a37',
    },
    modulePart(
      'RC servo',
      { kind: 'servo', drive: 2 },
      [24, 19, 13],
      [['AIL1', 'servo', 'GND / 5V / signal']],
      'micro',
      '#213b5b',
    ),
  ];
}

// Read original saved aircraft by their stable connector IDs too. No inference
// from a display name. Once assigned, identity travels with the part on copy.
export function electronicModel(d: ModelDesign): ModelDesign {
  const quad = d.rig === 'swift-v1';
  if (!quad && d.rig !== 'kestrel-v1') return d;
  const parts = radioParts();
  return {
    ...d,
    items: d.items.map((p) => {
      if (p.device || !p.contacts?.length) return p;
      const ids = p.contacts.map((c) => c.id);
      const index = ids.includes('PWR')
        ? 0
        : ids.includes('CTRL')
          ? 1
          : ids.includes('RX1')
            ? 2
            : quad && ids.includes('VIN')
              ? 3
              : ids.some((id) => /^ESC[1-4]$/.test(id))
                ? 4
                : ids.some((id) => /^(DRV|M[1-4])$/.test(id))
                  ? 5
                  : ids.some((id) => /^(AIL|FLP|SV)[13]$/.test(id))
                    ? 6
                    : -1;
      if (index < 0) return p;
      const ref = parts[index],
        device = { ...ref.device! };
      const contacts = p.contacts.map((c) => {
        const n = Number(c.id.slice(-1));
        if (index === 5) device.drive = quad ? n : 1;
        if (index === 6)
          device.drive = c.id.startsWith('AIL')
            ? 2
            : c.id.startsWith('FLP')
              ? 5
              : n === 1
                ? 3
                : 4;
        const key =
          index === 6
            ? 'AIL1'
            : index === 5
              ? 'DRV'
              : index === 4
                ? c.id.replace(/[1-4]$/, '1')
                : c.id;
        const spec = ref.contacts!.find((t) => t.id === key);
        return spec
          ? {
              ...spec,
              ...c,
              offset: spec.offset.map(
                (v, i) => (v * p.size[i]) / ref.size[i],
              ) as Vec,
            }
          : c;
      });
      return { ...p, device, contacts };
    }),
  };
}
