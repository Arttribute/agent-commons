import { Module } from '@nestjs/common';
import { AgentModule } from '~/agent/agent.module';
import { DatabaseModule } from '~/modules/database';
import { UsageModule } from '~/modules/usage';
import { RealtimeController } from './realtime.controller';
import { RealtimeService } from './realtime.service';

@Module({
  imports: [AgentModule, DatabaseModule, UsageModule],
  controllers: [RealtimeController],
  providers: [RealtimeService],
})
export class RealtimeModule {}
