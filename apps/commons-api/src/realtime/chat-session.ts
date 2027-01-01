import { withAnswers, type VoiceAnswer } from './voice-actions';
import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DatabaseService } from '~/modules/database';
import { restoreSessionMessages } from '~/session/session-history';
import type { CallTurn } from './call-supervisor';
import type { CallConfig } from './call-request';

type Database = Pick<DatabaseService, 'execute'>;
type Chat = NonNullable<CallConfig['chat']>;
type Line = { role: 'user' | 'assistant'; text: string };
type Entry = {
  role: 'human' | 'ai';
  content: string;
  timestamp: string;
  metadata: {
    source: 'voice';
    voiceCallId: string;
    toolCalls?: VoiceAnswer['toolCalls'];
  };
};

// Use the same conversational roles as a typed run. Send only the recent
// text that fits Realtime's limits, excluding tool outputs and file blocks.
export function voiceHistory(history: unknown) {
  const lines: Line[] = [];
  let remaining = 24000;
  for (const message of restoreSessionMessages(history).reverse()) {
    const { content, role } = message;
    const text = (
      Array.isArray(content)
        ? content
            .filter(
              (part) => part?.type === 'text' && typeof part.text === 'string',
            )
            .map((part) => part.text)
            .join('\n')
        : typeof content === 'string'
          ? content
          : ''
    )
      .trim()
      .slice(0, Math.min(4000, remaining))
      .trim();
    if (!text) continue;
    lines.unshift({ role, text });
    remaining -= text.length;
    if (lines.length === 40 || !remaining) break;
  }
  return lines;
}

function ownedChat(sessionId: string, owner: string, agentId: string) {
  return sql`session_id=${sessionId}::uuid and agent_id=${agentId}
    and lower(initiator)=${owner.toLowerCase()}`;
}

function ownedProject(projectId: string, owner: string) {
  return sql`exists (select 1 from project where project_id=${projectId}::uuid
    and lower(owner_user_id)=${owner.toLowerCase()} and deleted_at is null)`;
}

export async function prepareChat(
  db: Database,
  owner: string,
  agentId: string,
  target: { sessionId?: string; projectId?: string },
): Promise<{ chat: Chat; history: Line[] }> {
  const { sessionId, projectId } = target;
  if (sessionId) {
    const [session] = await db.execute(sql`select history from session
      where ${ownedChat(sessionId, owner, agentId)}`);
    if (!session) throw new NotFoundException('Chat not found');
    return { chat: { sessionId }, history: voiceHistory(session.history) };
  }
  if (projectId) {
    const [project] = await db.execute(
      sql`select 1 where ${ownedProject(projectId, owner)}`,
    );
    if (!project) throw new NotFoundException('Project not found');
  }
  // Reserve an ID, but never create empty chats on refusal or silence.
  return {
    chat: { sessionId: randomUUID(), create: true, projectId },
    history: [],
  };
}

export type ChatCall = {
  id: string;
  principal_id: string;
  agent_id: string | null;
  started_at: string | Date;
  config: CallConfig;
};

// Called under the call row lock on the first substantive turn. A tool
// needs a real session to link files and schedules even before hang-up.
export async function ensureChat(db: Database, call: ChatCall) {
  const {
    config: { chat },
    principal_id: owner,
    agent_id: agentId,
  } = call;
  if (!chat || !agentId) throw new NotFoundException('Chat not found');
  if (chat.create) {
    const [created] = await db.execute(sql`insert into session
      (session_id, agent_id, initiator, initiator_type, title, project_id, history)
      select ${chat.sessionId}::uuid, ${agentId}, ${owner.toLowerCase()}, 'web', 'New chat',
        ${chat.projectId ?? null}::uuid, '[]'::jsonb
      where ${chat.projectId ? ownedProject(chat.projectId, owner) : sql`true`} returning session_id`);
    if (!created) throw new NotFoundException('Project not found');
    delete chat.create;
  } else {
    const [owned] = await db.execute(
      sql`select 1 from session where ${ownedChat(chat.sessionId, owner, agentId)}`,
    );
    if (!owned) throw new NotFoundException('Chat not found');
  }
  return chat.sessionId;
}

export function voiceEntries(call: ChatCall, turns: CallTurn[]): Entry[] {
  const start = new Date(call.started_at).getTime();
  let previous = start;
  return withAnswers(turns, call.config.answers)
    .filter((t) => !t.stopped?.length && t.text.trim())
    .map((t) => {
      // Transcripts can overlap. Keep conversational order when a later
      // typed run sorts the combined history by timestamp.
      previous = Math.max(
        previous,
        Math.min(Date.now(), start + (Number.isFinite(t.from) ? t.from : 0)),
      );
      return {
        role: t.who === 'user' ? 'human' : 'ai',
        content: t.text.trim(),
        timestamp: new Date(previous).toISOString(),
        metadata: {
          source: 'voice',
          voiceCallId: call.id,
          ...(t.answer && { toolCalls: t.answer.toolCalls }),
        },
      };
    });
}

/** Called in the transaction that wins the live -> ended transition.
 * Append to the current database value, never a browser history snapshot. */
export async function appendVoice(
  db: Database,
  call: ChatCall,
  turns: CallTurn[],
) {
  const {
    config: { chat },
    principal_id: owner,
    agent_id: agentId,
  } = call;
  if (!chat || !agentId) return;
  const messages = voiceEntries(call, turns);
  if (!messages.length) return;
  const first = messages.find((entry) => entry.role === 'human') ?? messages[0];
  const title = Array.from(first.content.replace(/\s+/g, ' '))
    .slice(0, 80)
    .join('');
  const entries = sql`(${JSON.stringify(messages)}::text)::jsonb`;
  if (chat.create) {
    await db.execute(sql`insert into session
      (session_id, agent_id, initiator, initiator_type, title, project_id, history)
      select ${chat.sessionId}::uuid, ${agentId}, ${owner.toLowerCase()}, 'web', ${title},
        ${chat.projectId ?? null}::uuid, ${entries}
      where ${chat.projectId ? ownedProject(chat.projectId, owner) : sql`true`}`);
    return;
  }
  await db.execute(sql`update session set
    history=coalesce(history,'[]'::jsonb) || ${entries}, updated_at=now(),
    title=case when coalesce(title,'') in ('','New chat','New Session')
      and jsonb_array_length(coalesce(history,'[]'::jsonb))=0 then ${title} else title end
    where ${ownedChat(chat.sessionId, owner, agentId)}`);
}

export async function savedVoice(db: Database, call: ChatCall) {
  const {
    config: { chat },
    principal_id: owner,
    agent_id: agentId,
  } = call;
  if (!chat || !agentId) return null;
  const [session] = await db.execute(sql`select title, history from session
    where ${ownedChat(chat.sessionId, owner, agentId)}`);
  const messages = (session?.history as Entry[] | undefined)?.filter(
    (entry) => entry.metadata?.voiceCallId === call.id,
  );
  if (!messages?.length) return null;
  return {
    sessionId: chat.sessionId,
    title: session.title as string | null,
    messages,
  };
}
