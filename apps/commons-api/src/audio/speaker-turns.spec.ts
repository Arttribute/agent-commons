import {
  readTurns,
  speakerReferences,
  speakerTurns,
  turnLength,
} from './speaker-turns';

function clip(ms = 1000) {
  const b = Buffer.alloc(44 + ms * 48);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(b.length - 44, 40);
  return b;
}
const turn = {
  speaker: 'S1',
  text: 'Move that button',
  startMs: 10,
  endMs: 920,
  uncertain: false,
  feedback: true,
};
test('accept only bounded PCM samples and session-local labels', () => {
  expect(turnLength(clip())).toBe(1000);
  expect(() => turnLength(clip(30001))).toThrow();
  const wrong = clip();
  wrong.writeUInt32LE(44100, 24);
  expect(() => turnLength(wrong)).toThrow();
  const ref = { speaker: 'S1', audio: clip().toString('base64') };
  expect(speakerReferences(JSON.stringify([ref]))).toHaveLength(1);
  for (const invalid of [
    [ref, ref],
    [{ ...ref, speaker: 'person' }],
    [{ ...ref, audio: clip(3200).toString('base64') }],
    {},
  ])
    expect(() => speakerReferences(invalid)).toThrow();
});
test('preserve interruptions and mark unknown speakers for correction', () => {
  const list = readTurns(
    JSON.stringify({
      turns: [{ ...turn, speaker: 'unknown', startMs: 600 }, turn],
    }),
    1000,
  );
  expect(list.map((t) => t.speaker)).toEqual(['S1', 'unknown']);
  expect(list[1].startMs).toBeLessThan(list[0].endMs);
  expect(list[1].uncertain).toBe(true);
  expect(() =>
    readTurns(JSON.stringify({ turns: [{ ...turn, startMs: 930 }] }), 1000),
  ).toThrow();
});
test('settle validated usage only and release failed requests without logging speech', async () => {
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test';
  const mock = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({ turns: [turn] }),
                },
              ],
            },
          ],
          usage: { input_tokens: 425, output_tokens: 60 },
        }),
      ),
    )
    .mockResolvedValueOnce(new Response('failure', { status: 503 }));
  const billing = {
    authorizeCapability: jest.fn().mockResolvedValue({ reservationId: 'hold' }),
    settleCapability: jest.fn(),
    releaseCapability: jest.fn(),
  };
  try {
    expect(await speakerTurns(billing as any, 'owner', clip(), [])).toEqual({
      turns: [turn],
      durationMs: 1000,
    });
    expect(billing.settleCapability).toHaveBeenCalledWith(
      expect.objectContaining({ actualCostUsd: expect.any(Number) }),
    );
    expect(JSON.stringify(billing.settleCapability.mock.calls)).not.toContain(
      turn.text,
    );
    expect(JSON.parse(String(mock.mock.calls[0][1]?.body)).store).toBe(false);
    await expect(
      speakerTurns(billing as any, 'owner', clip(), []),
    ).rejects.toThrow('Speaker labels unavailable');
    expect(billing.releaseCapability).toHaveBeenCalledWith('hold');
  } finally {
    mock.mockRestore();
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  }
});
