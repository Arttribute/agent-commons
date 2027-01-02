import { BadRequestException, NotFoundException } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import * as schema from '#/models/schema';
import type { DatabaseService } from '~/modules/database';

// Early built-in Copilots were created before workspaces. Only pair
// those personal defaults with an agent in the signed-in workspace.
// Never interpret an unassigned workspace as a wildcard.
function sameWorkspace(reader: SQL, source: SQL, workspace?: string | null) {
  return sql`(${reader}.workspace_id IS NOT DISTINCT FROM ${source}.workspace_id
    OR (${reader}.is_default AND ${reader}.workspace_id IS NULL AND ${source}.workspace_id = ${workspace || null})
    OR (${source}.is_default AND ${source}.workspace_id IS NULL AND ${reader}.workspace_id = ${workspace || null}))`;
}

// Recheck ownership and workspace at read time, even when a source has moved.
// The current thread is always loaded separately by the normal chat runtime.
export function permittedChat(agentId: string, owner: string, current?: string, workspace?: string | null) {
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
        AND ${sameWorkspace(sql`reader`, sql`source`, workspace)}
    )`;
}

export async function chatSources(db: DatabaseService, agentId: string, owner: string, update?: unknown, workspace?: string | null) {
  const input = z.object({ sources: z.array(z.string().min(1).max(160)).max(200) }).strict();
  if (update !== undefined && !input.safeParse(update).success) throw new BadRequestException('Choose the agents to include.');
  return db.transaction(async tx => {
    const reader = await tx.execute(sql`SELECT agent_id FROM agent
      WHERE agent_id = ${agentId} AND coalesce(owner_user_id, owner) = ${owner}
      FOR UPDATE`);
    if (!reader.length) throw new NotFoundException('Agent unavailable.');
    // Give the owner a few recognizable titles for each agent. Keep file
    // contents, access links and transcripts out of the permission picker.
    const agents = await tx.execute(sql`
      WITH ranked AS (
        SELECT source_agent_id, left(name, 160) AS name, kind, mime_type,
          row_number() OVER (PARTITION BY source_agent_id ORDER BY updated_at DESC, item_id) AS position
        FROM library_item
        WHERE owner_user_id = ${owner} AND source_agent_id IS NOT NULL AND deleted_at IS NULL
          AND (workspace_id IS NULL OR workspace_id = ${workspace ?? null})
      ), recent AS (
        SELECT source_agent_id, jsonb_agg(jsonb_build_object(
          'name', name, 'kind', kind, 'mimeType', mime_type) ORDER BY position) AS artifacts
        FROM ranked WHERE position <= 3 GROUP BY source_agent_id
      )
      SELECT s.agent_id AS id, left(s.name, 100) AS name, s.avatar,
        coalesce(recent.artifacts, '[]'::jsonb) AS artifacts, p.source_id IS NOT NULL AS enabled
      FROM agent a JOIN agent s ON ${sameWorkspace(sql`a`, sql`s`, workspace)}
      LEFT JOIN recent ON recent.source_agent_id = s.agent_id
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
