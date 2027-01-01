import { createHash } from 'node:crypto';
import { cloudPythonFiles } from '~/computer/python-analysis';
import { CommonToolService } from './common-tool.service';

// This boundary test supplies its own file and computer services. Avoid booting
// unrelated Nest modules and controllers while loading the tool service.
jest.mock('~/agent/agent.service', () => ({ AgentService: class {} }));
jest.mock('~/files', () => ({ FilesService: class {}, LibraryService: class {} }));
jest.mock('~/computer', () => ({ ComputerService: class {} }));
jest.mock('~/code-project', () => ({ CodeProjectService: class {} }));
jest.mock('~/arcade', () => ({ ArcadeService: class {} }));
jest.mock('~/provider', () => ({ CapabilityProviderService: class {} }));
jest.mock('~/ui-plugin', () => ({ AppDataService: class {}, UiPluginService: class {} }));
jest.mock('~/brain', () => ({ BrainService: class {} }));
jest.mock('~/media', () => ({ CanvasService: class {}, MediaEditService: class {}, MediaService: class {} }));

describe('computed Python output boundary', () => {
  const setup = () => {
    const service = Object.create(CommonToolService.prototype) as any;
    service.resourceUpgrades = { bindRun: jest.fn().mockResolvedValue(undefined) };
    service.library = { generatedSessionFileIds: jest.fn().mockResolvedValue([]) };
    service.capabilityOwner = jest.fn().mockResolvedValue({ principalId: 'owner', workspaceId: null });
    service.computers = { writeFiles: jest.fn().mockResolvedValue({}), runCommand: jest.fn().mockResolvedValue({ status: 'completed' }), readFile: jest.fn().mockResolvedValue({ content: JSON.stringify({ exitCode: 0, stdout: 'mean=64', stderr: '', files: [{ name: 'means.json', mimeType: 'application/json', base64: Buffer.from('{"T1":64}').toString('base64') }] }) }) };
    service.files = { createDownloadUrl: jest.fn().mockResolvedValue({ itemId: 'input', name: 'heart_rate.csv', url: 'https://private.example/signed' }), createGeneratedFile: jest.fn().mockResolvedValue({ fileId: 'computed', name: 'means.json' }) };
    return service;
  };
  it('only grants source access for a verified common owner and the exact viewed revision', async () => {
    const service = setup();
    service.canvas = { getProjectForAgent: jest.fn().mockResolvedValue({ project: { ownerUserId: 'owner', activeItemId: 'file' } }) };
    service.codeProjects = { get: jest.fn().mockResolvedValue({ files: [] }), writeFiles: jest.fn().mockResolvedValue({ files: [] }) };
    const context = { agentId: 'helper', ownerId: 'owner', canvasProjectId: 'canvas', canvasRevisionId: 'revision', canvasItemId: 'file' };
    await service.readCodeProject({ projectId: 'code' }, context);
    expect(service.codeProjects.get).toHaveBeenLastCalledWith('helper', 'code', { ownerId: 'owner', itemId: 'file' });
    await service.readCodeProject({ projectId: 'code' }, { ...context, ownerId: 'another' });
    expect(service.codeProjects.get).toHaveBeenLastCalledWith('helper', 'code', undefined);
    await service.writeCodeProjectFiles({ projectId: 'code', files: [], viewed: { ownerId: 'owner', itemId: 'file' } }, { ...context, canvasItemId: 'other' });
    expect(service.codeProjects.writeFiles).toHaveBeenLastCalledWith(expect.not.objectContaining({ viewed: expect.anything() }), undefined);
  });
  it('binds canvas tool context to the authenticated viewer and captured revision', async () => {
    const service = setup();
    service.canvas = { getProjectForAgent: jest.fn().mockResolvedValue({ project: { activeItemId: 'viewed-file' } }) };
    const metadata = { agentId: 'agent', ownerId: 'viewer', canvasProjectId: 'canvas', canvasRevisionId: 'viewed', canvasContextSnapshot: 'Viewed source, selected cells B2:B3' };
    const result = await service.getCanvasProject({ projectId: 'canvas' }, metadata);
    expect(service.canvas.getProjectForAgent).toHaveBeenCalledWith('canvas', expect.objectContaining({ principalId: 'viewer', actorId: 'agent' }), 'viewed');
    expect(result.turnContext).toBe(metadata.canvasContextSnapshot);
    const other = await service.getCanvasProject({ projectId: 'other-canvas' }, metadata);
    expect(other.turnContext).toBeUndefined();
    expect(service.canvas.getProjectForAgent).toHaveBeenLastCalledWith('other-canvas', expect.objectContaining({ principalId: 'viewer' }), undefined);
  });
  it('authorizes every input and publishes actual output bytes from the isolated computer', async () => {
    const service = setup();
    const result = await service.runPythonAnalysis({ code: 'print(64)', inputItemIds: ['input'] }, { agentId: 'agent', sessionId: 'session' });
    expect(service.files.createDownloadUrl).toHaveBeenCalledWith('input', expect.objectContaining({ agentId: 'agent', sessionId: 'session', ownerId: 'owner' }));
    expect(service.computers.runCommand).toHaveBeenCalledWith(expect.objectContaining({ command: expect.stringMatching(/^python3 \/mnt\/shared\/\.commons-python\/runs\//) }));
    expect(service.files.createGeneratedFile).toHaveBeenCalledWith(expect.objectContaining({ buffer: Buffer.from('{"T1":64}'), agentId: 'agent', sessionId: 'session' }));
    expect(result.artifacts).toEqual([{ fileId: 'computed', name: 'means.json', relativePath: 'means.json' }]);
  });
  it('keeps nested output paths with their bytes and gives Library files readable basenames', async () => {
    const service = setup();
    service.computers.readFile.mockResolvedValueOnce({ content: JSON.stringify({ exitCode: 0, stdout: '', stderr: '', files: [{ name: 'ads/headline.png', mimeType: 'image/png', base64: Buffer.from('image bytes').toString('base64') }] }) });
    service.files.createGeneratedFile.mockResolvedValue({ fileId: 'nested-image', name: 'headline.png' });
    const result = await service.runPythonAnalysis({ code: 'print(1)' }, { agentId: 'agent', sessionId: 'session' });
    expect(service.files.createGeneratedFile).toHaveBeenCalledWith(expect.objectContaining({ buffer: Buffer.from('image bytes'), fileName: 'headline.png', metadata: expect.objectContaining({ relativePath: 'ads/headline.png' }) }));
    expect(result.artifacts).toEqual([{ fileId: 'nested-image', name: 'headline.png', relativePath: 'ads/headline.png' }]);
  });
  it('acknowledges verified bytes only after Library persistence in the captured chat', async () => {
    const service = setup();
    await service.runPythonAnalysis({ code: 'print(64)', sessionId: 'invented' }, { agentId: 'agent', sessionId: 'actual', ownerId: 'viewer' });
    const acknowledgement = service.computers.writeFiles.mock.calls[1][0];
    expect(acknowledgement.sessionId).toBe('actual');
    const expectedRoot = createHash('sha256').update('viewer:agent:actual').digest('hex');
    expect(acknowledgement.files[0].path).toMatch(new RegExp(`^\\.commons-python/sessions/${expectedRoot}/outputs\\.acks/[a-f0-9-]+\\.json$`));
    expect(JSON.parse(acknowledgement.files[0].content)).toEqual({ 'means.json': createHash('sha256').update('{"T1":64}').digest('hex') });
    expect(service.files.createGeneratedFile.mock.invocationCallOrder[0]).toBeLessThan(service.computers.writeFiles.mock.invocationCallOrder[1]);
  });
  it('leaves computed outputs recoverable when the Library upload fails', async () => {
    const service = setup();
    service.files.createGeneratedFile.mockRejectedValue(new Error('Library upload interrupted'));
    await expect(service.runPythonAnalysis({ code: 'print(64)' }, { agentId: 'agent', sessionId: 'session' })).rejects.toThrow('Library upload interrupted');
    expect(service.computers.writeFiles).toHaveBeenCalledTimes(1);
  });
  it('rejects unsafe relative metadata paths before publishing any file', async () => {
    for (const name of ['../escape.txt', '/escape.txt', 'folder/../escape.txt', 'folder\\escape.txt', 'C:/escape.txt']) {
      const service = setup();
      service.computers.readFile.mockResolvedValueOnce({ content: JSON.stringify({ exitCode: 0, stdout: '', stderr: '', files: [{ name: 'valid.txt', base64: 'dmFsaWQ=' }, { name, base64: 'ZXNjYXBl' }] }) });
      await expect(service.runPythonAnalysis({ code: 'print(1)' }, { agentId: 'agent', sessionId: 'session' })).rejects.toThrow('Invalid Python output filename');
      expect(service.files.createGeneratedFile).not.toHaveBeenCalled();
    }
  });
  it('retrieves bounded output payloads and checks the complete file hash before publication', async () => {
    const service = setup();
    const bytes = Buffer.from('actual generated bytes');
    service.computers.readFile.mockResolvedValueOnce({ content: JSON.stringify({ exitCode: 0, stdout: '', stderr: '', files: [{ name: 'report.txt', mimeType: 'text/plain', chunks: ['payloads/0-0.b64'], size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }] }) }).mockResolvedValueOnce({ content: bytes.toString('base64') });
    await service.runPythonAnalysis({ code: 'print(1)' }, { agentId: 'agent', sessionId: 'session' });
    expect(service.files.createGeneratedFile).toHaveBeenCalledWith(expect.objectContaining({ buffer: bytes }));
  });
  it('does not publish altered or escaped output payloads', async () => {
    const service = setup();
    service.computers.readFile.mockResolvedValueOnce({ content: JSON.stringify({ exitCode: 0, stdout: '', stderr: '', files: [{ name: 'report.txt', mimeType: 'text/plain', chunks: ['payloads/0-0.b64'], size: 9, sha256: 'incorrect' }] }) }).mockResolvedValueOnce({ content: Buffer.from('modified').toString('base64') });
    await expect(service.runPythonAnalysis({ code: 'print(1)' }, { agentId: 'agent' })).rejects.toThrow(/integrity/);
    expect(service.files.createGeneratedFile).not.toHaveBeenCalled();
    service.computers.readFile.mockResolvedValueOnce({ content: JSON.stringify({ exitCode: 0, stdout: '', stderr: '', files: [{ name: 'report.txt', chunks: ['../other-chat.b64'] }] }) });
    await expect(service.runPythonAnalysis({ code: 'print(1)' }, { agentId: 'agent' })).rejects.toThrow(/Invalid Python output/);
  });
  it('cannot report success from a terminal narrative without an actual result manifest', async () => {
    const service = setup(); service.computers.readFile.mockResolvedValue({ content: 'I made a chart successfully' });
    await expect(service.runPythonAnalysis({ code: 'print(64)' }, { agentId: 'agent' })).rejects.toThrow(/verified result/);
    expect(service.files.createGeneratedFile).not.toHaveBeenCalled();
  });
  it('never publishes partial files from a failed Python execution', async () => {
    const service = setup();
    service.computers.readFile.mockResolvedValue({ content: JSON.stringify({ exitCode: 1, stdout: '', stderr: 'Render failed', files: [{ name: 'partial.md', mimeType: 'text/markdown', base64: Buffer.from('partial').toString('base64') }] }) });
    await expect(service.runPythonAnalysis({ code: 'raise RuntimeError()' }, { agentId: 'agent' })).rejects.toThrow(/Render failed/);
    expect(service.files.createGeneratedFile).not.toHaveBeenCalled();
  });
  it('waits for computer readiness when a wake is still starting', async () => {
    const service = setup();
    const ready = { computerId: 'computer', status: 'running' };
    service.computers.startComputer = jest.fn().mockResolvedValue({ computerId: 'computer', status: 'starting' });
    service.computers.waitUntilReady = jest.fn().mockResolvedValue(ready);
    expect(await service.startAgentComputer({}, { agentId: 'agent', runId: 'run', toolCallId: 'call' })).toBe(ready);
    expect(service.computers.waitUntilReady).toHaveBeenCalledWith('agent', 'computer', 'run', 'call');
  });
  it('stages the active chat attachments when the model omits input IDs', async () => {
    const service = setup();
    await service.runPythonAnalysis({ code: 'print(64)' }, { agentId: 'agent', sessionId: 'session', attachmentFileIds: ['input'] });
    expect(service.files.createDownloadUrl).toHaveBeenCalledWith('input', expect.objectContaining({ sessionId: 'session' }));
  });
  it('automatically stages current-chat generated media without displacing attachments', async () => {
    const service = setup();
    service.library.generatedSessionFileIds.mockResolvedValue(['image', 'input']);
    await service.runPythonAnalysis({ sessionId: 'invented', code: 'print(64)' }, { agentId: 'agent', sessionId: 'actual', ownerId: 'viewer', attachmentFileIds: ['input'] });
    expect(service.library.generatedSessionFileIds).toHaveBeenCalledWith({ ownerId: 'viewer', agentId: 'agent', sessionId: 'actual', limit: 20 });
    expect(service.files.createDownloadUrl.mock.calls.map((call: unknown[]) => call[0])).toEqual(['input', 'image']);
    expect(service.files.createDownloadUrl).toHaveBeenCalledWith('image', expect.objectContaining({ sessionId: 'actual', ownerId: 'viewer' }));
  });
  it('respects explicit input selection and bounds automatic staging to twenty files', async () => {
    const service = setup();
    await service.runPythonAnalysis({ code: 'print(64)', inputItemIds: [] }, { agentId: 'agent', sessionId: 'session', attachmentFileIds: ['input'] });
    expect(service.library.generatedSessionFileIds).not.toHaveBeenCalled();
    expect(service.files.createDownloadUrl).not.toHaveBeenCalled();
    service.library.generatedSessionFileIds.mockResolvedValue(Array.from({ length: 20 }, (_, i) => 'generated-' + i));
    await service.runPythonAnalysis({ code: 'print(64)' }, { agentId: 'agent', sessionId: 'session', attachmentFileIds: ['input'] });
    expect(service.files.createDownloadUrl).toHaveBeenCalledTimes(20);
    expect(service.files.createDownloadUrl.mock.calls[0][0]).toBe('input');
  });
  it.each(['createTextFile', 'createDocumentFile', 'createPresentationFile', 'createPdfFile', 'createSpreadsheetFile'])('binds %s to the captured chat', async (name) => {
    const service = setup();
    service.files[name] = jest.fn().mockResolvedValue({ fileId: 'saved' });
    await service[name]({ agentId: 'agent', sessionId: 'invented', fileName: 'report', content: 'content', sections: [], slides: [], sheets: [] }, { agentId: 'agent', sessionId: 'actual', ownerId: 'viewer' });
    expect(service.files[name]).toHaveBeenCalledWith(expect.objectContaining({ agentId: 'agent', sessionId: 'actual', ownerId: 'viewer' }));
  });
  it('binds computer reads to the authenticated chat despite model-supplied context', async () => {
    const service = setup();
    await service.readComputerFile({ sessionId: 'invented', path: 'report.md' }, { agentId: 'agent', sessionId: 'actual' });
    expect(service.computers.readFile).toHaveBeenCalledWith(expect.objectContaining({ agentId: 'agent', sessionId: 'actual', path: 'report.md' }));
  });
  it('uses the authenticated chat owner for inputs and generated outputs when an agent is shared', async () => {
    const service = setup();
    await service.runPythonAnalysis({ code: 'print(64)', inputItemIds: ['input'] }, { agentId: 'shared-agent', sessionId: 'session', ownerId: 'viewer' });
    expect(service.files.createDownloadUrl).toHaveBeenCalledWith('input', expect.objectContaining({ ownerId: 'viewer', workspaceId: undefined }));
    expect(service.files.createGeneratedFile).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'viewer', workspaceId: null }));
  });
  it('unauthorized inputs prevent code execution', async () => {
    const service = setup(); service.files.createDownloadUrl.mockRejectedValue(new Error('Access denied'));
    await expect(service.runPythonAnalysis({ code: 'print(64)', inputItemIds: ['private'] }, { agentId: 'agent' })).rejects.toThrow('Access denied');
    expect(service.computers.runCommand).not.toHaveBeenCalled();
  });
});

describe('explicit chat Knowledge selection', () => {
  const setup = () => {
    const service = Object.create(CommonToolService.prototype) as any;
    service.brains = {
      ensureDefaultForAgent: jest.fn(),
      listSpaces: jest.fn().mockResolvedValue([{ spaceId: 'chosen' }, { spaceId: 'other' }]),
      search: jest.fn().mockResolvedValue([]),
      getDocument: jest.fn().mockResolvedValue({ spaceId: 'other', content: 'Outside selection' }),
      writeDocument: jest.fn(),
    };
    return service;
  };
  const metadata = { agentId: 'agent', knowledgeMode: 'selected', knowledgeSpaceIds: ['chosen'] };
  it('filters listings and enforces the selected spaces on searches', async () => {
    const service = setup();
    expect(await service.listKnowledgeSpaces({}, metadata)).toEqual([{ spaceId: 'chosen' }]);
    await service.searchKnowledge({ query: 'facts', spaceIds: ['other'] }, metadata);
    expect(service.brains.search).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ spaceIds: ['chosen'] }), expect.anything());
  });
  it('blocks document reads and writes outside the selection', async () => {
    const service = setup();
    await expect(service.readKnowledgeDocument({ documentId: 'outside' }, metadata)).rejects.toThrow(/outside this chat/);
    await expect(service.writeKnowledgeDocument({ spaceId: 'other', path: 'note.md', title: 'Note', content: 'test' }, metadata)).rejects.toThrow(/selected Knowledge/);
    expect(service.brains.writeDocument).not.toHaveBeenCalled();
  });
  it('knowledge-off performs no retrieval or default-space creation', async () => {
    const service = setup();
    await expect(service.listKnowledgeSpaces({}, { agentId: 'agent', knowledgeMode: 'off' })).rejects.toThrow(/off for this chat/);
    expect(service.brains.ensureDefaultForAgent).not.toHaveBeenCalled();
    expect(service.brains.listSpaces).not.toHaveBeenCalled();
  });
});


describe('saved media preferences win over model-chosen defaults', () => {
  const setup = () => {
    const service = Object.create(CommonToolService.prototype) as any;
    service.capabilityOwner = jest.fn().mockResolvedValue({ principalId: 'owner' });
    service.agent = { getAgent: jest.fn().mockResolvedValue({ ttsProvider: 'openai', ttsVoice: 'verse', mediaModels: { audioModel: 'openai:audio:gpt-realtime-2.1-mini' } }) };
    service.media = { generateAndWait: jest.fn().mockResolvedValue({ status: 'completed' }) };
    return service;
  };
  it('uses the saved audio model and voice even when the model proposes another', async () => {
    const service = setup();
    await service.generateMedia({ agentId: 'agent', kind: 'audio', modelKey: 'google:audio:gemini-3.8-flash-tts', prompt: 'Hello', settings: { voice: 'Kore' } }, { agentId: 'agent' });
    expect(service.media.generateAndWait).toHaveBeenCalledWith(expect.objectContaining({ modelKey: 'openai:audio:gpt-realtime-2.1-mini', settings: { voice: 'verse' } }), expect.anything());
  });
  it('allows an explicit per-request override without persisting it', async () => {
    const service = setup();
    await service.generateMedia({ agentId: 'agent', kind: 'audio', modelKey: 'google:audio:gemini-3.8-flash-tts', overrideAgentDefault: true, prompt: 'Hello', settings: { voice: 'Kore' } }, { agentId: 'agent' });
    expect(service.media.generateAndWait).toHaveBeenCalledWith(expect.objectContaining({ modelKey: 'google:audio:gemini-3.8-flash-tts', settings: { voice: 'Kore' } }), expect.anything());
  });
});


describe('Python working folder isolation', () => {
  const config = (key: string) => JSON.parse(cloudPythonFiles('print(1)', [], 120, [], key).files.find((file) => file.path.endsWith('inputs.json'))!.content);
  it('keeps successive calls together without sharing files between accounts or chats', () => {
    expect(config('owner-A:agent:chat-A').workingDirectory).toBe(config('owner-A:agent:chat-A').workingDirectory);
    expect(config('owner-A:agent:chat-A').workingDirectory).not.toBe(config('owner-B:agent:chat-A').workingDirectory);
    expect(config('owner-A:agent:chat-A').workingDirectory).not.toBe(config('owner-A:agent:chat-B').workingDirectory);
    expect(config('owner-A:agent:chat-A').workingDirectory).not.toContain('owner-A');
  });
});


describe('generated images stay in the authenticated chat', () => {
  const originalImageModel = process.env.OPENAI_IMAGE_MODEL;
  beforeEach(() => { delete process.env.OPENAI_IMAGE_MODEL; });
  afterEach(() => {
    if (originalImageModel === undefined) delete process.env.OPENAI_IMAGE_MODEL;
    else process.env.OPENAI_IMAGE_MODEL = originalImageModel;
  });
  const setup = () => {
    const service = Object.create(CommonToolService.prototype) as any;
    service.agent = { getAgent: jest.fn().mockResolvedValue({}) };
    service.capabilityOwner = jest.fn().mockResolvedValue({ principalId: 'agent-owner', workspaceId: 'agent-workspace' });
    service.usage = { authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'reservation' }), settleCapability: jest.fn() };
    service.media = { generateAndWait: jest.fn().mockResolvedValue({ artifact: { itemId: 'image', name: 'generated.png' } }) };
    service.openAI = { images: { generate: jest.fn().mockResolvedValue({ data: [{ b64_json: Buffer.from('actual-image').toString('base64') }] }) } };
    service.files = { createGeneratedFile: jest.fn().mockResolvedValue({ fileId: 'image', name: 'generated.png' }), readFileForAgent: jest.fn().mockResolvedValue({ artifacts: [] }) };
    return service;
  };
  it('uses captured session and viewer for image persistence, reads and usage', async () => {
    const service = setup();
    await service.generateImage({ prompt: 'Offline background', agentId: 'agent', sessionId: 'invented' }, { agentId: 'agent', sessionId: 'actual', ownerId: 'viewer' });
    expect(service.media.generateAndWait).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: 'agent', sessionId: 'actual', modelKey: 'openai:image:gpt-image-2.5-flare', settings: { quality: undefined, aspectRatio: '1:1' } }),
      expect.objectContaining({ principalId: 'viewer', workspaceId: null }),
    );
    expect(service.openAI.images.generate).not.toHaveBeenCalled();
  });
  it('passes captured session to an explicitly saved image model', async () => {
    const service = setup();
    process.env.OPENAI_IMAGE_MODEL = 'gpt-image-2.5-flare';
    service.agent.getAgent.mockResolvedValue({ mediaModels: { imageModel: 'saved-image-model' } });
    service.generateMedia = jest.fn().mockResolvedValue({ artifact: { itemId: 'image', name: 'generated.png' } });
    await service.generateImage({ prompt: 'Offline background', agentId: 'agent', sessionId: 'invented' }, { agentId: 'agent', sessionId: 'actual' });
    expect(service.generateMedia).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'actual', modelKey: 'saved-image-model' }), expect.anything());
  });
  it('preserves an explicitly configured environment model and requested quality, count and ratio', async () => {
    const service = setup();
    process.env.OPENAI_IMAGE_MODEL = 'gpt-image-2.6-sunburst';
    const result = await service.generateImage({ prompt: 'Offline background', agentId: 'agent', n: 2, size: '1024x1536', quality: 'high' }, { agentId: 'agent', sessionId: 'actual' });
    expect(service.media.generateAndWait).toHaveBeenCalledTimes(2);
    expect(service.media.generateAndWait).toHaveBeenCalledWith(expect.objectContaining({ modelKey: 'openai:image:gpt-image-2.6-sunburst', settings: { quality: 'high', aspectRatio: '2:3' } }), expect.anything());
    expect(result).toHaveLength(2);
    expect(result.every((image: { model: string }) => image.model === 'openai:image:gpt-image-2.6-sunburst')).toBe(true);
  });
  it('uses the successor when the environment names a stopped model', async () => {
    const service = setup();
    process.env.OPENAI_IMAGE_MODEL = 'gpt-image-2';
    await service.generateImage({ prompt: 'Offline background', agentId: 'agent' }, { agentId: 'agent', sessionId: 'actual' });
    expect(service.media.generateAndWait).toHaveBeenCalledWith(expect.objectContaining({ modelKey: 'openai:image:gpt-image-2.6-flare' }), expect.anything());
  });
  it('uses the platform image default for the generic media tool only when no preference is supplied', async () => {
    const service = setup();
    await service.generateMedia({ prompt: 'Offline background', agentId: 'agent' }, { agentId: 'agent', sessionId: 'actual' });
    expect(service.media.generateAndWait).toHaveBeenCalledWith(expect.objectContaining({ modelKey: 'openai:image:gpt-image-2.5-flare', sessionId: 'actual' }), expect.anything());
    await service.generateMedia({ prompt: 'Offline background', agentId: 'agent', modelKey: 'google:image:gemini-3.1-flash-image' }, { agentId: 'agent' });
    expect(service.media.generateAndWait).toHaveBeenLastCalledWith(expect.objectContaining({ modelKey: 'google:image:gemini-3.1-flash-image' }), expect.anything());
  });
  it('keeps automatic sizing and the established automatic-quality behavior', async () => {
    const service = setup();
    await service.generateImage({ prompt: 'Offline background', agentId: 'agent', size: 'auto', quality: 'auto' }, { agentId: 'agent' });
    expect(service.media.generateAndWait).toHaveBeenCalledWith(expect.objectContaining({ settings: { quality: 'medium', aspectRatio: 'auto' } }), expect.anything());
  });
  it('rejects invalid image counts before running any provider', async () => {
    const service = setup();
    await expect(service.generateImage({ prompt: 'Offline background', agentId: 'agent', n: 5 }, { agentId: 'agent' })).rejects.toThrow('between 1 and 4');
    expect(service.media.generateAndWait).not.toHaveBeenCalled();
  });

});
