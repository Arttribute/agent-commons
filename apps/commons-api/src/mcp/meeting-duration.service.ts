import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { EntitlementsService } from '~/billing/entitlements.service';
import { DatabaseService } from '~/modules/database';
import { McpServerService } from './mcp-server.service';
import { runMeeting } from './meeting-client';
import type { MeetingConnection } from './meeting-tools';

@Injectable()
export class MeetingDurationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MeetingDurationService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly entitlements: EntitlementsService,
    private readonly servers: McpServerService,
  ) {}

  async limit(ownerId: string) {
    const plan = await this.entitlements.getPlan(ownerId);
    if (['plus', 'pro', 'max'].includes(plan.key)) return null;
    const [grant] = await this.db.execute(sql`select 1 from meeting_duration_grant where principal_id = ${ownerId}`);
    return grant ? null : 15;
  }

  async track(serverId: string, botId: string, start: number, config: MeetingConnection) {
    // Include lobby time. Recall also has its own 900-second recording limit.
    const due = new Date(start + 900_000).toISOString();
    try {
      await this.db.execute(sql`insert into meeting_leave_deadline(server_id,bot_id,due_at,retry_at)
        values (${serverId}, ${botId}, ${due}, ${due}::timestamptz - interval '10 seconds')
        on conflict (server_id,bot_id) do nothing`);
    } catch {
      // Do not leave a new bot active if its backup deadline cannot be saved.
      await runMeeting(config, serverId, start > Date.now() ? 'agc_recall_cancel' : 'agc_recall_leave', { meetingId: botId });
      throw new Error('Unable to set the meeting deadline');
    }
  }

  async forget(serverId: string, botId: string) {
    await this.db.execute(sql`delete from meeting_leave_deadline where server_id=${serverId} and bot_id=${botId}`);
  }

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), 8_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      // Claim work across replicas without holding locks during provider calls.
      const rows = await this.db.execute<{ server_id: string; bot_id: string; expired: boolean }>(sql`
        with due as (select server_id, bot_id from meeting_leave_deadline where retry_at <= now()
          order by retry_at limit 20 for update skip locked)
        update meeting_leave_deadline d set retry_at = now() + interval '45 seconds'
          from due where d.server_id = due.server_id and d.bot_id = due.bot_id
        returning d.server_id, d.bot_id, d.due_at < now() - interval '15 minutes' as expired`);
      await Promise.all(rows.map(async ({ server_id, bot_id, expired }) => {
        try {
          if (!expired) {
            const server = await this.servers.record(server_id);
            const config = await this.servers.meetingAccount(server);
            if (config.provider === 'recall') {
              // This also verifies Recall's agent_commons metadata before leaving.
              await runMeeting(config, server_id, 'agc_recall_leave', { meetingId: bot_id });
            }
          }
          await this.forget(server_id, bot_id);
        } catch { this.logger.warn('Meeting deadline could not be confirmed. Will retry.'); }
      }));
    } catch { this.logger.warn('Meeting deadlines unavailable. Will retry.'); }
    finally { this.running = false; }
  }
}
