import { Module } from '@nestjs/common';
import { LogService } from './log.service';
import { LogController } from './log.controller';
import { WorkspaceLogsController } from './workspace-logs.controller';

@Module({
  imports: [],
  controllers: [LogController, WorkspaceLogsController],
  providers: [LogService],
  exports: [LogService],
})
export class LogModule {}
