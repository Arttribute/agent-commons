import { randomUUID } from 'node:crypto';
import { decisionCost, decisionUsage } from '~/partner/decision-cost';
import {
  redirectText,
  type CallConfig,
  type CallMessage,
} from './call-request';

export type CallTurn = {
  who: 'user' | 'agent';
  text: string;
  /** Milliseconds from the start of the call. */
  from: number;
  to: number;
  /** Guard questions that stopped this turn. */
  stopped?: string[];
};
export type CallProgress = {
  seconds: number;
  checksUsd: number;
  strikes: number;
  turns: CallTurn[];
};
/** The parts of a WebSocket this file uses, so tests can supply their own. */
export interface CallSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  terminate(): void;
  on(event: string, listener: (...args: any[]) => void): unknown;
}
export type SupervisorDeps = {
  attach(): CallSocket;
  save(progress: CallProgress): Promise<void>;
  finish(progress: CallProgress, reason: string): Promise<void>;
  /** Runs the call's agent. Yields text that has not been spoken yet. */
  think?(conversation: string, signal: AbortSignal): AsyncIterable<string>;
  // Only signed-in Commons chats publish work for their browser to claim.
  delegate?(id: string, turns: CallTurn[]): Promise<void>;
  checksPerMillion: number;
  now?: () => number;
};

const appendEvent = {
  say: 'session.commentary.append',
  note: 'session.thinking.append',
  instruct: 'session.instructions.append',
} as const;

export function messageEvent(message: CallMessage) {
  return {
    type: appendEvent[message.type],
    event_id: randomUUID(),
    delegation_id: message.task ?? null,
    content: message.text,
  };
}

const hum =
  /^(?:m+h?m*|mhm|h+m+|uh[- ]?huh|yeah|yep|yes|yup|ok|okay|right|sure|wow|o+h|cool|nice|a+h|aha)(?:[\s,.!-]+(?:m+h?m*|h+m+|yeah|yes|ok|okay|right|sure))*[\s.,!]*$/i;
/** Whether the other side has had a turn since this one. */
function answered(turns: CallTurn[], last: CallTurn) {
  return turns.some((t) => {
    if (t.who === last.who || t.to <= last.to) return false;
    // Talking over someone takes more than a word or two to be a turn.
    if (t.from < last.to) return t.text.trim().split(/\s+/).length > 2;
    // The agent's shortest reply is a turn. A person's "mm-hmm" is one only
    // when it answers a question.
    return (
      t.who === 'agent' ||
      !hum.test(t.text.trim()) ||
      last.text.trim().endsWith('?')
    );
  });
}

/** Fragments carry times but no turn boundaries. Both sides can overlap. */
export function addFragment(
  turns: CallTurn[],
  who: CallTurn['who'],
  text: string,
  from: number,
  to: number,
) {
  const last = turns.findLast((t) => t.who === who);
  const between = last && answered(turns, last);
  // The rest of a stopped sentence stays with it, so it is never reused.
  if (last && (from - last.to < 1200 || (!between && !last.stopped))) {
    last.text += text;
    last.to = Math.max(last.to, to);
    return last;
  }
  const turn: CallTurn = { who, text: text.trimStart(), from, to };
  if (turn.text) turns.push(turn);
  return turn;
}

/**
 * One server connection beside a live call. Audio travels directly between the
 * person and the voice model. This follows along to meter, check, hand work to
 * an agent and enforce the time limit.
 */
export class CallSupervisor {
  readonly progress: CallProgress;
  private socket?: CallSocket;
  private seen = new Set<string>();
  private tripped = new Set<string>();
  private attempts = 0;
  private lastStrike = -1e9;
  private done = false;
  private dirty = false;
  private closing?: string;
  private work?: AbortController;
  private timers: NodeJS.Timeout[] = [];
  private readonly heartbeat: NodeJS.Timeout;

  constructor(
    private readonly config: CallConfig,
    private readonly endsAt: number,
    private readonly deps: SupervisorDeps,
    progress?: CallProgress,
  ) {
    this.progress = progress ?? {
      seconds: 0,
      checksUsd: 0,
      strikes: 0,
      turns: [],
    };
    this.heartbeat = setInterval(() => void this.save(), 8000);
    this.heartbeat.unref?.();
    const left = endsAt - this.now();
    this.at(left - 20_000, () =>
      this.message({
        type: 'instruct',
        text: 'The call is about to end. Finish your sentence, then say one short, warm goodbye.',
      }),
    );
    this.at(left, () => this.end('time'));
    this.connect();
  }

  private now() {
    return this.deps.now?.() ?? Date.now();
  }
  private at(delay: number, run: () => void) {
    const timer = setTimeout(run, Math.max(0, delay));
    timer.unref?.();
    this.timers.push(timer);
  }

  private connect() {
    if (this.done) return;
    const socket = this.deps.attach();
    this.socket = socket;
    let over = false;
    socket.on('open', () => {
      this.attempts = 0;
      if (this.closing) this.send({ type: 'session.close' });
    });
    socket.on('message', (data) => {
      const text = String(data);
      // The server also receives a copy of the audio. It is never used.
      if (
        text.length > 900 &&
        /"session\.(in|out)put_audio\./.test(text.slice(0, 200))
      )
        return;
      try {
        this.handle(JSON.parse(text));
      } catch {
        // One unreadable event must not drop the call.
      }
    });
    socket.on('unexpected-response', (_req: unknown, res: any) => {
      // The session is gone. Anything else is worth another attempt.
      over = [404, 409, 410].includes(res?.statusCode);
      res?.resume?.();
      socket.terminate();
    });
    socket.on('error', () => undefined);
    socket.on('close', () => {
      if (this.done || this.socket !== socket) return;
      if (over || ++this.attempts > 5)
        return void this.finish(this.closing ?? 'connection_lost');
      this.at(250 * 2 ** this.attempts, () => this.connect());
    });
  }

  private send(event: object) {
    if (this.socket?.readyState === 1) {
      this.socket.send(JSON.stringify(event));
      return true;
    }
    return false;
  }

  message(message: CallMessage) {
    return this.send(messageEvent(message));
  }

  end(reason: string) {
    if (this.done) return;
    this.closing ??= reason;
    this.send({ type: 'session.close' });
    // Usage is final on session.closed. Settle what is known if it never comes.
    this.at(8000, () => void this.finish(this.closing!));
  }

  /** Stop following without ending the call. */
  release() {
    this.done = true;
    this.cleanup();
  }

  private cleanup() {
    clearInterval(this.heartbeat);
    this.timers.forEach(clearTimeout);
    this.work?.abort();
    this.socket?.close();
  }

  private async save() {
    if (this.done) return;
    this.dirty = false;
    await this.deps.save(this.progress).catch(() => undefined);
  }
  private changed() {
    if (this.dirty) return;
    this.dirty = true;
    this.at(1500, () => this.dirty && void this.save());
  }

  private async finish(reason: string) {
    if (this.done) return;
    this.done = true;
    this.cleanup();
    await this.deps.finish(this.progress, reason).catch(() => undefined);
  }

  handle(event: any) {
    // Reattaching replays the last few seconds.
    if (event.event_id) {
      if (this.seen.has(event.event_id)) return;
      this.seen.add(event.event_id);
      if (this.seen.size > 4000)
        this.seen = new Set([...this.seen].slice(-2000));
    }
    switch (event.type) {
      case 'session.input_transcript.delta':
      case 'session.output_transcript.delta':
        addFragment(
          this.progress.turns,
          event.type.includes('input') ? 'user' : 'agent',
          event.delta,
          event.start_ms,
          event.end_ms,
        );
        return this.changed();
      case 'decision.event':
        return this.check(event);
      case 'session.delegation.created':
        if (event.delegation?.target === 'client')
          void this.handoff(event.delegation.id);
        return;
      case 'session.usage.updated':
        this.progress.seconds = Math.max(
          this.progress.seconds,
          Math.ceil(event.usage?.seconds ?? 0),
        );
        return this.changed();
      case 'session.closed':
        this.progress.seconds = Math.max(
          this.progress.seconds,
          Math.ceil(event.usage?.seconds ?? 0),
        );
        return void this.finish(
          this.closing ??
            (event.reason === 'content'
              ? 'safety'
              : event.reason === 'expired'
                ? 'time'
                : event.reason === 'connection_lost'
                  ? 'connection_lost'
                  : 'left'),
        );
    }
  }

  private check(event: any) {
    const decision = event.event?.decision;
    if (!decision) return;
    try {
      this.progress.checksUsd += decisionCost(
        decisionUsage(decision),
        this.deps.checksPerMillion,
      );
    } catch {
      // Keep checking even if a receipt is malformed.
    }
    const side = event.source_event_type?.includes('input') ? 'user' : 'agent';
    const limits = this.config.guard?.[side];
    if (!event.source_event_type || !limits) return;
    for (const answer of decision.answers ?? []) {
      const limit = limits[answer.name];
      if (limit === undefined) continue;
      const key = side + ':' + answer.name;
      const failed = answer.type === 'refusal' || !(answer.probability < limit);
      if (!failed) {
        if (answer.probability < limit / 2) this.tripped.delete(key);
        continue;
      }
      const turn = this.progress.turns.findLast((t) => t.who === side);
      if (turn && !turn.stopped?.includes(answer.name))
        turn.stopped = [...(turn.stopped ?? []), answer.name];
      this.changed();
      // The same words are judged again with every new fragment. Act once.
      if (this.tripped.has(key)) continue;
      this.tripped.add(key);
      this.work?.abort();
      // One moment can trip both sides. Count it once.
      if (this.now() - this.lastStrike > 6000) this.progress.strikes++;
      this.lastStrike = this.now();
      if (this.progress.strikes >= (this.config.guard?.strikes ?? 3))
        this.end('guard');
      else
        this.message({
          type: 'instruct',
          text: redirectText(this.config.guard as any),
        });
    }
  }

  private conversation() {
    const lines = this.progress.turns
      .filter((t) => !t.stopped)
      .slice(-14)
      .map((t) => (t.who === 'user' ? 'Person: ' : 'You: ') + t.text.trim());
    let text = lines.join('\n');
    if (text.length > 8000) text = text.slice(-8000);
    return text;
  }

  private async handoff(task: string) {
    if (this.config.handoff === 'app') {
      if (this.deps.delegate) {
        try {
          await this.deps.delegate(task, this.progress.turns);
        } catch {
          this.message({
            type: 'say',
            task,
            text: 'I couldn’t pick that up. Could you repeat the request?',
          });
        }
      }
      return;
    }
    if (this.config.handoff !== 'agent' || !this.deps.think)
      // Clears the automatic "one moment" line for work nobody will do.
      return void this.send({
        ...messageEvent({ type: 'note', text: '-', task }),
        content: '',
      });
    // A changed request replaces the one in progress.
    this.work?.abort();
    const work = (this.work = new AbortController());
    await new Promise((resolve) => setTimeout(resolve, 200));
    let pending = '',
      said = false;
    const flush = (all: boolean) => {
      const cut = all
        ? pending.length
        : Math.max(
            ...['. ', '! ', '? ', '\n'].map((mark) =>
              pending.lastIndexOf(mark),
            ),
          ) + 1;
      const text = pending.slice(0, cut).trim();
      if (!text || work.signal.aborted) return;
      for (let i = 0; i < text.length; i += 1500)
        said =
          this.message({ type: 'say', text: text.slice(i, i + 1500), task }) ||
          said;
      pending = pending.slice(cut);
    };
    try {
      for await (const part of this.deps.think(
        this.conversation(),
        work.signal,
      )) {
        if (work.signal.aborted) return;
        pending += part;
        // Speak the first finished sentence at once, then in fuller passages.
        if (!said || pending.length > 400) flush(false);
      }
      flush(true);
    } catch {
      if (!work.signal.aborted && !said)
        this.message({
          type: 'say',
          text: 'I could not finish that just now. We can try again or do something else.',
          task,
        });
    }
  }
}
