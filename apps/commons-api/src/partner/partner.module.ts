import { Module } from '@nestjs/common';
import { UsageModule } from '~/modules/usage';
import { DatabaseModule } from '~/modules/database';
import { RuntimeController } from './runtime.controller';
import { DistributionController } from './distribution.controller';
@Module({
  imports: [UsageModule, DatabaseModule],
  controllers: [RuntimeController, DistributionController],
})
export class PartnerModule {}
