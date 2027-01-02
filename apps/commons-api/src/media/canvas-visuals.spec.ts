import sharp from 'sharp';
import { CanvasVisualsService } from './canvas-visuals.service';

describe('CanvasVisualsService pictures', () => {
  it('reads the viewed video frame without a note and never falls back to a different version', async () => {
    const frame = await sharp({ create: { width: 80, height: 48, channels: 3, background: '#26a' } }).png().toBuffer();
    const files = { loadOriginalForProcessing: jest.fn().mockResolvedValue({ buffer: Buffer.from('clip'), mimeType: 'video/mp4' }) };
    const media = { frame: jest.fn().mockResolvedValue(frame) };
    const canvas = { requireProject: jest.fn().mockResolvedValue({ projectId: 'canvas', activeItemId: 'different' }) };
    const db = { query: {
      canvasRevision: { findMany: jest.fn().mockResolvedValue([{ revisionId: 'version', itemId: 'clip' }]) },
      libraryItem: { findFirst: jest.fn().mockResolvedValue({ mimeType: 'video/mp4', sizeBytes: 20 }) },
    } };
    const target = new CanvasVisualsService(db as any, files as any, canvas as any, media as any);
    const req = { projectId: 'canvas', revisionId: 'version', viewer: { timeMs: 2500 }, annotationIds: [] };
    const user = { principalId: 'owner', principalType: 'user' as const };
    expect((await target.build(req, user))[0].label).toContain('2500 ms');
    expect(files.loadOriginalForProcessing).toHaveBeenCalledWith(expect.objectContaining({ fileId: 'clip', ownerId: 'owner' }));
    expect(media.frame).toHaveBeenCalledWith(expect.objectContaining({ atMs: 2500 }));
    expect(await target.build({ ...req, revisionId: 'gone' }, user)).toEqual([]);
    expect(media.frame).toHaveBeenCalledTimes(1);
  });

  const service = new CanvasVisualsService(null as any, null as any, null as any, null as any);
  const outlined = (buffer: Buffer, box: object) =>
    (service as any).outlined(buffer, box, 'Note 1') as Promise<Array<{ label: string; url: string }>>;

  it('outlines a small region and adds a close-up', async () => {
    const image = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#ffffff' } }).png().toBuffer();
    const visuals = await outlined(image, { x: 0.1, y: 0.1, width: 0.2, height: 0.2 });
    expect(visuals.map((visual) => visual.label)).toEqual([
      'Note 1: whole view, marked area outlined',
      'Note 1: close-up of the marked area',
    ]);
    const whole = await sharp(Buffer.from(visuals[0].url.split(',')[1], 'base64')).metadata();
    expect(Math.max(whole.width!, whole.height!)).toBe(1024);
  });

  it('shows the agent the actual freehand contour inside the bounds', async () => {
    const image = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#ffffff' } }).png().toBuffer();
    const visuals = await outlined(image, {
      x: 0.1, y: 0.1, width: 0.8, height: 0.8,
      points: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.1, y: 0.9 }],
    });
    const raw = await sharp(Buffer.from(visuals[0].url.split(',')[1], 'base64')).raw().toBuffer();
    const blue = (x: number, y: number) => raw[(y * 200 + x) * 3 + 2];
    expect(blue(100, 100)).toBeLessThan(150);
    expect(blue(180, 100)).toBeGreaterThan(240);
  });

  it('marks a point without a close-up', async () => {
    const image = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#000000' } }).png().toBuffer();
    const visuals = await outlined(image, { x: 0.5, y: 0.5 });
    expect(visuals).toHaveLength(1);
    expect(visuals[0].url.startsWith('data:image/jpeg;base64,')).toBe(true);
  });
});
