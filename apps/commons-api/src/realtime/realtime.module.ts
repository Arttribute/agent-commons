import { Module } from '@nestjs/common';
import { AgentModule } from '~/agent/agent.module';
import { DatabaseModule } from '~/modules/database';
import { UsageModule } from '~/modules/usage';
import { RealtimeController, VoiceActionController } from './realtime.controller';
import { RealtimeService } from './realtime.service';

@Module({
  imports: [AgentModule, DatabaseModule, UsageModule],
  controllers: [RealtimeController, VoiceActionController],
  providers: [RealtimeService],
})
export class RealtimeModule {}
