import { designAction, parseDesign, patchDesign } from './design-action';
import { designTool } from './design-action';
import { selectModelTools } from '../agent/model-tool-selection';
import { chatGuidance } from '../agent/chat-actions';

const fileId = '33221a40-4e2c-456d-b9e7-615061ffe075';
const model = {
  kind: 'model',
  name: 'Lamp',
  items: [
    {
      shape: 'cylinder',
      name: 'Base',
      size: [30, 5, 30],
      position: [0, 2.5, 0],
    },
    {
      shape: 'tube',
      name: 'Stem',
      parent: 1,
      size: [3, 50, 3],
      position: [0, 27, 0],
    },
  ],
};
it('persists real walls and rejects collapsed bores and unsupported profiles', () => {
  const shell = (shape: string, wallMm: number, size = [28, 14, 28]) =>
    parseDesign({
      ...model,
      items: [{ ...model.items[0], shape, size, wallMm }],
    });
  for (const shape of ['dome', 'tube']) {
    expect(shell(shape, 1.8)).toMatchObject({ items: [{ wallMm: 1.8 }] });
    for (const wall of [0, 14, 16]) expect(() => shell(shape, wall)).toThrow();
    expect(() => shell(shape, 2, [28, 14, 24])).toThrow();
  }
  expect(() => shell('box', 1)).toThrow();
  expect(() => shell('dome', 1, [28, 12, 28])).toThrow();
});

it('accepts domes and concave profiles and rejects crossed outlines', () => {
  const make = (shape: string, outline?: number[][]) => ({
    ...model,
    items: [{ ...model.items[0], shape, outline }],
  });
  const bracket = [
    [0, 0],
    [6, 0],
    [6, 1],
    [1, 1],
    [1, 5],
    [0, 5],
  ];
  expect(parseDesign(make('extrusion', bracket))).toMatchObject({
    items: [{ outline: bracket }],
  });
  expect(parseDesign(make('dome'))).toMatchObject({
    items: [{ shape: 'dome' }],
  });
  expect(() => parseDesign(make('box', bracket))).toThrow();
  expect(() =>
    parseDesign(
      make('extrusion', [
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
      ]),
    ),
  ).toThrow();
  expect(() =>
    parseDesign(
      make('extrusion', [
        [0, 0],
        [1, 0],
        [0, 1],
        [0, 0],
      ]),
    ),
  ).toThrow();
});
const circuit = {
  kind: 'circuit',
  name: 'Light',
  board: 'uno',
  components: [{ kind: 'resistor', ohms: 330 }, { kind: 'led' }],
  wires: [
    { from: 'D13', to: '0.1' },
    { from: '0.2', to: '1.A' },
    { from: '1.K', to: 'GND' },
  ],
};
const drawing = {
  kind: 'cad',
  name: 'Plate',
  entities: [
    { type: 'rect', x: 0, y: 0, width: 80, height: 50 },
    { type: 'circle', x: 6, y: 6, radius: 1.5 },
  ],
};
function stub(data: unknown = model) {
  const revision = { revisionId: 'first', itemId: fileId };
  const bundle = {
    project: { projectId: 'p', activeItemId: fileId },
    revisions: [revision],
  };
  const files = {
    createTextFile: jest.fn(async () => ({
      fileId: 'new',
      name: 'A.model.json',
      mimeType: 'application/json',
      sizeBytes: 100,
    })),
    readFileForAgent: jest.fn(async () => ({
      content: JSON.stringify(data),
      name: 'A.json',
    })),
  };
  const canvas = {
    openArtifact: jest.fn(async () => bundle),
    commitDesignVersion: jest.fn(async () => ({
      revisionId: 'next',
      projectId: 'p',
    })),
    createAnnotation: jest.fn(async () => ({ annotationId: 'a' })),
    requireProject: jest.fn(async () => bundle.project),
  };
  const run = {
    files,
    canvas,
    principal: {
      principalId: 'owner',
      principalType: 'user',
      actorId: 'agent',
    },
    sessionId: 'chat',
    activeId: fileId,
    viewer: { kind: 'model', index: 1, local: [1, 0, 0], world: [1, 29.5, 0] },
  };
  return {
    files,
    canvas,
    bundle,
    action: (args: unknown) => designAction(args, run as any),
    run,
  };
}

test.each([model, circuit, drawing])(
  '$kind is saved as a reusable, owner-scoped design and edited as a version',
  async (doc) => {
    const { action, files, canvas } = stub(doc);
    await expect(
      action({ action: 'create', design: JSON.stringify(doc) }),
    ).resolves.toMatchObject({ fileId: 'new', designKind: doc.kind });
    expect(files.createTextFile).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: 'owner',
        agentId: 'agent',
        sessionId: 'chat',
        fileName: doc.name + '.' + doc.kind + '.json',
        content: JSON.stringify(parseDesign(doc)),
      }),
    );
    expect(canvas.openArtifact).not.toHaveBeenCalled();
    await action({ action: 'edit', design: { ...doc, name: 'Updated' } });
    expect(files.readFileForAgent).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'owner', fileId }),
    );
    expect(canvas.commitDesignVersion).toHaveBeenCalledWith(
      'p',
      expect.objectContaining({ itemId: fileId }),
      'new',
      expect.objectContaining({ principalId: 'owner' }),
      undefined,
    );
  },
);
test('accepts an explicit custom creation title and a default forward motion without changing edit permissions', async () => {
  const { action, files } = stub();
  const motion = {
    channel: 0,
    signal: 'servo',
    effect: 'swing',
    axis: 'z',
    neutral: 0.5,
  };
  const design = JSON.stringify({
    ...model,
    items: [{ ...model.items[0], motion }],
  });
  await action({ action: 'create', name: 'Knuckle', design });
  const written = JSON.parse(
    (files.createTextFile.mock.calls as any)[0][0].content,
  );
  expect(written.name).toBe('Knuckle');
  expect(written.items[0].motion).toEqual({ ...motion, reverse: false });
  await expect(
    action({ action: 'edit', name: 'Rename', design }),
  ).rejects.toThrow();
  await expect(
    action({ action: 'create', name: 'Missing', design: '[]' }),
  ).rejects.toThrow();
  expect(files.createTextFile).toHaveBeenCalledTimes(1);
});

test('Striker is an inspectable device with a dedicated supply and every harness contact accounted for', async () => {
  const { action, files } = stub();
  await expect(
    action({ action: 'create', name: 'Lab', template: 'striker' }),
  ).resolves.toMatchObject({
    kit: 'striker-v1',
    formats: expect.arrayContaining(['zip', 'glb', 'ino']),
  });
  const d = parseDesign((files.createTextFile.mock.calls as any)[0][0].content);
  if (d.kind !== 'circuit' || !d.model) throw Error('Missing assembly');
  const ids = d.model.items.flatMap((p) => p.contacts?.map((c) => c.id) ?? []);
  expect(new Set(ids)).toEqual(new Set(d.wires.flatMap((w) => [w.from, w.to])));
  expect(d.wires.filter((w) => w.from === '5.VCC')).toHaveLength(4);
  expect(
    d.model.items
      .filter((p) => p.motion?.effect === 'swing')
      .map((p) => p.motion?.channel),
  ).toEqual([0, 1, 2, 3]);
  expect(() =>
    patchDesign(d, [
      {
        index: 0,
        collection: 'model',
        set: { contacts: [{ id: 'D3', offset: [0, 0, 0] }] },
      },
    ]),
  ).toThrow();
  await expect(
    action({ action: 'edit', template: 'striker' }),
  ).rejects.toThrow();
  await expect(
    action({ action: 'create', template: 'striker', design: model }),
  ).rejects.toThrow();
});
test('targeted edits preserve assemblies, layers, leads and unrelated geometry', () => {
  const original = parseDesign(model);
  const next = patchDesign(original, '[{"index":1,"set":{"color":"#334455"}}]');
  expect(next).toMatchObject({
    items: [
      expect.objectContaining(model.items[0]),
      expect.objectContaining({ ...model.items[1], color: '#334455' }),
    ],
  });
  expect(next).not.toEqual(original);
  expect(
    patchDesign(parseDesign(circuit), [
      { collection: 'wires', index: 0, set: { from: 'D8' } },
    ]),
  ).toMatchObject({
    wires: [{ from: 'D8', to: '0.1' }, ...circuit.wires.slice(1)],
  });
  expect(
    patchDesign(parseDesign(drawing), [{ index: 1, set: { layer: 'holes' } }]),
  ).toMatchObject({
    entities: [expect.any(Object), expect.objectContaining({ layer: 'holes' })],
  });
});
test.each([
  { ...model, items: [{ ...model.items[0], parent: 1 }] },
  { ...model, items: [{ ...model.items[0], size: [-1, 0, 2] }] },
  { ...model, items: Array(16).fill({ ...model.items[0], shape: 'wheel' }) },
  { ...drawing, entities: [{ type: 'circle', x: 0, y: 0, radius: 0 }] },
  { ...drawing, entities: [{ ...drawing.entities[0], layer: '0\nSECTION' }] },
  { ...circuit, wires: [{ from: 'D13', to: '9.K' }] },
  { ...circuit, wires: [...circuit.wires, { from: '1.A', to: '0.2' }] },
  { ...circuit, board: 'pico' },
  { ...circuit, code: 'binary\0code' },
  { ...circuit, code: 'x'.repeat(20001) },
])('invalid design rejected before persistence %#', async (bad) => {
  const { action, files } = stub();
  await expect(action({ action: 'create', design: bad })).rejects.toThrow();
  expect(files.createTextFile).not.toHaveBeenCalled();
});
test('surface highlights keep camera hit only when its index matches', async () => {
  const { action, canvas, run } = stub();
  await expect(
    action({ action: 'highlight', index: 1, summary: 'Check here' }),
  ).resolves.toMatchObject({ annotationId: 'a' });
  const first = (canvas.createAnnotation.mock.calls as any)[0][2];
  expect(first.metadata.target.design).toMatchObject(run.viewer);
  await action({ action: 'highlight', index: 0, summary: 'Base' });
  expect(
    (canvas.createAnnotation.mock.calls as any)[1][2].metadata.target.design
      .world,
  ).toBeUndefined();
  await expect(
    action({ action: 'highlight', index: 8, summary: 'Missing' }),
  ).rejects.toThrow();
});
test('inspection and export never mutate a file or publish it', async () => {
  const { action, files, canvas } = stub();
  await expect(action({ action: 'inspect', index: 1 })).resolves.toMatchObject({
    data: { name: 'Stem' },
    selection: { index: 1 },
  });
  await expect(action({ action: 'export', format: 'dxf' })).rejects.toThrow();
  await expect(
    action({ action: 'export', format: 'STL' }),
  ).resolves.toMatchObject({ fileId, exportFormat: 'stl' });
  expect(files.createTextFile).not.toHaveBeenCalled();
  expect(canvas.openArtifact).not.toHaveBeenCalled();
});
test('permissions, pending local edits and stale tabs stop writes', async () => {
  const { action, files, canvas, bundle, run } = stub();
  const edit = {
    action: 'edit',
    changes: [{ index: 0, set: { name: 'New' } }],
  };
  canvas.requireProject.mockRejectedValueOnce(new Error('Denied'));
  await expect(action(edit)).rejects.toThrow('Denied');
  bundle.project.activeItemId = 'other';
  await expect(action(edit)).rejects.toThrow(/active version/);
  Object.assign(run.viewer, { dirty: true });
  await expect(action(edit)).rejects.toThrow(/manual edits/);
  expect(files.createTextFile).not.toHaveBeenCalled();
});
test('normal and live chat retain design tools under a crowded catalog', () => {
  const others = Array.from({ length: 145 }, (_, i) => ({
    type: 'function' as const,
    function: { name: 'make' + i },
  }));
  expect(
    selectModelTools([...others, designTool], [], 'make a part', 32).tools,
  ).toContain(designTool);
  for (const voice of [true, false])
    expect(
      chatGuidance(
        { canvasViewer: { design: { kind: 'model', index: 7 } } },
        voice,
      ),
    ).toContain('"index":7');
});

const sketch = {
  kind: 'sketch',
  name: 'Ideas',
  sketch: [
    {
      kind: 'box',
      id: 'a',
      x: 0,
      y: 0,
      w: 150,
      h: 200,
      text: '@table Orders\nPK id',
    },
    {
      kind: 'note',
      id: 'b',
      x: 300,
      y: 0,
      w: 220,
      h: 200,
      text: 'Another idea',
    },
    {
      kind: 'arrow',
      id: 'c',
      x: 150,
      y: 100,
      w: 150,
      h: 0,
      from: 'a',
      to: 'b',
      text: '1:N',
    },
  ],
};
const firmware = {
  kind: 'firmware',
  name: 'Blink',
  board: 'uno',
  code: 'void setup(){} void loop(){}',
};
test('live inspection preserves only selected sketch elements, supports separate creation while drawing', async () => {
  const { run, action } = stub(sketch);
  Object.assign(run, {
    viewer: {
      kind: 'sketch',
      marks: [{ ...sketch.sketch[0], index: 0 }],
      dirty: true,
    },
  });
  const inspected = await action({ action: 'inspect' });
  expect(inspected).toMatchObject({ data: { selected: [{ id: 'a' }] } });
  expect(JSON.stringify(inspected)).not.toContain('Another idea');
  await expect(action({ action: 'edit', design: sketch })).rejects.toThrow(
    /pending/,
  );
  await expect(
    action({ action: 'create', design: model }),
  ).resolves.toMatchObject({ fileId: 'new' });
  expect(() =>
    parseDesign({ ...sketch, sketch: sketch.sketch.slice(1) }),
  ).toThrow();
});
test('sketch cards are editable and linked diagrams and source files can be exported', async () => {
  const { action } = stub(sketch);
  await expect(
    action({
      action: 'edit',
      changes: [{ index: 0, set: { text: '@table Purchases' } }],
    }),
  ).resolves.toMatchObject({ revisionId: expect.any(String) });
  await expect(
    action({ action: 'export', format: 'drawio' }),
  ).resolves.toMatchObject({ exportFormat: 'drawio' });
  await expect(
    stub(firmware).action({ action: 'export', format: 'ino' }),
  ).resolves.toMatchObject({ exportFormat: 'ino' });
  await expect(
    stub(firmware).action({ action: 'export', format: 'py' }),
  ).rejects.toThrow();
});
const combine = {
  action: 'assemble',
  fileId,
  firmwareId: '30000377-568b-416c-ae70-a90e4571dc94',
  modelId: '0096f6ea-bda1-4a9c-8855-03e39190b534',
};
test('an assembly is an independent editable snapshot of three accessible sources', async () => {
  const { files, canvas, action } = stub(circuit);
  for (const doc of [circuit, model, firmware])
    files.readFileForAgent.mockResolvedValueOnce({
      content: JSON.stringify(doc),
      name: 'doc.json',
    });
  await expect(action(combine)).resolves.toMatchObject({
    designKind: 'circuit',
    fileId: 'new',
  });
  expect(canvas.commitDesignVersion).not.toHaveBeenCalled();
  for (const [i, source] of [
    fileId,
    combine.modelId,
    combine.firmwareId,
  ].entries())
    expect(files.readFileForAgent).toHaveBeenNthCalledWith(
      i + 1,
      expect.objectContaining({ fileId: source, ownerId: 'owner' }),
    );
  const saved = JSON.parse(
    (files.createTextFile.mock.calls as any)[0][0].content,
  );
  expect(saved).toMatchObject({
    code: firmware.code,
    model: { name: model.name },
    wires: circuit.wires,
  });
  expect(
    patchDesign(saved, [
      { collection: 'model', index: 1, set: { name: 'Post' } },
    ]),
  ).toMatchObject({ model: { items: [{}, { name: 'Post' }] } });
  await expect(
    stub(saved).action({
      action: 'highlight',
      assembly: true,
      index: 1,
      summary: 'Here',
    }),
  ).resolves.toMatchObject({ highlighted: 'Stem' });
});
test('refuse a mismatched program before creating an assembly', async () => {
  const { files, action } = stub(circuit);
  for (const doc of [circuit, model, { ...firmware, board: 'pico' }])
    files.readFileForAgent.mockResolvedValueOnce({
      content: JSON.stringify(doc),
      name: 'doc.json',
    });
  await expect(action(combine)).rejects.toThrow(/same board/);
  expect(files.createTextFile).not.toHaveBeenCalled();
});

test('Stride is a fully indexed model with all twenty pivots and terminated cable guides', async () => {
  const { action, files } = stub();
  await expect(
    action({ action: 'create', name: 'Walker', template: 'stride' }),
  ).resolves.toMatchObject({
    kit: 'stride-v1',
    formats: expect.arrayContaining(['zip', 'glb', '3mf']),
  });
  const d = parseDesign((files.createTextFile.mock.calls as any)[0][0].content);
  if (d.kind !== 'model' || !d.links) throw Error('missing robot');
  expect(
    d.items
      .filter((p) => p.hinge)
      .map((p) => p.hinge!.id)
      .sort((a, b) => a - b),
  ).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  expect(d.items.find((p) => p.name.includes('smile'))?.shape).toBe(
    'extrusion',
  );
  expect(d.items.filter((p) => p.detail?.startsWith('bus'))).toHaveLength(18);
  expect(d.items.filter((p) => p.detail === 'micro')).toHaveLength(2);
  const pins = d.items.flatMap((p) => p.contacts?.map((c) => c.id) ?? []);
  expect(new Set(pins)).toEqual(
    new Set(d.links.flatMap((w) => [w.from, w.to])),
  );
  expect(() =>
    parseDesign({ ...d, links: [{ from: 'M01', to: 'missing' }] }),
  ).toThrow();
});
test.each([
  ['kestrel', 'plane', 1],
  ['swift', 'quad', 4],
] as const)(
  'saved %s carries an editable flight model and virtual channels',
  async (template, type, n) => {
    const { action, files } = stub();
    await expect(action({ action: 'create', template })).resolves.toMatchObject(
      { flight: { type }, controls: expect.any(Array) },
    );
    const d = parseDesign(
      (files.createTextFile.mock.calls as any)[0][0].content,
    );
    if (d.kind !== 'model') throw Error('Missing aircraft');
    expect(d.items.filter((p) => p.device?.kind === 'motor')).toHaveLength(n);
    expect(d.items.filter((p) => p.flightRole === 'propeller')).toHaveLength(n);
    expect(d.items.some((p) => p.flightRole === 'remote')).toBe(true);
    expect(
      new Set(d.items.flatMap((p) => (p.hinge ? [p.hinge.id] : []))),
    ).toEqual(new Set(type === 'plane' ? [1, 2, 3, 4, 5] : [1, 2, 3, 4]));
    expect(() =>
      parseDesign({ ...d, flight: { ...d.flight, massG: 0 } }),
    ).toThrow();
    expect(() =>
      patchDesign(d, [
        { index: 0, set: { hinge: { id: 4, axis: 'y', gain: 99 } } },
      ]),
    ).toThrow();
  },
);
test('custom actuations and cable routes survive independent revisions', () => {
  const d = parseDesign({
    ...model,
    items: [
      { ...model.items[0], contacts: [{ id: 'BASE', offset: [0, 0, 0] }] },
      {
        ...model.items[1],
        contacts: [{ id: 'END', offset: [0, 0, 0] }],
        hinge: { axis: 'x', id: 1, label: 'Reach', limit: 47 },
      },
    ],
  });
  const link = { from: 'BASE', to: 'END' };
  expect(patchDesign(d, [{ collection: 'links', add: link }])).toMatchObject({
    items: [{}, { hinge: { label: 'Reach' } }],
    links: [link],
  });
});

test('engineering studies compute without writing, and attach only when saving', async () => {
  const { action, files } = stub();
  await expect(
    action({
      action: 'study',
      study: { kind: 'feeder', inputs: { power: 100, pf: 0.8 } },
    }),
  ).resolves.toMatchObject({
    saved: false,
    study: { metrics: { 'Apparent power · kVA': 125 } },
  });
  expect(files.createTextFile).not.toHaveBeenCalled();
  await expect(
    action({ action: 'study', study: { kind: 'beam', inputs: { depth: 0 } } }),
  ).rejects.toThrow(/Depth/);
  await expect(
    action({
      action: 'study',
      study: { kind: 'thermal', inputs: { typo: 1 } },
    }),
  ).rejects.toThrow(/Unknown field/);
  await expect(
    action({ action: 'create', template: 'vento' }),
  ).resolves.toMatchObject({ study: { kind: 'aero' } });
  expect(
    parseDesign((files.createTextFile.mock.calls as any)[0][0].content),
  ).toMatchObject({ kind: 'model', study: { kind: 'aero' } });
});
test.each([
  ['rc-bench', 5, 4],
  ['pi-camera', 4, 6],
  ['serial-servo', 5, 4],
  ['ember', 5, 4],
] as const)(
  'chat creates %s with the catalog terminals and cables',
  async (template, devices, links) => {
    const { action, files } = stub();
    const name = 'Test ' + template;
    expect(designTool.function.parameters.properties.template.enum).toContain(
      template,
    );
    await action({ action: 'create', template, name });
    const model = parseDesign(
      (files.createTextFile.mock.calls as any)[0][0].content,
    );
    if (model.kind !== 'model') throw Error('Expected editable hardware');
    expect(model.name).toBe(name);
    expect(model.items.filter((p) => p.device)).toHaveLength(devices);
    expect(model.links).toHaveLength(links);
    if (template === 'ember') {
      expect(
        model.items.some((p) => p.hinge?.id === 2 && p.hinge?.limit === 22),
      ).toBe(true);
      expect(model.items.some((p) => p.motion?.drive)).toBe(true);
    }
  },
);
test('controller bench saves editable ports, supply ratings and channel mapping', async () => {
  const { action, files } = stub();
  await action({ action: 'create', template: 'servo-bench' });
  const d = parseDesign((files.createTextFile.mock.calls as any)[0][0].content);
  if (d.kind !== 'model') throw Error('Expected a model');
  expect(d.items.filter((p) => p.device?.kind === 'servo')).toHaveLength(4);
  expect(d.items[1].contacts?.filter((c) => c.role === 'pwm')).toHaveLength(16);
  expect(d.links).toHaveLength(10);
  const edited = patchDesign(d, [
    { index: 4, set: { diagramOffset: [-150, 75] } },
  ]);
  expect(edited).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({
        position: d.items[4].position,
        diagramOffset: [-150, 75],
      }),
    ]),
  });
  const partial = parseDesign({
    ...d,
    links: [{ ...d.links![6], openPins: [2] }],
  });
  expect(partial).toMatchObject({ links: [{ openPins: [2] }] });
  for (const invalid of [[0], [1, 1], [5], [2.5], [-1]]) {
    expect(() =>
      parseDesign({ ...d, links: [{ ...d.links![6], openPins: invalid }] }),
    ).toThrow();
  }
  expect(() =>
    patchDesign(d, [{ index: 1, set: { diagramOffset: [-10001, 0] } }]),
  ).toThrow();
  expect(() =>
    patchDesign(d, [
      { index: 1, set: { device: { kind: 'driver', drive: 0 } } },
    ]),
  ).toThrow();
});
