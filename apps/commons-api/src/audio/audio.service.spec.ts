import { AudioService, patience } from './audio.service';

describe('chat transcription model selection', () => {
  const setup = () => {
    const service = Object.create(AudioService.prototype) as any;
    service.logger = { warn: jest.fn() };
    service.model = 'gpt-transcribe';
    service.openai = { audio: { transcriptions: { create: jest.fn().mockResolvedValue({ text: 'A real transcript' }) } } };
    service.usage = { authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'reserved' }), settleCapability: jest.fn().mockResolvedValue({}), releaseCapability: jest.fn() };
    return service;
  };
  const file = { buffer: Buffer.from('audio fixture'), mimetype: 'audio/wav', originalname: 'recording.wav' } as Express.Multer.File;
  it('runs and charges an earlier model name as the current one', async () => {
    const service = setup();
    await service.transcribe(file, { principalId: 'owner', durationMs: 60_000, idempotencyKey: 'request', model: 'whisper-1' });
    expect(service.openai.audio.transcriptions.create).toHaveBeenCalledWith(expect.objectContaining({ model: 'gpt-transcribe' }), expect.anything());
    expect(service.usage.authorizeCapability).toHaveBeenCalledWith(expect.objectContaining({ estimatedCostUsd: 0.0045, metadata: expect.objectContaining({ model: 'gpt-transcribe' }) }));
    expect(service.usage.settleCapability).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ model: 'gpt-transcribe' }) }));
  });
  it('prices completed gpt-transcribe turns and avoids hidden retries', async () => {
    const service=setup();
    await service.transcribe(file,{principalId:'owner',durationMs:30000,idempotencyKey:'r',model:'gpt-transcribe'});
    expect(service.openai.audio.transcriptions.create).toHaveBeenCalledWith(expect.objectContaining({model:'gpt-transcribe'}),expect.objectContaining({maxRetries:0}));
    expect(service.usage.authorizeCapability).toHaveBeenCalledWith(expect.objectContaining({estimatedCostUsd:0.00225}));
    expect(service.usage.settleCapability).toHaveBeenCalledWith(expect.objectContaining({actualCostUsd:0.00225,metadata:expect.objectContaining({model:'gpt-transcribe'})}));
  });
  it('fails fast on a spoken turn and waits for a long recording', () => {
    expect(patience(1_440_044, 24_000)).toBe(12_000);
    expect(patience(1_200_000, 300_000)).toBe(150_000);
    expect(patience(25_000_000, 1_000)).toBe(280_000);
  });
  it('releases an empty recording without billing a successful turn',async()=>{
    const service=setup();
    service.openai.audio.transcriptions.create.mockResolvedValue({text:'   '});
    await expect(service.transcribe(file,{principalId:'owner',durationMs:1200,idempotencyKey:'r',model:'gpt-transcribe'})).rejects.toThrow('Could not transcribe');
    expect(service.usage.releaseCapability).toHaveBeenCalledWith('reserved');
    expect(service.usage.settleCapability).not.toHaveBeenCalled();
  });
  it('rejects unsupported models before reserving usage or calling a provider', async () => {
    const service = setup();
    await expect(service.transcribe(file, { principalId: 'owner', durationMs: 1_000, idempotencyKey: 'request', model: 'invented-model' })).rejects.toThrow(/supported transcription/);
    expect(service.usage.authorizeCapability).not.toHaveBeenCalled();
    expect(service.openai.audio.transcriptions.create).not.toHaveBeenCalled();
  });
});
