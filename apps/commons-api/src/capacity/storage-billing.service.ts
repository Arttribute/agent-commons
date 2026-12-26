import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DeveloperBillingService } from '~/billing/developer-billing.service';
import { freeStorageGb, storagePerGbMonth } from '~/billing/rate-card';
import { CreditService } from '~/credit/credit.service';
import { DatabaseService } from '~/modules/database/database.service';
import { storageDay } from '~/partner/storage-totals';

/**
 * Charges a developer balance once a day (UTC) for private storage above the
 * free gigabyte. Apps on plan credits keep the included allowance.
 */
@Injectable()
export class StorageBillingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageBillingService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: DatabaseService,
    private readonly credits: CreditService,
    private readonly developer: DeveloperBillingService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(
      () =>
        void this.charge().catch((error) =>
          this.logger.warn(`Storage charge failed: ${error.message}`),
        ),
      1_800_000,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async charge(now = new Date()) {
    const day = now.toISOString().slice(0, 10);
    const rows = await this.db.execute(sql`
      select s.project_id, s.workspace_id, s.principal_id, s.bytes::float8 as bytes
      from app_storage s join developer_account a on a.principal_id = s.principal_id and a.active
      where s.bytes > ${freeStorageGb * 1e9} and (s.charged_day is null or s.charged_day < ${day}::date)
      order by s.project_id limit 500`);
    for (const row of rows) {
      const owner = String(row.principal_id);
      const payer = await this.developer.payer(owner);
      if (!payer) continue;
      const bytes = Number(row.bytes);
      const units = this.developer.units(
        storageDay(bytes, storagePerGbMonth, now),
        0,
      );
      try {
        if (units)
          await this.credits.record({
            principalId: payer.account,
            principalType: 'user',
            amount: units,
            direction: 'debit',
            eventType: 'storage',
            sourcePlatform: 'agent_commons',
            // A second instance or a retry finds the same day already charged.
            idempotencyKey: `storage:${row.project_id}:${row.workspace_id}:${day}`,
            description: `Private storage, ${(bytes / 1e9).toFixed(1)} GB`,
            metadata: {
              units: Math.round(bytes / 1e6),
              commonsBilling: {
                projectId: row.project_id,
                workspaceId: row.workspace_id,
                principalId: owner,
              },
            },
            createdBy: 'metering',
          });
      } catch (error) {
        // An empty balance never deletes files. That day is simply not charged.
        if (
          !(error instanceof HttpException) ||
          error.getStatus() !== HttpStatus.PAYMENT_REQUIRED
        )
          throw error;
      }
      await this.db.execute(sql`
        update app_storage set charged_day = ${day}::date
        where project_id = ${String(row.project_id)} and workspace_id = ${String(row.workspace_id)}`);
    }
    return rows.length;
  }
}
