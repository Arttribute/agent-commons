import { isBackchannel, type LiveCall, type LiveCallState, type LiveTurn } from "@agent-commons/sdk/realtime";
import type { Presence } from "@agent-commons/sdk/presence";

// Realtime emits a growing caption for each turn. Speak each phrase once,
// keeping incomplete words until punctuation or a brief break in the stream.
export function phraseLength(text: string, flush = false) {
  const sentence = /[.!?。！？](?:["”’']?)(?=\s|$)/u.exec(text);
  if (sentence && sentence.index < 160) return sentence.index + sentence[0].length;
  if (text.length >= 160) {
    const space = text.lastIndexOf(" ", 160);
    return space > 0 ? space : Array.from(text).slice(0, 120).join("").length;
  }
  return flush ? text.length : 0;
}

/** Network chunks can end in the middle of a 16-bit sample. */
export async function readPcm(stream: ReadableStream<Uint8Array>, play: (samples: Float32Array) => void) {
  const reader = stream.getReader();
  let pending = new Uint8Array(0);
  let received = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      const bytes = new Uint8Array(pending.length + (value?.length ?? 0));
      bytes.set(pending);
      if (value) bytes.set(value, pending.length);
      // Buffer at most 40 ms of small packets before scheduling a source.
      if (bytes.length >= 1920 || done) {
        const samples = new Float32Array(Math.floor(bytes.length / 2));
        const data = new DataView(bytes.buffer);
        for (let i = 0; i < samples.length; i++) samples[i] = data.getInt16(i * 2, true) / 32768;
        if (samples.length) { received = true; play(samples); }
        pending = bytes.slice(samples.length * 2);
      } else pending = bytes;
      if (done) break;
    }
    if (!received || pending.length) throw new Error("Incomplete speech");
  } finally {
    reader.releaseLock();
  }
}

export function playAgentSpeech(
  live: LiveCall,
  stage: Presence,
  onState: (state: LiveCallState) => void,
  onFailure: (message: string) => void,
) {
  const audio = live.context;
  const analyser = audio.createAnalyser();
  analyser.fftSize = 512;
  analyser.connect(audio.destination);
  const samples = new Float32Array(analyser.fftSize);
  const sources = new Set<AudioBufferSourceNode>();
  let levelTimer: ReturnType<typeof setInterval> | undefined;
  let pause: ReturnType<typeof setTimeout> | undefined;
  let controller = new AbortController();
  let queue = Promise.resolve();
  let pending = 0;
  let nextStart = 0;
  let turn: LiveTurn | undefined;
  let offset = 0;

  function phase(state: LiveCallState) {
    stage.set(state);
    onState(state);
  }
  function idle() {
    if (pending || sources.size) return;
    clearInterval(levelTimer);
    levelTimer = undefined;
    stage.levels.agent = 0;
    phase("listening");
  }
  function schedule(chunk: Float32Array) {
    const buffer = audio.createBuffer(1, chunk.length, 24000);
    buffer.getChannelData(0).set(chunk);
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(analyser);
    source.onended = () => {
      source.disconnect();
      if (sources.delete(source)) idle();
    };
    sources.add(source);
    nextStart = Math.max(audio.currentTime + 0.015, nextStart);
    source.start(nextStart);
    nextStart += buffer.duration;
    if (!levelTimer) {
      phase("speaking");
      stage.cue("reply");
      levelTimer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const power = samples.reduce((sum, sample) => sum + sample * sample, 0);
        stage.levels.agent = Math.min(1, 5 * Math.sqrt(power / samples.length));
      }, 50);
    }
  }
  function speak(text: string) {
    const { signal } = controller;
    pending++;
    if (!sources.size) phase("thinking");
    queue = queue.then(async () => {
      if (signal.aborted) return;
      const response = await fetch(`/api/realtime/calls/${encodeURIComponent(live.id)}/speech`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }), signal,
      });
      if (signal.aborted) return;
      if (response.status === 402) return onFailure("You need more credits for ElevenLabs speech.");
      if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("audio/pcm")) {
        throw new Error("Speech unavailable");
      }
      await readPcm(response.body, (chunk) => { if (!signal.aborted) schedule(chunk); });
      if (!signal.aborted) { pending--; idle(); }
    }).catch(() => {
      if (!signal.aborted) onFailure("ElevenLabs couldn’t play this reply. Try again or choose a built-in voice.");
    });
  }
  function flush(all: boolean) {
    if (!turn || turn.stopped || turn.interrupted) return;
    while (offset < turn.text.length) {
      const rest = turn.text.slice(offset);
      const count = phraseLength(rest, all);
      if (!count) break;
      offset += count;
      const text = rest.slice(0, count).trim();
      if (text) speak(text);
    }
  }
  function cancel() {
    clearTimeout(pause);
    clearInterval(levelTimer);
    levelTimer = undefined;
    controller.abort();
    for (const source of sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    sources.clear();
    stage.levels.agent = 0;
    pending = nextStart = 0;
    queue = Promise.resolve();
  }
  function caption(next: LiveTurn) {
    if (next.who === "user") {
      if (turn && next.to < turn.from) return;
      if ((sources.size || pending || (turn && offset < turn.text.length)) && isBackchannel(next.text) !== false) return;
      if (turn && (sources.size || pending || offset < turn.text.length)) {
        turn.interrupted = true;
        stage.cue("interrupted");
      }
      cancel();
      controller = new AbortController();
      phase("hearing");
      pause = setTimeout(() => phase("thinking"), 550);
      return;
    }
    if (next.interrupted || next.stopped) return;
    clearTimeout(pause);
    if (turn?.id !== next.id) {
      flush(true);
      turn = next;
      offset = 0;
    }
    flush(false);
    pause = setTimeout(() => flush(true), 460);
  }
  const off = live.on("caption", caption);
  if (live.turns.length) caption(live.turns[live.turns.length - 1]);
  return () => { off(); cancel(); analyser.disconnect(); };
}
