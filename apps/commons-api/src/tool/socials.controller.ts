import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { resolveCallerId } from '~/modules/auth';
import { SocialAccountService } from '~/oauth/social-account.service';
import { network, networks, socialDraft } from '~/oauth/social-profile';
import { McpToolDiscoveryService } from '~/mcp/mcp-tool-discovery.service';
import { ConnectorReviewService } from './connector-review.service';

@Controller({ path: 'socials', version: '1' })
export class SocialsController {
  constructor(private readonly accounts: SocialAccountService, private readonly tools: McpToolDiscoveryService,
    private readonly reviews: ConnectorReviewService) {}

  private owner(req: Request) {
    const id = resolveCallerId(req);
    if (!id || (req as any).principal?.principalType === 'agent') throw new ForbiddenException('Sign in as the agent owner.');
    return id;
  }

  @Get(':agentId')
  list(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agent: string) {
    return this.accounts.list(this.owner(req), agent);
  }

  @Post(':agentId/:provider/connect')
  connect(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agent: string, @Param('provider') provider: string) {
    return this.accounts.connect(this.owner(req), agent, network(provider));
  }

  @Patch(':agentId/:provider')
  permission(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agent: string,
    @Param('provider') provider: string, @Body('approvalMode') mode: unknown, @Body('labeled') labeled: unknown) {
    return this.accounts.permission(this.owner(req), agent, network(provider), mode, labeled);
  }

  @Post(':agentId/:provider/posts')
  async propose(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agent: string,
    @Param('provider') key: string, @Body() args: Record<string, unknown>) {
    const owner = this.owner(req);
    const provider = network(key);
    await this.accounts.requireOwner(owner, agent);
    socialDraft(provider, args);
    const tools = await this.tools.getToolsByOwner({ ownerType: 'agent', ownerId: agent });
    const matches = tools.filter(t => t.toolName === networks[provider].action);
    if (matches.length !== 1 || matches[0].approvalMode !== 'request' ||
        !(await this.tools.isSocialAction(matches[0].serverId, agent, provider))) {
      throw new BadRequestException('Connect a labeled account and set publishing to Request first.');
    }
    return this.reviews.proposeMcp(owner, agent, matches[0], args);
  }

  @Delete(':agentId/:provider')
  disconnect(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agent: string, @Param('provider') provider: string) {
    return this.accounts.disconnect(this.owner(req), agent, network(provider));
  }
}
