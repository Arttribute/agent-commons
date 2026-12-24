import { AudioService } from './audio.service';

describe('chat transcription model selection', () => {
  const setup = () => {
    const service = Object.create(AudioService.prototype) as any;
    service.logger = { warn: jest.fn() };
    service.model = 'gpt-4o-mini-transcribe';
    service.openai = { audio: { transcriptions: { create: jest.fn().mockResolvedValue({ text: 'A real transcript' }) } } };
    service.usage = { authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'reserved' }), settleCapability: jest.fn().mockResolvedValue({}), releaseCapability: jest.fn() };
    return service;
  };
  const file = { buffer: Buffer.from('audio fixture'), mimetype: 'audio/wav', originalname: 'recording.wav' } as Express.Multer.File;
  it('uses the selected model for execution and usage settlement', async () => {
    const service = setup();
    await service.transcribe(file, { principalId: 'owner', durationMs: 60_000, idempotencyKey: 'request', model: 'whisper-1' });
    expect(service.openai.audio.transcriptions.create).toHaveBeenCalledWith(expect.objectContaining({ model: 'whisper-1' }), undefined);
    expect(service.usage.authorizeCapability).toHaveBeenCalledWith(expect.objectContaining({ estimatedCostUsd: 0.006, metadata: expect.objectContaining({ model: 'whisper-1' }) }));
    expect(service.usage.settleCapability).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ model: 'whisper-1' }) }));
  });
  it('prices completed gpt-transcribe turns and avoids hidden retries', async () => {
    const service=setup();
    await service.transcribe(file,{principalId:'owner',durationMs:30000,idempotencyKey:'r',model:'gpt-transcribe'});
    expect(service.openai.audio.transcriptions.create).toHaveBeenCalledWith(expect.objectContaining({model:'gpt-transcribe'}),expect.objectContaining({maxRetries:0}));
    expect(service.usage.authorizeCapability).toHaveBeenCalledWith(expect.objectContaining({estimatedCostUsd:0.00225}));
    expect(service.usage.settleCapability).toHaveBeenCalledWith(expect.objectContaining({actualCostUsd:0.00225,metadata:expect.objectContaining({model:'gpt-transcribe'})}));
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
