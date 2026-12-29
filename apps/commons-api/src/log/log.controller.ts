import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { LogService } from './log.service';
import { OwnerGuard, OwnerOnly } from '~/modules/auth';

@Controller({ version: '1', path: 'logs' })
@UseGuards(OwnerGuard)
@OwnerOnly({ table: 'agent', idParam: 'agentId', privateLogs: true })
export class LogController {
  constructor(private readonly logService: LogService) {}

  /** GET /v1/logs/agents/:agentId/observability?from=<iso>&to=<iso>&limit=<n> */
  @Get('agents/:agentId/observability')
  async getAgentObservability(
    @Param('agentId') agentId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    return this.logService.getAgentObservability({
      agentId,
      from,
      to,
      limit,
    });
  }

  /** GET /v1/logs/agents/:agentId?limit=<n>&sessionId=<id> */
  @Get('agents/:agentId')
  async getAgentLogs(
    @Param('agentId') agentId: string,
    @Query('limit') limit?: string,
    @Query('sessionId') sessionId?: string,
  ) {
    const logs = await this.logService.getAllAgentLogs({ agentId });
    let result = logs;
    if (sessionId) result = result.filter((l) => l.sessionId === sessionId);
    if (limit) result = result.slice(0, parseInt(limit, 10));
    return { data: result };
  }
}
