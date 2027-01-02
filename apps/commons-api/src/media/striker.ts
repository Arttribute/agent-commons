import type { CircuitDesign } from './design-format';

// The same sketch drives the AVR simulator and the bench controller. Commands
// are single bytes so the Web Worker and the optional USB host share a protocol.
export const strikerSketch = `// Striker 1 · Uno R3 · install Arduino Servo. Bench test without horns first.
// Supply the four FS90 servos from a switched 5 V rail. Common ground only.
// a arm, . heartbeat, x disarm, t visual fix, g grip, l lift, d lower,
// r release, k kick, w wave. Servo degrees are offsets from 1500 us.
#include <Servo.h>
Servo joint[4];
const byte pin[4] = {3,5,6,9};
const int trim[4] = {0,0,0,0}; // measured neutral adjustment in microseconds
const int direction[4] = {1,1,1,1};
int angle[4] = {0,18,0,0};
int goal[4] = {0,18,0,0};
const byte trig = 10, echoPin = 11;
bool armed = false, seen = false;
unsigned long alive = 0, targetAt = 0, stepAt = 0, pingAt = 0;
int previous = 0;
void drive(byte i) {
  int us = 1500 + trim[i] + direction[i] * angle[i] * 10;
  joint[i].writeMicroseconds(constrain(us,1100,1900));
}
void disableDrive() {
  for (byte i = 0; i < 4; i++) {
    if (joint[i].attached()) joint[i].detach();
    digitalWrite(pin[i], LOW);
  }
  armed = false;
  seen = false;
  Serial.println("Disarmed");
}
void setup() {
  Serial.begin(115200);
  pinMode(trig, OUTPUT);
  pinMode(echoPin, INPUT);
  disableDrive();
}
void command(char c) {
  unsigned long now = millis();
  if (c == 'x') { disableDrive(); return; }
  if (c == 'a' && !armed) {
    for (byte i = 0; i < 4; i++) {
      angle[i] = goal[i] = (i == 1 ? 18 : 0);
      joint[i].attach(pin[i]);
      drive(i);
    }
    alive = now;
    armed = true;
    Serial.println("Armed");
    return;
  }
  if (!armed) return;
  if (c == '.') { alive = now; return; }
  if (c == 't') { seen = true; targetAt = now; return; }
  if (c == 'n') { seen = false; return; }
  for (byte i = 0; i < 4; i++) {
    if (goal[i] != angle[i]) { Serial.println("Wait for travel"); return; }
  }
  if (c == 'g' && angle[0] == 0) {
    if (!seen || now - targetAt > 2400) { Serial.println("Check target"); return; }
    goal[1] = 0;
    Serial.println("Grip");
  } else if (c == 'l' && angle[1] == 0) {
    goal[0] = -24;
    Serial.println("Lift");
  } else if (c == 'd') {
    goal[0] = 0;
    Serial.println("Lower");
  } else if (c == 'r' && angle[0] == 0) {
    goal[1] = 18;
    Serial.println("Release");
  } else if (c == 'k') {
    goal[2] = 32;
    Serial.println("Kick");
  } else if (c == 'w') {
    goal[3] = 36;
    Serial.println("Wave");
  } else Serial.println("Close before lifting. Lower before release.");
}
void loop() {
  unsigned long now = millis();
  if (armed && now - alive > 1800) disableDrive();
  if (Serial.available()) command(Serial.read());
  if (armed && now - stepAt >= 20) {
    stepAt = now;
    for (byte i = 0; i < 4; i++) {
      int speed = i == 2 ? 3 : 1;
      angle[i] += constrain(goal[i] - angle[i], -speed, speed);
      drive(i);
      if (i >= 2 && angle[i] == goal[i]) goal[i] = 0;
    }
  }
  if (now - pingAt >= 160) {
    pingAt = now;
    digitalWrite(trig, HIGH);
    delayMicroseconds(12);
    digitalWrite(trig, LOW);
    int cm = pulseIn(echoPin, HIGH, 15000UL) / 58;
    if (cm && previous && abs(cm - previous) >= 4) {
      Serial.print("Motion at ");
      Serial.print(cm);
      Serial.println(" cm");
    }
    previous = cm;
  }
}
`;
type Part = NonNullable<CircuitDesign['model']>['items'][number];
type Point = Part['position'];
type Contacts = NonNullable<Part['contacts']>;
const graphite = '#253348',
  ivory = '#eef2ea',
  gold = '#fab643',
  sea = '#12988d',
  resin = '#3459a2',
  clay = '#ed694a',
  timber = '#d8ae78',
  metal = '#a6bbce';

// From the Uno R3 mounting drawing. Rear-facing board, +X is viewer left
// from the back. Use the three fully dimensioned holes for nylon spacers.
export const unoMounts = [
  [19.06, 201.16],
  [-31.74, 185.92],
  [-31.74, 157.98],
] as const;
export const strikerPins = ['D3', 'D5', 'D6', 'D9'] as const;
export function makeStriker(name = 'Striker'): CircuitDesign {
  const items: Part[] = [];
  const centers: Point[] = [];
  // All construction datums here are world mm in the closed, lowered pose.
  // Store children relative to their actual parent so an edit or servo moves
  // its entire subtree, including the connectors on the moving gripper.
  function add(
    label: string,
    at: Point,
    size: Point,
    color: string,
    parent?: number,
    options: Partial<Part> = {},
  ) {
    const position = parent
      ? (at.map((v, i) => +(v - centers[parent - 1][i]).toFixed(3)) as Point)
      : at;
    centers.push(at);
    return items.push({
      name: label,
      shape: 'box',
      color,
      position,
      size,
      rotation: [0, 0, 0],
      ...(parent && { parent }),
      ...options,
    });
  }
  function jack(
    ids: readonly string[],
    origin: Point,
    axis = 0,
    pitch = 2.54,
  ): Contacts {
    return ids.map((id, i) => ({
      id,
      offset: origin.map(
        (v, j) => +(v + (j === axis ? pitch * i : 0)).toFixed(3),
      ) as Point,
    }));
  }
  const equipment = { layer: 'equipment' as const };
  const skin = { layer: 'cover' as const, shape: 'round' as const, bevel: 2 };
  const fixture = { layer: 'fixture' as const };
  const base = add('B1 · Clamped base', [0, 3, 40], [210, 6, 240], graphite);
  const stem = add('B2 · Back post', [0, 51, -24], [24, 90, 6], timber, base);
  const body = add(
    'B3 · Back plate',
    [0, 157, -24],
    [104, 122, 6],
    timber,
    stem,
  );
  add('B4 · Post splice', [0, 76, -30], [24, 140, 6], timber, stem);
  for (const s of [-1, 1]) {
    add('B5 · Brace ' + s, [s * 9, 32, -49], [6, 52, 32], graphite, base);
  }
  add('B6 · Neck', [0, 230, -24], [32, 24, 6], graphite, body);
  const board = add(
    'A1 · Arduino Uno R3',
    [0, 177, -34],
    [68.6, 53.4, 1.6],
    sea,
    body,
    {
      ...equipment,
      contacts: [
        ...jack(['D3'], [-21.58, 24.16, -10]),
        ...jack(['D5', 'D6'], [-16.5, 24.16, -10]),
        ...jack(['D9', 'D10', 'D11'], [-4.82, 24.16, -10]),
        ...jack(['5V', 'GND', 'GND2'], [1, -24.1, -10], 0, -2.54),
      ],
    },
  );
  for (const [x, y] of unoMounts)
    add(
      'A1 · Insulating post',
      [x, y, -30.1],
      [4, 4, 6.2],
      ivory,
      body,
      equipment,
    );
  for (const y of [153, 201])
    add(
      'A1 · Headers',
      [-8, y, -39.5],
      [46, 4, 9.4],
      graphite,
      board,
      equipment,
    );
  add('A1 · USB B', [32, 189, -40.8], [14, 12, 12], metal, board, equipment);
  add(
    'A1 · ATmega328P',
    [-9, 168, -37.3],
    [34, 9, 5],
    graphite,
    board,
    equipment,
  );
  add(
    'PS1 · Switched 5 V distribution',
    [0, 124, -43],
    [52, 23, 20],
    clay,
    body,
    { ...equipment, contacts: jack(['5.VCC', '5.GND'], [-9, 0, -10], 0, 18) },
  );
  const eyes = add('U1 · HC-SR04', [0, 238, -20.2], [45, 20, 1.6], sea, body, {
    ...equipment,
    contacts: jack(['4.VCC', '4.TRIG', '4.ECHO', '4.GND'], [-3.81, -10, 0]),
  });
  for (const x of [-13, 13]) {
    add('U1 · Transducer', [x, 238, -13.4], [16, 12, 16], metal, eyes, {
      shape: 'cylinder',
      rotation: [90, 0, 0],
      ...equipment,
    });
    add('U1 · Mesh', [x, 238, -7], [13, 0.8, 13], graphite, eyes, {
      shape: 'cylinder',
      rotation: [90, 0, 0],
      ...equipment,
    });
  }
  add('Head · Brow', [0, 251.5, -16], [58, 7, 24], ivory, eyes, skin);
  add('Head · Chin', [0, 224.5, -12], [58, 7, 16], ivory, eyes, skin);
  for (const s of [-1, 1])
    add('Head · Cheek ' + s, [s * 26, 238, -16], [6, 20, 24], sea, eyes, skin);
  add('Chest · Front shell', [0, 144, 14], [76, 48, 2], ivory, body, skin);
  add('Chest · Badge', [0, 154, 16], [24, 6, 2], sea, body, skin);
  for (const s of [-1, 1])
    add('Chest · Side ' + s, [s * 37, 144, -4], [2, 48, 34], ivory, body, skin);
  add('Back · Lift-off guard', [0, 159, -58], [90, 110, 2], ivory, body, skin);
  add('Back · Top lip', [0, 215, -42], [90, 2, 30], ivory, body, skin);
  add('R1 · Fixed shin', [34, 50, -14], [16, 76, 14], sea, base);
  add('R2 · Fixed boot', [34, 9, -6], [24, 6, 30], graphite, base);
  add('R3 · Hip link', [34, 98, -14], [16, 20, 14], sea, body);
  // FS90 nominal case envelope and ear centres. The case bottom to
  // horn plane is 30.3 mm including the supplied horn and spacer.
  function motor(i: number, at: Point, parent: number) {
    const [x, y, z] = at;
    const side = Math.sign(x);
    const forward = i === 1;
    const ref = 'M' + (i + 1) + ' · ';
    const label = ['Lift', 'Grip', 'Kick', 'Wave'][i];
    const offset = (along: number): Point =>
      forward
        ? [x - 5.5, y, z - 30.3 + along]
        : [x + side * (along - 30.3), y, z - 5.5];
    const block = (axial: number, h: number, l: number): Point =>
      forward ? [l, h, axial] : [axial, h, l];
    const servo = add(
      ref + label + ' · FS90',
      offset(11),
      block(22, 12.5, 23.2),
      resin,
      parent,
      {
        ...equipment,
        contacts: jack(
          [i + '.SIG', i + '.VCC', i + '.GND'],
          forward ? [-11.6, -2, 0] : [0, -2, -11.6],
          1,
          2,
        ),
      },
    );
    add(
      ref + 'Flange',
      offset(17.6),
      block(2.4, 11.8, 32.6),
      resin,
      servo,
      equipment,
    );
    add(
      ref + 'Output boss',
      forward ? [x, y, z - 5.65] : [x - side * 5.65, y, z],
      block(5.3, 11, 11),
      resin,
      servo,
      equipment,
    );
    add(
      ref + 'Spline',
      forward ? [x, y, z - 2.25] : [x - side * 2.25, y, z],
      block(1.5, 4.8, 4.8),
      metal,
      servo,
      equipment,
    );
    return add(ref + label + ' horn', at, block(3, 16, 8), gold, servo, {
      ...equipment,
      motion: {
        signal: 'servo',
        channel: i,
        effect: 'swing',
        axis: forward ? 'z' : 'x',
        reverse: side < 0,
        neutral: 0.5,
      },
    });
  }
  function shoulder(x: number, y: number, i: number) {
    const cx = x - 22.3 * Math.sign(x);
    const tray = add(
      'S' + (i + 1) + ' · Motor shelf',
      [cx, y - 7.75, -5],
      [16, 3, 32],
      graphite,
      i === 2 ? stem : body,
    );
    add(
      'S' + (i + 1) + ' · Shelf brace',
      [cx, y - 13, -14],
      [12, 7.5, 14],
      timber,
      tray,
    );
    return motor(i, [x, y, 3], tray);
  }
  const arm = shoulder(58, 190, 0);
  const beam = add('L1 · Lift beam', [61, 190, 38], [3, 20, 96], sea, arm);
  const bridge = add('L2 · Palm', [51, 178.5, 92], [54, 3, 24], ivory, beam);
  add('L4 · Palm brace', [54.5, 184.5, 82], [10, 9, 8], timber, beam);
  const shelf = add(
    'L3 · Grip mount',
    [77.5, 181.875, 78.5],
    [24, 3.75, 16],
    graphite,
    bridge,
  );
  const jaw = motor(1, [83, 190, 101], shelf);
  const fixed = add(
    'J1 · Fixed finger',
    [29, 155.5, 101],
    [10, 43, 3],
    sea,
    bridge,
  );
  const moving = add(
    'J2 · Moving finger',
    [83, 166.5, 104],
    [10, 65, 3],
    sea,
    jaw,
  );
  add('J3 · Soft pad fixed', [35.5, 142, 101], [3, 16, 16], graphite, fixed);
  add('J4 · Soft pad moving', [76.5, 142, 101], [3, 16, 16], graphite, moving);
  const hip = shoulder(-36, 94, 2);
  const leg = add('K1 · Striker shin', [-39, 64, 3], [3, 78, 14], sea, hip);
  add('K2 · Foam boot', [-39, 28, 18.5], [24, 20, 17], graphite, leg);
  const raise = shoulder(-58, 190, 3);
  const left = add(
    'W1 · Signalling arm',
    [-61, 158, 3],
    [3, 82, 14],
    sea,
    raise,
  );
  add('W2 · Soft hand', [-61, 110, 3], [16, 14, 16], ivory, left);
  const stand = add(
    'T1 · Removable ball rest',
    [56, 63, 101],
    [14, 114, 14],
    metal,
    base,
    fixture,
  );
  add('T2 · Foam seat', [56, 121, 101], [16, 2, 16], graphite, stand, fixture);
  add('Pick target · 40 mm', [56, 142, 101], [40, 40, 40], clay, arm, {
    ...fixture,
    shape: 'ball',
  });
  add('Kick target · 40 mm', [-39, 26, 53], [40, 40, 40], gold, base, {
    ...fixture,
    // Resettable position cue. This is not a contact dynamics simulation.
    motion: {
      signal: 'servo',
      channel: 2,
      effect: 'slide',
      axis: 'z',
      reverse: false,
      neutral: 0.5,
      travel: 204,
    },
    shape: 'ball',
  });
  const mast = add(
    'V1 · Camera mast',
    [80, 156, -42],
    [10, 300, 10],
    graphite,
    base,
    fixture,
  );
  const boom = add(
    'V2 · Overhead arm',
    [80, 311, 69],
    [10, 10, 232],
    graphite,
    mast,
    fixture,
  );
  const mount = add(
    'V3 · Lens bracket',
    [65.5, 301, 176],
    [39, 10, 10],
    graphite,
    boom,
    fixture,
  );
  add('CAM1 · USB probe to host', [56, 287.5, 176], [8, 14, 8], resin, mount, {
    rotation: [27, 0, 0],
    ...equipment,
    shape: 'cylinder',
  });
  const wires: CircuitDesign['wires'] = [];
  function wire(
    from: string,
    to: string,
    color: NonNullable<CircuitDesign['wires'][number]['color']>,
    ...bends: [number, number][]
  ) {
    wires.push({ from, to, color, via: bends.map(([x, y]) => ({ x, y })) });
  }
  // Match the vector board's sockets. Keep the bus lines below the
  // plugs so no signal or positive pin appears shorted to ground.
  strikerPins.forEach((pin, i) => {
    const x = i % 2 ? 619 : 432,
      y = i < 2 ? 140 : 325;
    const lane = 362 - i * 13;
    const turn = y + (i % 2 ? 62 : 14);
    wire(
      pin,
      i + '.SIG',
      (['orange', 'violet', 'green', 'yellow'] as const)[i],
      [lane, [345, 309, 291, 230][i]],
      [lane, turn],
      [x + 26, turn],
    );
    wire(
      '5.VCC',
      i + '.VCC',
      'red',
      [595, 522],
      [530, 522],
      [530, y + 29],
      [x, y + 29],
    );
    wire(
      '5.GND',
      i + '.GND',
      'black',
      [643, 538],
      [553, 538],
      [553, y + 43],
      [x - 26, y + 43],
    );
  });
  wire(
    '5.GND',
    'GND',
    'black',
    [643, 538],
    [553, 538],
    [553, 183],
    [382, 183],
    [382, 140],
  );
  wire('4.VCC', '5V', 'red', [396, 521], [25, 521], [25, 243]);
  wire('4.TRIG', 'D10', 'blue', [420, 531], [311, 531], [311, 212]);
  wire('4.ECHO', 'D11', 'green', [444, 541], [300, 541], [300, 194]);
  wire('4.GND', 'GND2', 'black', [468, 552], [38, 552], [38, 261]);
  return {
    version: 1,
    kind: 'circuit',
    name,
    board: 'uno',
    kit: 'striker-v1',
    code: strikerSketch,
    model: { name, items },
    wires,
    components: [
      ...strikerPins.map((_, i) => ({
        kind: 'servo' as const,
        servoProfile: 'fs90' as const,
        x: i % 2 ? 0.86 : 0.6,
        y: i < 2 ? 0.15 : 0.48,
      })),
      { kind: 'sonar', x: 0.6, y: 0.81, value: 80 },
      { kind: 'supply', x: 0.86, y: 0.81 },
    ],
  };
}
