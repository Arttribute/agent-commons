import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '~/modules/database';
import { requireProject, type ProjectRequest } from './runtime.controller';

export function period(month: string) {
  if (!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(month))
    throw new BadRequestException('Expected YYYY-MM in UTC');
  const first = new Date(month + '-01T00:00:00Z');
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return [first.toISOString(), end.toISOString()];
}

// Reconcile captured credits only. API latency, retries and failed requests
// are operational telemetry and cannot be converted into compute seconds.
@Controller({ version: '1', path: 'project-billing' })
export class StatementController {
  constructor(private readonly db: DatabaseService) {}
  @Get()
  async statement(
    @Req() req: ProjectRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('month') month = new Date().toISOString().slice(0, 7),
  ) {
    const p = requireProject(req, 'billing:read');
    const [start, end] = period(month);
    res.setHeader('Cache-Control', 'private, no-store');
    const entries = await this.db.execute(sql`
    select to_char(created_at at time zone 'UTC','YYYY-MM-DD') as day,
      event_type as service, coalesce(metadata->>'modelId',metadata->>'model') as model,
      agent_id as "agentId", count(*)::int as entries, -sum(amount)::bigint as credits,
      sum(case when metadata->>'inputTokens' ~ '^[0-9]{1,12}$' then (metadata->>'inputTokens')::bigint else 0 end) as "inputTokens",
      sum(case when metadata->>'outputTokens' ~ '^[0-9]{1,12}$' then (metadata->>'outputTokens')::bigint else 0 end) as "outputTokens",
      sum(case when metadata->>'durationMs' ~ '^[0-9]{1,12}$' then (metadata->>'durationMs')::bigint else 0 end) as "durationMs",
      sum(case when metadata->>'units' ~ '^[0-9]{1,12}$' then (metadata->>'units')::bigint else 0 end) as units
    from credit_ledger_entry
    where principal_id=${p.principalId} and created_at>=${start}::timestamptz and created_at<${end}::timestamptz
      and metadata->'commonsBilling'->>'projectId'=${p.projectId}
      and metadata->'commonsBilling'->>'workspaceId'=${p.workspaceId!}
      and voided_at is null and direction='debit'
    group by 1,2,3,4 order by 1,2,3,4`);
    const rows = Array.from(entries, (item) => ({
      ...item,
      credits: Number(item.credits),
      inputTokens: Number(item.inputTokens),
      outputTokens: Number(item.outputTokens),
      durationMs: Number(item.durationMs),
      units: Number(item.units),
    }));
    return {
      data: {
        projectId: p.projectId,
        month,
        currency: 'credits',
        debited: rows.reduce((sum, item) => sum + item.credits, 0),
        rows,
      },
    };
  }
}
