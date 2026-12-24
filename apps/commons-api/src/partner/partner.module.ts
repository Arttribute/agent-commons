import { PartnerMediaController } from './media.controller';
import { StatementController } from './statement.controller';
import { StorageController } from './storage.controller';
import { Module } from '@nestjs/common';
import { UsageModule } from '~/modules/usage';
import { DatabaseModule } from '~/modules/database';
import { RuntimeController } from './runtime.controller';
import { DistributionController } from './distribution.controller';
@Module({
  imports: [UsageModule, DatabaseModule],
  controllers: [
    RuntimeController,
    PartnerMediaController,
    DistributionController,
    StorageController,
    StatementController,
  ],
})
export class PartnerModule {}
