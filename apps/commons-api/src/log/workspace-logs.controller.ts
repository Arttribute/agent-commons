import { BadRequestException, Controller, ForbiddenException, Get, Header, Query, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';
import { resolveCallerId } from '~/modules/auth/owner.guard';
import { DatabaseService } from '~/modules/database/database.service';

const id = /^[A-Za-z0-9_-]{1,128}$/;
const periods = new Map([['1h', 1], ['12h', 12], ['24h', 24], ['7d', 168], ['30d', 720]]);

/** The developer console verifies logs.read with Identity before delegating
 * the personal account or the team principal. A project key cannot do this. */
@Controller({ version: '1', path: 'developer/logs' })
export class WorkspaceLogsController {
  constructor(private readonly db: DatabaseService) {}

  @Get('activity')
  @Header('Cache-Control', 'private, no-store')
  async activity(
    @Req() req: Request,
    @Query('workspaceId') workspaceId: string,
    @Query('view') view: string,
    @Query('source') source?: string,
    @Query('range') range?: string,
  ) {
    const actor = (req as Request & { principal?: ApiKeyPrincipal }).principal;
    const account = resolveCallerId(req);
    if (!actor || actor.projectId || actor.principalType !== 'service' ||
        !actor.scopes?.includes('activity:read') || !account || account === actor.principalId) {
      throw new ForbiddenException('Workspace logs require the signed-in developer console');
    }
    if (typeof workspaceId !== 'string' || !id.test(workspaceId) ||
        (view !== 'agents' && view !== 'workflows') ||
        (source !== undefined && (typeof source !== 'string' || !id.test(source))) ||
        (range !== undefined && !periods.has(range))) {
      throw new BadRequestException('Choose a workspace, activity view and valid filters');
    }
    const team = account === workspaceId;
    if (!team && account.startsWith('wsp_')) throw new ForbiddenException('Workspace mismatch');

    // Ownership is checked in the same query as the log rows, including when
    // a resource has moved since the URL or source picker was populated.
    const agents = sql`
      select agent_id, name from agent
      where coalesce(nullif(owner_user_id, ''), owner) = ${account}
        and (workspace_id = ${workspaceId} or (workspace_id is null and ${!team}))
        and (${!team} or not is_system_managed)`;
    const sources = view === 'agents'
      ? sql`select agent_id as id, name as label from scoped_agents`
      : sql`select workflow_id as id, name as label from workflow
            where (owner_type = 'user' and owner_id = ${account})
               or (owner_type = 'agent' and owner_id in (select agent_id from scoped_agents))`;
    const hours = range && periods.get(range);
    const since = hours ? new Date(Date.now() - hours * 3_600_000).toISOString() : null;
    const events = view === 'agents' ? sql`
      select l.log_id as id, l.action, l.status, l.message, l.created_at as timestamp,
             l.response_time as "responseTime", l.session_id as "sessionId", l.tools
      from agent_log l where l.agent_id = s.id
        ${since ? sql`and l.created_at >= ${since}::timestamptz` : sql``}
      order by l.created_at desc, l.log_id desc limit ${source && since ? 300 : 100}`
    : sql`
      select e.execution_id as "executionId", e.workflow_id as "workflowId", e.agent_id as "agentId",
             e.session_id as "sessionId", e.status, e.started_at as "startedAt", e.completed_at as "completedAt",
             e.created_at as "createdAt", e.input_data as "inputData", e.output_data as "outputData",
             e.node_results as "nodeResults", e.current_node as "currentNode",
             e.error_message as "errorMessage", e.paused_at_node as "pausedAtNode"
      from workflow_execution e where e.workflow_id = s.id
        and (e.agent_id is null or e.agent_id in (select agent_id from scoped_agents))
        and (e.session_id is null or exists (
          select 1 from session se join scoped_agents a on a.agent_id = se.agent_id where se.session_id = e.session_id
        ))
        ${since ? sql`and coalesce(e.started_at, e.created_at) >= ${since}::timestamptz` : sql``}
      order by e.created_at desc, e.execution_id desc limit 75`;

    // Return the complete scoped picker, but only read events for its selection.
    // Workflow approval tokens, definitions and other private fields stay out.
    const rows = await this.db.execute(sql`
      with scoped_agents as (${agents}), sources as (${sources})
      select s.id, s.label,
        case when ${source ? sql`s.id::text = ${source}` : sql`true`}
          then coalesce((select json_agg(event) from (${events}) event), '[]'::json)
          else '[]'::json end as entries
      from sources s order by s.label, s.id`);
    return { data: { workspaceId, view, sources: Array.from(rows) } };
  }
}
