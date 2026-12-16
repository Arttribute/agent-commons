import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { extractVideoThumbnail, videoSampleTimes } from './video-sampling';

describe('video evidence sampling', () => {
  it('includes a decodable initial frame for a subsecond recording', () => {
    expect(videoSampleTimes(0.25)).toEqual([0]);
  });
  it('covers the end of a long workflow instead of only its first minute', () => {
    const times = videoSampleTimes(600);
    expect(times).toHaveLength(8);
    expect(times[0]).toBe(0);
    expect(times[7]).toBeCloseTo(599.8);
    expect(times.every((time, index) => index === 0 || time > times[index - 1])).toBe(true);
  });
  it('bounds configuration and rejects unmeasurable recordings', () => {
    expect(videoSampleTimes(600, Number.NaN)).toHaveLength(8);
    expect(videoSampleTimes(600, 1000)).toHaveLength(12);
    expect(() => videoSampleTimes(Number.NaN)).toThrow();
    expect(() => videoSampleTimes(0)).toThrow();
  });
});

const hasFfmpeg = ['ffmpeg', 'ffprobe'].every(
  (binary) => spawnSync(binary, ['-version']).status === 0,
);
(hasFfmpeg ? it : it.skip)('extracts a small portrait JPEG past the opening frame', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'commons-thumbnail-test-'));
  try {
    const inputPath = join(directory, 'clip.mp4');
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=black:s=450x800:r=8:d=0.5',
      '-f', 'lavfi', '-i', 'color=c=blue:s=450x800:r=8:d=2.5',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0',
      '-c:v', 'mpeg4', '-y', inputPath,
    ], { timeout: 10_000 });

    const frame = await extractVideoThumbnail(inputPath);
    expect(await sharp(frame).metadata()).toMatchObject({
      format: 'jpeg',
      width: 360,
      height: 640,
    });
    const [red, green, blue] = await sharp(frame).resize(1, 1).raw().toBuffer();
    expect(blue).toBeGreaterThan(Math.max(red, green) + 128);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
