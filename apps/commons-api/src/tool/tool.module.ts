import { forwardRef, Module } from '@nestjs/common';
import { AgentModule } from '../agent';
import { ToolController } from './tool.controller';
import { DesktopSearchController } from './desktop-search.controller';
import { ConnectorReviewService } from './connector-review.service';
import { SocialsController } from './socials.controller';
import { ConnectedAppsController } from './connected-apps.controller';
import { WorkflowController } from './workflow.controller';
import { ToolKeyController } from './tool-key.controller';
import { ToolPermissionController } from './tool-permission.controller';
import { ToolService } from './tool.service';
import { CommonToolService } from './tools/common-tool.service';
import { ToolKeyService } from './tool-key.service';
import { ToolAccessService } from './tool-access.service';
import { ToolLoaderService } from './tool-loader.service';
import { WorkflowService } from './workflow.service';
import { WorkflowExecutorService } from './workflow-executor.service';
import { ToolInvocationService } from './tool-invocation.service';
import { OAuthModule } from '~/oauth/oauth.module';
import { GoalModule } from '../goal';
import { TaskModule } from '../task';
import { PinataModule } from '~/pinata/pinata.module';
import { SpaceModule } from '../space/space.module';
import { McpModule } from '../mcp/mcp.module';
import { SkillModule } from '../skill/skill.module';
import { OwnerGuard } from '~/modules/auth';
import { EthereumToolService } from './tools/ethereum-tool.service';
import { FilesModule } from '~/files';
import { ComputerModule } from '~/computer';
import { CodeProjectModule } from '~/code-project';
import { UsageModule } from '~/modules/usage';
import { CapabilityProviderModule } from '~/provider';
import { UiPluginModule } from '~/ui-plugin';
import { BrainModule } from '~/brain';
import { MediaModule } from '~/media';
import { ArcadeModule } from '~/arcade';
import { WalletModule } from '~/wallet/wallet.module';

@Module({
  imports: [
    forwardRef(() => AgentModule),
    forwardRef(() => PinataModule),
    forwardRef(() => GoalModule),
    forwardRef(() => TaskModule),
    forwardRef(() => SpaceModule),
    McpModule,
    SkillModule,
    FilesModule,
    ComputerModule,
    CodeProjectModule,
    UsageModule,
    OAuthModule,
    CapabilityProviderModule,
    UiPluginModule,
    BrainModule,
    MediaModule,
    ArcadeModule,
    WalletModule,
  ],
  controllers: [
    DesktopSearchController,
    ConnectedAppsController,
    SocialsController,
    ToolController,
    WorkflowController,
    ToolKeyController,
    ToolPermissionController,
  ],
  providers: [
    ToolService,
    CommonToolService,
    ToolKeyService,
    ToolAccessService,
    ToolLoaderService,
    WorkflowService,
    WorkflowExecutorService,
    ToolInvocationService,
    ConnectorReviewService,
    EthereumToolService,
    OwnerGuard,
  ],
  exports: [
    CommonToolService,
    ToolService,
    ToolKeyService,
    ToolAccessService,
    ToolLoaderService,
    WorkflowService,
    WorkflowExecutorService,
    ToolInvocationService,
    ConnectorReviewService,
    EthereumToolService,
  ],
})
export class ToolModule {
  // Static tools are kept in memory only, not synced to database
}
