import { EventEmitter } from 'node:events';
import { premiumCeiling, streamPremium, streamSpeech, speechVoice } from './speech';
import { premiumModel, sameOpening, stayReady, strayed } from '~/partner/read-aloud';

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
    ping() { this.pings++; }
    pings = 0;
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

  it('streams a premium voice, follows its words and reports the real cost', async () => {
    const speaking = streamPremium({ text: 'Owls turn their heads a long way round.', voice: 'marin', format: 'pcm' });
    const socket = sockets.find((s) => s.url.endsWith('gpt-realtime-2.1'));
    socket.say({ type: 'session.created' });
    socket.say(words('Owls turn their heads'));
    socket.say(audio(3));
    const { audio: stream, used } = await speaking;
    socket.say(words(' a long way round.'));
    socket.say(audio(4));
    socket.say({
      ...done,
      response: { status: 'completed', usage: { input_tokens: 100, output_tokens: 130, output_token_details: { audio_tokens: 100 } } },
    });
    expect(await collect(stream)).toHaveLength(16);
    // 100 in at $4, 30 words at $24 and 100 of sound at $64 a million.
    expect((await used).cost).toBeCloseTo(0.00752, 8);
    expect(premiumCeiling(39)).toBeGreaterThan(0.00752);
  });

  it('stops a premium voice that leaves its text, and still counts the sound', async () => {
    const text = 'Owls turn their heads a long way round. They hunt at night.';
    const speaking = streamPremium({ text, voice: 'marin', format: 'pcm' });
    const socket = sockets.find((s) => s.url.endsWith('gpt-realtime-2.1') && !s.sent.length);
    socket.say({ type: 'session.created' });
    socket.say(words('Owls turn their heads'));
    socket.say(audio(3));
    const { audio: stream, used } = await speaking;
    socket.say(words(' and now I will tell you something else entirely instead'));
    await expect(collect(stream)).rejects.toThrow('left the text');
    expect(socket.closed).toBe(true);
    expect((await used).cost).toBeGreaterThan(0);
  });

  it('uses a waiting connection once, and a new one if it has died', async () => {
    // Connections are kept per key, so this one starts with none.
    process.env.OPENAI_API_KEY = 'another';
    jest.useFakeTimers();
    try {
      const say = (text: string) => streamSpeech({ text, voice: 'marin', format: 'pcm' });
      const first = say('Hello there you two.');
      const [used, spare] = sockets;
      used.say({ type: 'session.created' });
      used.say(words('Hello there you two.'));
      used.say(audio(1));
      used.say(done);
      await first;
      expect(spare.sent).toHaveLength(0);
      spare.say({ type: 'session.created' });

      // No handshake this time. The request goes out at once.
      const second = say('Good night little owl.');
      expect(JSON.parse(spare.sent[0].response.input[0].content[0].text)).toEqual({ line: 'Good night little owl.' });
      const before = sockets.length;
      // It never answers, so the reading starts again on a new connection.
      jest.advanceTimersByTime(1600);
      expect(spare.closed).toBe(true);
      const fresh = sockets[before];
      fresh.say({ type: 'session.created' });
      expect(fresh.sent).toHaveLength(1);
      fresh.say(words('Good night little owl.'));
      fresh.say(audio(2));
      fresh.say(done);
      expect(await collect(await second)).toEqual(Buffer.alloc(8, 2));
      // A spare stays while it answers, and closes when nobody listens for long.
      const waiting = sockets.filter((s) => !s.closed).at(-1);
      waiting.say({ type: 'session.created' });
      waiting.ping = function () { this.pings++; this.emit('pong'); };
      jest.advanceTimersByTime(10 * 60_000);
      expect(waiting.closed).toBe(false);
      expect(waiting.pings).toBeGreaterThan(5);
      jest.advanceTimersByTime(12 * 60_000);
      expect(sockets.every((s) => s.closed)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('stays ready through quiet hours, and after the provider drops out', () => {
    jest.useFakeTimers();
    const open = () => sockets.filter((s) => !s.closed);
    try {
      const rest = stayReady([premiumModel], 'quiet');
      expect(open()).toHaveLength(2);
      const answer = () =>
        open().forEach((s) => {
          s.ping = function () { this.emit('pong'); };
          s.say({ type: 'session.created' });
        });
      // Three hours pass and nobody listens. There is always one to take.
      for (let minute = 0; minute < 180; minute++) {
        answer();
        jest.advanceTimersByTime(60_000);
        expect(open().length).toBeGreaterThan(0);
        expect(open().length).toBeLessThanOrEqual(2);
      }
      expect(sockets.length).toBeLessThan(30);
      expect(sockets.every((s) => !s.sent.length)).toBe(true);

      // The provider is gone for a minute. Tries are a beat apart.
      const before = sockets.length;
      open().forEach((s) => s.emit('close'));
      expect(open()).toHaveLength(0);
      expect(sockets).toHaveLength(before);
      jest.advanceTimersByTime(46_000);
      expect(open()).toHaveLength(2);

      rest();
      answer();
      jest.advanceTimersByTime(25 * 60_000);
      expect(open()).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('follows a text to its end and allows for slips and numbers', () => {
    const text = 'In 1969 two people walked on the Moon. It took 3 days to get there.';
    expect(strayed(text, 'In nineteen sixty-nine two people walked on the Moon. It took three days to get there.', true)).toBe(false);
    expect(strayed(text, 'In nineteen sixty')).toBe(false);
    expect(strayed('Cats nap a lot. Dogs do too, on warm days.', 'Cats nap a lot.', true)).toBe(true);
    expect(strayed('Cats nap a lot. Dogs do too.', 'Cats nap a lot. Would you like me to say more about')).toBe(true);
    expect(strayed('مرحبا، كيف حالك اليوم؟', 'مرحبا، كيف حالك اليوم؟', true)).toBe(false);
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
