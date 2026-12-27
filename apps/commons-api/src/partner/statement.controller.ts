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
import { UNITS_PER_USD } from '~/billing/rate-card';
import { ownerList, ownersOf } from '~/capacity/app-owner.service';
import { balanceOf } from '~/credit/project-billing';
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
    // Dollars and plan credits are kept in separate accounts of one owner. An
    // app that moved here shows what it spent before as well.
    const dollars = sql`starts_with(principal_id, ${balanceOf('')})`;
    res.setHeader('Cache-Control', 'private, no-store');
    const entries = await this.db.execute(sql`
    select to_char(created_at at time zone 'UTC','YYYY-MM-DD') as day,
      event_type as service, coalesce(metadata->>'modelId',metadata->>'model') as model,
      agent_id as "agentId",
      sum(case when metadata->>'calls' ~ '^[0-9]{1,9}$' then (metadata->>'calls')::bigint else 1 end)::float8 as entries,
      -coalesce(sum(amount) filter (where not ${dollars}),0)::float8 as credits,
      -coalesce(sum(amount) filter (where ${dollars}),0)::float8 / ${UNITS_PER_USD} as "priceUsd",
      sum(case when metadata->>'inputTokens' ~ '^[0-9]{1,12}$' then (metadata->>'inputTokens')::bigint else 0 end) as "inputTokens",
      sum(case when metadata->>'outputTokens' ~ '^[0-9]{1,12}$' then (metadata->>'outputTokens')::bigint else 0 end) as "outputTokens",
      sum(case when metadata->>'durationMs' ~ '^[0-9]{1,12}$' then (metadata->>'durationMs')::bigint else 0 end) as "durationMs",
      sum(case when metadata->>'units' ~ '^[0-9]{1,12}$' then (metadata->>'units')::bigint else 0 end) as units
    from credit_ledger_entry
    where (principal_id = ${ownersOf(p)} or principal_id in (
        select ${balanceOf('')} || id from unnest(${ownerList(p)}) id)) and created_at>=${start}::timestamptz and created_at<${end}::timestamptz
      and metadata->'commonsBilling'->>'projectId'=${p.projectId}
      and voided_at is null and direction='debit'
    group by 1,2,3,4 order by 1,2,3,4`);
    const rows = Array.from(entries, (item) => ({
      ...item,
      entries: Number(item.entries),
      credits: Number(item.credits),
      priceUsd: Number(item.priceUsd),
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
        // Calls paid from the prepaid dollar balance.
        debitedUsd:
          Math.round(rows.reduce((sum, item) => sum + item.priceUsd, 0) * 1e4) /
          1e4,
        rows,
      },
    };
  }
}
