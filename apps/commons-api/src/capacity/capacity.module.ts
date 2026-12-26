import { Global, Module } from '@nestjs/common';
import { BillingModule } from '~/billing/billing.module';
import { CreditModule } from '~/credit';
import { DatabaseModule } from '~/modules/database';
import { UsageModule } from '~/modules/usage';
import { AppCapacityService } from './app-capacity.service';
import { AppMeter } from './app-meter.service';
import {
  DeveloperController,
  ProjectUsageController,
} from './app-usage.controller';
import { AppUsageService } from './app-usage.service';
import { StorageBillingService } from './storage-billing.service';

/** Capacity, metering and analytics for apps built on Agent Commons. */
@Global()
@Module({
  imports: [DatabaseModule, CreditModule, BillingModule, UsageModule],
  controllers: [ProjectUsageController, DeveloperController],
  providers: [
    AppCapacityService,
    AppMeter,
    AppUsageService,
    StorageBillingService,
  ],
  exports: [AppCapacityService, AppMeter],
})
export class CapacityModule {}
