import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { BadRequestException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { DatabaseService } from '~/modules/database';

const destinations = ['library', 'artifact', 'agents', 'agent', 'createAgent', 'tools', 'tasks',
  'projects', 'project', 'knowledge', 'spaces', 'skills', 'apps', 'app', 'settings', 'usage', 'developers', 'chat'] as const;
const operations = ['open', 'inspect', 'point', 'highlight', 'click', 'fill', 'select', 'scroll', 'back', 'close'] as const;
const command = z.object({
  action: z.enum(operations), destination: z.enum(destinations).optional(),
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),
  target: z.string().trim().min(1).max(120).optional(),
  value: z.string().max(600).optional(),
}).strict();
const receipt = z.object({
  ok: z.boolean(), message: z.string().max(320),
  page: z.string().max(140).optional(),
  controls: z.array(z.string().max(130)).max(60).optional(),
}).strict();
const reply = z.object({
  requestId: z.string().uuid(), sessionId: z.string().uuid(), receipt,
}).strict();

export const screenTool = {
  type: 'function' as const, endpoint: 'local', function: {
    name: 'workInCommons',
    description: 'Operate the real Agent Commons screen alongside this chat. Open an exact Library item by destination=artifact and id=fileId. Inspect first for controls. Point, highlight, click, fill or select using one current exact visible target. Use scroll with value up or down. Wait for each receipt before the next action.',
    parameters: { type: 'object', properties: {
      action: { type: 'string', enum: [...operations] },
      destination: { type: 'string', enum: [...destinations] },
      id: { type: 'string', description: 'Verified Library fileId, enabled custom app slug from listCommonsApps, project ID or agent ID for a detail page.' },
      target: { type: 'string', description: 'Exact control label or unique short visible passage. No selectors or URLs.' },
      value: { type: 'string', description: 'Non-sensitive text, visible option or scroll direction.' },
    }, required: ['action'], additionalProperties: false },
  },
};

export function parseCommand(raw: unknown) {
  const result = command.safeParse(raw);
  if (!result.success) throw new BadRequestException('Choose a supported screen action.');
  const action = result.data;
  if (action.action === 'open') {
    if (!action.destination || (['artifact', 'app', 'agent', 'project'].includes(action.destination) && !action.id)
        || (action.destination === 'artifact' && !z.string().uuid().safeParse(action.id).success))
      throw new BadRequestException('Choose a page and use its verified identifier.');
  } else if (['click', 'point', 'highlight', 'fill', 'select'].includes(action.action) && !action.target) {
    throw new BadRequestException('Inspect the page and name one control.');
  }
  if (action.action === 'scroll' && !['up','down'].includes(action.value ?? ''))
    throw new BadRequestException('Choose up or down.');
  return action;
}

export async function acceptReceipt(db: DatabaseService, agentId: string, owner: string, raw: unknown) {
  const input = reply.safeParse(raw);
  if (!input.success) throw new BadRequestException('Invalid screen response.');
  const { requestId, sessionId, receipt: value } = input.data;
  const rows = await db.execute(sql`UPDATE chat_screen_request SET receipt=${JSON.stringify(value)}::text::jsonb
    WHERE request_id=${requestId}::uuid AND session_id=${sessionId}::uuid AND agent_id=${agentId}
      AND owner_id=${owner} AND expires_at>now() AND receipt IS NULL RETURNING request_id`);
  return { accepted: !!rows.length };
}

export async function workOnScreen(db: DatabaseService, raw: unknown, scope: {
  agentId: string; sessionId: string; owner: string;
  verifyArtifact: (id: string) => Promise<unknown>;
  resolveApp?: (reference: string) => Promise<string>;
  send: (request: Record<string, unknown>) => void;
}) {
  const action = parseCommand(raw);
  if (action.action === 'open' && action.destination === 'artifact') await scope.verifyArtifact(action.id!);
  if (action.action === 'open' && action.destination === 'app') {
    const slug = await scope.resolveApp?.(action.id!);
    if (!slug || !/^[a-zA-Z0-9_-]{1,128}$/.test(slug)) throw new BadRequestException('Choose an enabled app.');
    action.id = slug;
  }
  const { agentId, sessionId, owner } = scope;
  const requestId = randomUUID();
  await db.execute(sql`DELETE FROM chat_screen_request WHERE expires_at < now()`);
  await db.execute(sql`INSERT INTO chat_screen_request(request_id, owner_id, agent_id, session_id, expires_at)
    VALUES (${requestId}::uuid, ${owner}, ${agentId}, ${sessionId}::uuid, now()+interval '28 seconds')`);
  try {
    scope.send({ requestId, agentId, sessionId, action });
    const until = Date.now() + 27_000;
    while (Date.now() < until) {
      await wait(350);
      const [row] = await db.execute(sql`SELECT receipt FROM chat_screen_request WHERE request_id=${requestId}::uuid`);
      if (row?.receipt) return receipt.parse(row.receipt);
    }
    return { ok: false, message: 'The screen did not confirm this step. Check with the user before repeating it.' };
  } finally {
    await db.execute(sql`DELETE FROM chat_screen_request WHERE request_id=${requestId}::uuid`);
  }
}
