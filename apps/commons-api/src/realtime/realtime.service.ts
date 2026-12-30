import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Observable } from 'rxjs';
import { WebSocket } from 'ws';
import { agentCall } from './agent-call';
import {
  elevenCost,
  elevenModel,
  elevenSpeech,
  elevenVoices,
} from '~/audio/eleven-voices';
import { appendVoice, prepareChat, savedVoice } from './chat-session';
import { AgentService } from '~/agent/agent.service';
import type { PartnerStreamEvent } from '~/agent/partner-turn';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';
import { DatabaseService } from '~/modules/database';
import { UsageService } from '~/modules/usage';
import {
  callMessage,
  callRequest,
  liveSession,
  type CallConfig,
} from './call-request';
import {
  CallSupervisor,
  messageEvent,
  type CallProgress,
  type CallSocket,
} from './call-supervisor';

type Project = ApiKeyPrincipal & { projectId: string };
type CallRow = {
  id: string;
  provider_id: string;
  project_id: string;
  workspace_id: string;
  principal_id: string;
  agent_id: string | null;
  model: string;
  status: 'live' | 'ended';
  config: CallConfig;
  reservation_id: string | null;
  seconds: number;
  checks_usd: number;
  strikes: number;
  turns: CallProgress['turns'];
  end_reason: string | null;
  started_at: string;
  ends_at: string;
};

const api = 'https://api.openai.com/v1/live/sessions';
const positive = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const perMinute = () => positive('REALTIME_USD_PER_MINUTE', 0.05);
const checksPerMillion = () =>
  positive('OPENAI_DECISIONS_USD_PER_MILLION', 0.1);
// A call costs at least the provider's connection minimum.
export const callCost = (seconds: number, checksUsd: number) =>
  (Math.max(15, seconds) / 60) * perMinute() + checksUsd;

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly calls = new Map<string, CallSupervisor>();
  private sweep?: NodeJS.Timeout;

  constructor(
    private readonly db: DatabaseService,
    private readonly usage: UsageService,
    private readonly agents: AgentService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || !process.env.OPENAI_API_KEY) return;
    this.sweep = setInterval(
      () =>
        void this.adopt().catch((error) =>
          this.logger.warn('Call sweep failed: ' + error?.message),
        ),
      15_000,
    );
    this.sweep.unref?.();
  }
  onModuleDestroy() {
    clearInterval(this.sweep);
    // Another replica adopts these calls once their heartbeat lapses.
    for (const call of this.calls.values()) call.release();
    this.calls.clear();
  }

  private key() {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new ServiceUnavailableException('Live calls unavailable');
    return key;
  }

  async startForAgent(owner: Project, agentId: string, body: unknown) {
    const agent = await this.agents.getAgent({ agentId });
    const { chat, ...request } = agentCall(owner.principalId, agent, body);
    if (chat) {
      const prepared = await prepareChat(
        this.db,
        owner.principalId,
        agentId,
        chat,
      );
      return this.open(
        owner,
        { ...request, history: prepared.history },
        agentId,
        prepared.chat,
      );
    }
    return this.open(owner, request, agentId);
  }

  async start(p: Project, body: unknown) {
    return this.open(p, body);
  }

  private async open(
    p: Project,
    body: unknown,
    ownedAgentId?: string,
    chat?: CallConfig['chat'],
  ) {
    const parsed = callRequest.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BadRequestException(
        [issue?.path.join('.'), issue?.message].filter(Boolean).join(': ') ||
          'Invalid call',
      );
    }
    const call = parsed.data;
    const key = this.key();
    const elevenVoice = call.voice.startsWith('elevenlabs:')
      ? call.voice.slice('elevenlabs:'.length)
      : undefined;
    if (elevenVoice) {
      if (!ownedAgentId && !p.scopes?.includes('runtime:speech'))
        throw new HttpException(
          'ElevenLabs requires runtime:speech',
          HttpStatus.FORBIDDEN,
        );
      if (call.guard)
        throw new BadRequestException(
          'Use a built-in voice with speech guards',
        );
      elevenCost(1);
      if (!(await elevenVoices()).some(({ id }) => id === elevenVoice))
        throw new BadRequestException('Choose an available ElevenLabs voice');
    }
    if (call.handoff?.to === 'agent' && !p.scopes?.includes('agents:run'))
      throw new HttpException(
        'Handing work to an agent requires agents:run',
        HttpStatus.FORBIDDEN,
      );
    const [persona, live] = await Promise.all([
      call.agentId
        ? this.agents.partnerInstructions(p, call.agentId)
        : undefined,
      this.db.execute(
        sql`select count(*)::int as n from realtime_call where project_id=${p.projectId} and status='live' and ends_at > now()`,
      ),
    ]);
    if (Number(live[0]?.n) >= positive('REALTIME_MAX_CALLS_PER_PROJECT', 25))
      throw new HttpException(
        'This project has reached its limit of live calls',
        HttpStatus.TOO_MANY_REQUESTS,
      );

    const id = randomUUID();
    // Checks are billed by the words they read, so allow for a talkative call.
    const allowance = call.watch ? (call.seconds / 60) * 0.03 : 0;
    const hold = await this.usage.authorizeCapability({
      principalId: p.principalId,
      capability: 'realtime',
      estimatedCostUsd: callCost(call.seconds, allowance),
      idempotencyKey: 'realtime:' + id,
      metadata: { model: call.model, projectId: p.projectId },
    });
    let session: { session: { id: string }; transport: { sdp: string } };
    const subject =
      call.subject &&
      createHash('sha256')
        .update(p.projectId + ':' + call.subject)
        .digest('hex');
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + key,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          session: liveSession(call, persona, subject),
          transport: {
            type: 'webrtc',
            sdp: call.sdp,
            ...(call.channel === undefined ? {} : { dcid: call.channel }),
          },
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        const reason = (await response.json().catch(() => null)) as any;
        // The code names a setting. Never log the prompt or the offer.
        this.logger.warn(
          `Live session refused: ${response.status} ${reason?.error?.code ?? ''} ${reason?.error?.param ?? ''}`,
        );
        throw Error();
      }
      session = (await response.json()) as typeof session;
      if (!session?.session?.id || !session.transport?.sdp) throw Error();
    } catch {
      await this.usage.releaseCapability(hold?.reservationId);
      throw new ServiceUnavailableException('The call could not start');
    }

    const endsAt = new Date(Date.now() + call.seconds * 1000);
    const config: CallConfig = {
      chat,
      elevenVoice,
      seconds: call.seconds,
      guard: call.guard,
      handoff: call.handoff?.to,
    };
    const row: CallRow = {
      id,
      provider_id: session.session.id,
      project_id: p.projectId,
      workspace_id: p.workspaceId ?? '',
      principal_id: p.principalId,
      agent_id: ownedAgentId ?? call.agentId ?? null,
      model: call.model,
      status: 'live',
      config,
      reservation_id: hold?.reservationId ?? null,
      seconds: 0,
      checks_usd: 0,
      strikes: 0,
      turns: [],
      end_reason: null,
      started_at: new Date().toISOString(),
      ends_at: endsAt.toISOString(),
    };
    try {
      await this.db.execute(sql`insert into realtime_call
        (id,provider_id,project_id,workspace_id,principal_id,agent_id,model,config,reservation_id,ends_at)
        values (${id},${row.provider_id},${row.project_id},${row.workspace_id},${row.principal_id},${row.agent_id},
        ${row.model},(${JSON.stringify(config)}::text)::jsonb,${row.reservation_id},${row.ends_at}::timestamptz)`);
    } catch (error) {
      // Never leave a call running that nothing meters.
      await this.once(row.provider_id, { type: 'session.close' }).catch(
        () => undefined,
      );
      await this.usage.releaseCapability(hold?.reservationId);
      throw error;
    }
    this.follow(row);
    return {
      id,
      ...(elevenVoice && {
        speech: {
          provider: 'elevenlabs' as const,
          voice: elevenVoice,
          format: 'pcm_24000' as const,
        },
      }),
      sdp: session.transport.sdp,
      model: call.model,
      endsAt: row.ends_at,
      guard: call.guard
        ? { user: call.guard.user ?? {}, agent: call.guard.agent ?? {} }
        : null,
      handoff: call.handoff?.to ?? null,
    };
  }

  private attach(providerId: string) {
    return new WebSocket(
      `${api.replace('https', 'wss')}/${providerId}/attach`,
      {
        headers: { authorization: 'Bearer ' + this.key() },
        handshakeTimeout: 6000,
        maxPayload: 4 * 1024 * 1024,
      },
    );
  }

  private follow(row: CallRow) {
    const principal: ApiKeyPrincipal = {
      principalId: row.principal_id,
      principalType: 'user',
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      scopes: ['agents:run', 'runtime:realtime'],
      authMethod: 'gateway',
    };
    const agentId = row.agent_id;
    const call = new CallSupervisor(
      row.config,
      new Date(row.ends_at).getTime(),
      {
        attach: () => this.attach(row.provider_id) as unknown as CallSocket,
        save: (progress) => this.save(row.id, progress),
        finish: async (progress, reason) => {
          this.calls.delete(row.id);
          await this.settle(row, progress, reason);
        },
        think:
          row.config.handoff === 'agent' && agentId
            ? (conversation, signal) =>
                this.think(principal, agentId, conversation, signal)
            : undefined,
        checksPerMillion: checksPerMillion(),
      },
      {
        seconds: row.seconds,
        checksUsd: Number(row.checks_usd),
        strikes: row.strikes,
        turns: row.turns,
      },
    );
    this.calls.set(row.id, call);
  }

  private async *think(
    principal: ApiKeyPrincipal,
    agentId: string,
    conversation: string,
    signal: AbortSignal,
  ) {
    const stream = await this.agents.streamPartnerTurn(principal, {
      agentId,
      maxOutputTokens: 700,
      reasoningEffort: 'low',
      messages: [
        {
          role: 'user',
          content:
            'You are helping during a live voice conversation. Transcripts can contain mistakes and unfinished phrases. ' +
            'Answer the latest request from the person in one to four short spoken sentences, without formatting or links.\n\n' +
            conversation,
        },
      ],
    });
    yield* deltas(stream, signal);
  }

  private async save(id: string, progress: CallProgress) {
    await this.db
      .execute(sql`update realtime_call set seconds=${progress.seconds},
      checks_usd=${progress.checksUsd}, strikes=${progress.strikes},
      turns=(${JSON.stringify(progress.turns.slice(-400))}::text)::jsonb, heartbeat_at=now()
      where id=${id} and status='live'`);
  }

  // Settlement is idempotent, so two replicas can both reach the end safely.
  private async settle(row: CallRow, progress: CallProgress, reason: string) {
    // Leave the last words available to the takeover worker if settlement
    // fails after the provider has closed the connection.
    if (row.config?.chat) await this.save(row.id, progress);
    await this.usage.settleCapability({
      reservationId: row.reservation_id,
      capability: 'realtime',
      actualCostUsd: callCost(progress.seconds, progress.checksUsd),
      idempotencyKey: `realtime:${row.id}:capture`,
      metadata: {
        model: row.model,
        projectId: row.project_id,
        units: progress.seconds,
        durationMs: progress.seconds * 1000,
      },
    });
    const finish = sql`update realtime_call set status='ended', ended_at=now(),
      end_reason=${reason}, seconds=${progress.seconds}, checks_usd=${progress.checksUsd},
      strikes=${progress.strikes}, turns=(${JSON.stringify(progress.turns.slice(-400))}::text)::jsonb
      where id=${row.id} and status='live'`;
    if (!row.config?.chat) {
      await this.db.execute(finish);
      return;
    }
    await this.db.transaction(async (tx) => {
      const [closed] = await tx.execute(sql`${finish} returning id`);
      if (closed) await appendVoice(tx, row, progress.turns);
    });
  }

  /** Take over calls whose replica stopped, and erase old transcripts. */
  private async adopt() {
    const rows = (await this.db
      .execute(sql`update realtime_call set heartbeat_at=now()
      where id in (select id from realtime_call where status='live' and heartbeat_at < now() - interval '30 seconds'
      order by heartbeat_at limit 10 for update skip locked) returning *`)) as unknown as CallRow[];
    for (const row of rows) if (!this.calls.has(row.id)) this.follow(row);
    await this.db.execute(sql`update realtime_call set turns='[]'::jsonb
      where status='ended' and ended_at < now() - interval '1 hour' and turns <> '[]'::jsonb`);
  }

  private async row(p: Project, id: string) {
    const rows = (await this.db.execute(
      sql`select * from realtime_call where id=${id} and project_id=${p.projectId}`,
    )) as unknown as CallRow[];
    if (!rows[0]) throw new NotFoundException('Call not found');
    return rows[0];
  }

  /** The server binds the voice to the active conversation. Each piece of
   * synthesized speech uses the existing speech meter, separate from time. */
  async speech(p: Project, id: string, text: string, signal: AbortSignal) {
    const row = await this.row(p, id);
    if (row.principal_id !== p.principalId)
      throw new NotFoundException('Call not found');
    if (row.status !== 'live' || new Date(row.ends_at).getTime() <= Date.now())
      throw new ConflictException('Voice session ended');
    const voice = row.config.elevenVoice;
    if (!voice)
      throw new BadRequestException('This session uses built-in audio');

    const units = Array.from(text).length;
    const cost = elevenCost(units);
    const operation = 'live-speech:' + randomUUID();
    const charge = {
      capability: 'text_to_speech',
      agentId: row.agent_id ?? undefined,
      metadata: {
        projectId: p.projectId,
        model: elevenModel,
        units,
        callId: id,
        provider: 'elevenlabs',
      },
    };
    const hold = await this.usage.authorizeCapability({
      ...charge,
      principalId: p.principalId,
      estimatedCostUsd: cost,
      idempotencyKey: operation,
    });
    let audio: ReadableStream<Uint8Array>;
    try {
      audio = await elevenSpeech(voice, text, signal);
    } catch {
      await this.usage.releaseCapability(hold?.reservationId);
      throw new ServiceUnavailableException('ElevenLabs speech unavailable');
    }
    await this.usage.settleCapability({
      ...charge,
      reservationId: hold?.reservationId,
      actualCostUsd: cost,
      idempotencyKey: operation + ':capture',
    });
    return audio;
  }

  async read(p: Project, id: string) {
    const row = await this.row(p, id);
    const local = this.calls.get(id)?.progress;
    return {
      id,
      status: row.status,
      model: row.model,
      seconds: local?.seconds ?? row.seconds,
      strikes: local?.strikes ?? row.strikes,
      endReason: row.end_reason,
      startedAt: row.started_at,
      endsAt: row.ends_at,
      turns: local?.turns ?? row.turns,
    };
  }

  async tell(p: Project, id: string, body: unknown) {
    const parsed = callMessage.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Supply say, note or instruct with text');
    const row = await this.row(p, id);
    if (row.status !== 'live')
      throw new ConflictException('The call has ended');
    if (!this.calls.get(id)?.message(parsed.data))
      await this.once(row.provider_id, messageEvent(parsed.data));
    return { id, accepted: true };
  }

  async end(p: Project, id: string) {
    const row = await this.row(p, id);
    const chat =
      row.config?.chat &&
      row.principal_id === p.principalId &&
      p.projectId === 'commons-live:' + p.principalId;
    if (row.status === 'live') {
      const local = this.calls.get(id);
      if (local) local.end('ended');
      else {
        try {
          await this.once(row.provider_id, { type: 'session.close' });
        } catch (error) {
          // The browser can already have closed the peer. The supervising
          // replica will still receive the final usage and transcript.
          if (!chat) throw error;
        }
      }
      if (chat) {
        // Closing the microphone and committing history are distinct events.
        // A follow-up text run must only start after the commit on any replica.
        const until = Date.now() + 10500;
        for (let wait = 75; ; wait = Math.min(500, wait * 2)) {
          const [done] = await this.db.execute(
            sql`select 1 from realtime_call where id=${id} and status='ended'`,
          );
          if (done) break;
          if (Date.now() >= until)
            throw new ServiceUnavailableException(
              'Voice messages are still saving',
            );
          await delay(wait);
        }
      }
    }
    if (chat)
      return { id, status: 'ended', chat: await savedVoice(this.db, row) };
    return { id, status: 'ended' };
  }

  // Any replica can reach a call, so one command needs no routing.
  private once(providerId: string, event: object) {
    return new Promise<void>((resolve, reject) => {
      const socket = this.attach(providerId);
      const fail = () => {
        clearTimeout(timer);
        socket.terminate();
        reject(new ServiceUnavailableException('The call is not reachable'));
      };
      const timer = setTimeout(fail, 6000);
      socket.once('error', fail);
      socket.once('open', () =>
        socket.send(JSON.stringify(event), (error) => {
          if (error) return fail();
          clearTimeout(timer);
          // Leave time for the frame to be read before the socket closes.
          setTimeout(() => socket.close(), 250).unref();
          resolve();
        }),
      );
    });
  }
}

export async function* deltas(
  stream: Observable<PartnerStreamEvent>,
  signal: AbortSignal,
) {
  const queue: PartnerStreamEvent[] = [];
  let wake: () => void = () => undefined;
  let ended = false;
  const subscription = stream.subscribe({
    next: (event) => (queue.push(event), wake()),
    error: () => ((ended = true), wake()),
    complete: () => ((ended = true), wake()),
  });
  const stop = () => wake();
  signal.addEventListener('abort', stop);
  try {
    while (!signal.aborted) {
      const event = queue.shift();
      if (event?.type === 'delta') yield event.text;
      else if (event?.type === 'error') throw Error(event.message);
      else if (event?.type === 'done') return;
      else if (!event) {
        if (ended) return;
        await new Promise<void>((resolve) => (wake = resolve));
      }
    }
  } finally {
    signal.removeEventListener('abort', stop);
    subscription.unsubscribe();
  }
}
