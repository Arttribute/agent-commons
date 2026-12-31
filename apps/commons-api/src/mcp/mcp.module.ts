import { FilesModule } from '~/files/files.module';
import { ComputerModule } from '~/computer/computer.module';
import { MeetingPlaybackService } from './meeting-playback.service';
import { MeetingEventsController } from './meeting-events.controller';
import { MeetingDurationService } from './meeting-duration.service';
import { BillingModule } from '~/billing/billing.module';
import { OAuthModule } from '~/oauth/oauth.module';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '~/modules/database/database.module';
import { McpServerService } from './mcp-server.service';
import { McpConnectionService } from './mcp-connection.service';
import { McpToolDiscoveryService } from './mcp-tool-discovery.service';
import { McpServerController } from './mcp-server.controller';
import { McpToolController } from './mcp-tool.controller';
import { McpOwnerGuard } from './mcp-owner.guard';

@Module({
  imports: [DatabaseModule, OAuthModule, BillingModule, ComputerModule, FilesModule],
  controllers: [McpServerController, McpToolController, MeetingEventsController],
  providers: [
    MeetingDurationService,
    MeetingPlaybackService,
    McpOwnerGuard,
    McpServerService,
    McpConnectionService,
    McpToolDiscoveryService,
  ],
  exports: [
    McpServerService,
    McpConnectionService,
    McpToolDiscoveryService,
  ],
})
export class McpModule {}
