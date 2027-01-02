import { BadRequestException, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import * as schema from '#/models/schema';
import type { DatabaseService } from '~/modules/database';

// Recheck ownership and workspace at read time, even when a source has moved.
// The current thread is always loaded separately by the normal chat runtime.
export function permittedChat(agentId: string, owner: string, current?: string) {
  const s = schema.session;
  return sql`${s.initiatorType} = 'web' AND lower(${s.initiator}) = lower(${owner})
    AND ${s.sessionId}::text <> ${current ?? ''}
    AND EXISTS (
      SELECT 1 FROM agent_chat_source pref
      JOIN agent reader ON reader.agent_id = pref.agent_id
      JOIN agent source ON source.agent_id = pref.source_id
      WHERE pref.owner_id = ${owner} AND pref.agent_id = ${agentId}
        AND pref.source_id = "session"."agent_id"
        AND coalesce(reader.owner_user_id,reader.owner) = pref.owner_id
        AND coalesce(source.owner_user_id,source.owner) = pref.owner_id
        AND reader.workspace_id IS NOT DISTINCT FROM source.workspace_id
    )`;
}

export async function chatSources(db: DatabaseService, agentId: string, owner: string, update?: unknown) {
  const input = z.object({ sources: z.array(z.string().min(1).max(160)).max(200) }).strict();
  if (update !== undefined && !input.safeParse(update).success) throw new BadRequestException('Choose the agents to include.');
  return db.transaction(async tx => {
    const reader = await tx.execute(sql`SELECT agent_id FROM agent
      WHERE agent_id = ${agentId} AND coalesce(owner_user_id, owner) = ${owner}
      FOR UPDATE`);
    if (!reader.length) throw new NotFoundException('Agent unavailable.');
    const agents = await tx.execute(sql`
      SELECT s.agent_id AS id, left(s.name, 100) AS name, p.source_id IS NOT NULL AS enabled
      FROM agent a JOIN agent s ON s.workspace_id IS NOT DISTINCT FROM a.workspace_id
      LEFT JOIN agent_chat_source p ON p.agent_id = a.agent_id AND p.owner_id = ${owner} AND p.source_id = s.agent_id
      WHERE a.agent_id = ${agentId} AND coalesce(s.owner_user_id, s.owner) = ${owner}
      ORDER BY (s.agent_id = a.agent_id) DESC, s.name, s.agent_id`);
    if (update === undefined) return { agents };
    const ids = new Set(input.parse(update).sources);
    for (const id of ids) if (!agents.some(a => a.id === id)) throw new BadRequestException('An agent is no longer available.');
    await tx.execute(sql`DELETE FROM agent_chat_source WHERE agent_id = ${agentId} AND owner_id = ${owner}`);
    if (ids.size) await tx.execute(sql`INSERT INTO agent_chat_source(owner_id, agent_id, source_id)
      SELECT ${owner}, ${agentId}, value FROM jsonb_array_elements_text(${JSON.stringify([...ids])}::text::jsonb)`);
    return { agents: agents.map(a => ({ ...a, enabled: ids.has(String(a.id)) })) };
  });
}
