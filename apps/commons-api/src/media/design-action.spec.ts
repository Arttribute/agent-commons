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
  { ...circuit, code: 'arbitrary code' },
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
