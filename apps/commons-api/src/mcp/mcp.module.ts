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
  imports: [DatabaseModule, OAuthModule, BillingModule],
  controllers: [McpServerController, McpToolController],
  providers: [
    MeetingDurationService,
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
