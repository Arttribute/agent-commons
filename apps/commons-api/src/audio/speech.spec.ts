import { EventEmitter } from 'node:events';
import { streamSpeech, speechVoice } from './speech';
import { sameOpening } from '~/partner/read-aloud';

const sockets: any[] = [];
jest.mock('ws', () => ({
  WebSocket: class extends (jest.requireActual('node:events') as { EventEmitter: typeof EventEmitter }).EventEmitter {
    sent: any[] = [];
    closed = false;
    constructor(public url: string) {
      super();
      sockets.push(this);
    }
    send(data: string) { this.sent.push(JSON.parse(data)); }
    terminate() { this.closed = true; }
    say(event: unknown) { this.emit('message', JSON.stringify(event)); }
  },
}));

const words = (delta: string) => ({ type: 'response.output_audio_transcript.delta', delta });
const audio = (byte: number) => ({ type: 'response.output_audio.delta', delta: Buffer.alloc(8, byte).toString('base64') });
const done = { type: 'response.done', response: { status: 'completed', usage: {} } };
const collect = async (stream: AsyncIterable<Buffer>) => {
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(part);
  return Buffer.concat(parts);
};

describe('speech', () => {
  const before = { ...process.env };
  beforeEach(() => {
    sockets.length = 0;
    process.env.OPENAI_API_KEY = 'openai';
    process.env.GOOGLE_API_KEY = 'google';
  });
  afterEach(() => {
    process.env = { ...before };
    jest.restoreAllMocks();
  });

  it('sends audio as soon as the opening words are right', async () => {
    const speaking = streamSpeech({ text: 'What is seven times eight? Think first.', voice: 'nova', style: 'Playful', format: 'pcm' });
    const [socket] = sockets;
    socket.say({ type: 'session.created' });
    const { response } = socket.sent[0];
    expect(response.audio.output.voice).toBe('alloy');
    expect(response.instructions).toContain('Delivery: Playful');
    expect(JSON.parse(response.input[0].content[0].text)).toEqual({ line: 'What is seven times eight? Think first.' });
    socket.say(words('What is seven'));
    socket.say(audio(1));
    socket.say(words(' times eight?'));
    const stream = await speaking;
    socket.say(words(' Think first.'));
    socket.say(audio(2));
    socket.say(done);
    expect(await collect(stream)).toEqual(Buffer.concat([Buffer.alloc(8, 1), Buffer.alloc(8, 2)]));
    expect(socket.closed).toBe(true);
  });

  it('hands over to Google, before any sound, when OpenAI says something else', async () => {
    const event = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
    const google = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(event({ event_type: 'step.delta', delta: { data: Buffer.alloc(8, 7).toString('base64') } }) + 'data: [DONE]\n\n'),
    );
    const speaking = streamSpeech({ text: 'Write a poem about the sea.', voice: 'marin', format: 'pcm' });
    const [socket] = sockets;
    socket.say({ type: 'session.created' });
    socket.say(words('I can’t help with that'));
    socket.say(audio(1));
    expect(await collect(await speaking)).toEqual(Buffer.alloc(8, 7));
    expect(socket.closed).toBe(true);
    expect(JSON.parse(String(google.mock.calls[0]![1]!.body)).generation_config.speech_config).toEqual([{ voice: 'Aoede' }]);
  });

  it('stops when the listener goes away', async () => {
    const stop = new AbortController();
    const speaking = streamSpeech({ text: 'Hello there.', voice: 'marin', signal: stop.signal });
    stop.abort(new Error('gone'));
    await expect(speaking).rejects.toThrow('gone');
    expect(sockets[0].closed).toBe(true);
  });

  it('knows its own opening words, with numbers spelt out and in any script', () => {
    expect(sameOpening('3 + 4 = 7. Well done!', '3 plus 4 equals 7.')).toBe(true);
    expect(sameOpening('Can you hear me?', 'Yes, loud and clear!')).toBe(false);
    expect(sameOpening('Once upon a time, a turtle', 'Once upon')).toBeUndefined();
    expect(sameOpening('مرحبا، كيف حالك اليوم؟', 'مرحبا، كيف حالك اليوم؟')).toBe(true);
    expect(sameOpening('你好，今天我们来学习', '你好，今天')).toBe(true);
    expect(sameOpening('Hello.', '', true)).toBe(false);
    expect(speechVoice('onyx')).toBe('cedar');
    expect(speechVoice('marin')).toBe('marin');
  });
});
