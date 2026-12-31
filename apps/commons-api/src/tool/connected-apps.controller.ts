import { directMeeting } from './direct-meetings';
import { googleMeet } from './google-meet';
import { OAuthTokenInjectionService } from '~/oauth/oauth-token-injection.service';
import { ConnectorReviewService } from './connector-review.service';
import { hasToolScopes, needsReview, requiresPrivateReview } from '~/oauth/connector-policy';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { resolveCallerId } from '~/modules/auth';
import { OAuthProviderService } from '~/oauth/oauth-provider.service';
import { OAuthConnectionService } from '~/oauth/oauth-connection.service';
import { ManagedMcpService } from '~/oauth/managed-mcp.service';
import { ToolService } from './tool.service';
import { ToolInvocationService } from './tool-invocation.service';

/** Exposes provider tools to a local model without sending its chat to a cloud model. */
@Controller({ path: 'connected-apps', version: '1' })
export class ConnectedAppsController {
  constructor(
    private readonly tools: ToolService,
    private readonly providers: OAuthProviderService,
    private readonly connections: OAuthConnectionService,
    private readonly invocation: ToolInvocationService,
    private readonly mcp: ManagedMcpService,
    private readonly reviews: ConnectorReviewService,
    private readonly tokens: OAuthTokenInjectionService,
  ) {}

  private caller(req: Request) {
    const id = resolveCallerId(req);
    if (!id || (req as any).principal?.principalType === 'agent') throw new UnauthorizedException('Sign in to connect your apps.');
    return id;
  }

  @Post('account-reviews')
  @Header('Cache-Control', 'private, no-store')
  accountReview(@Req() req: Request, @Body('agentId', ParseUUIDPipe) agentId: string,
    @Body('actionId', ParseUUIDPipe) actionId: string, @Body('args') args?: Record<string, unknown>) {
    return this.reviews.proposeAccountRead(this.caller(req), agentId, actionId, args ?? {});
  }

  @Post('higgsfield-reviews')
  higgsfieldReview(@Req() req: Request, @Body('agentId', ParseUUIDPipe) agentId: string,
    @Body('actionId', ParseUUIDPipe) actionId: string, @Body('args') args: Record<string, unknown>) {
    return this.reviews.proposeHiggsfield(this.caller(req), agentId, actionId, args);
  }

  @Post('reviews/:id/estimate')
  estimate(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.review(this.caller(req), id, 'estimate');
  }

  @Get('meeting-assets/:itemId')
  assetAccess(@Req() req: Request, @Param('itemId', ParseUUIDPipe) itemId: string) {
    return this.reviews.meetingAssetAccess(this.caller(req), itemId);
  }

  @Post('meeting-assets/:itemId')
  changeAssetAccess(@Req() req: Request, @Param('itemId', ParseUUIDPipe) itemId: string, @Body() body: unknown) {
    return this.reviews.meetingAssetAccess(this.caller(req), itemId, body);
  }

  @Get('meeting-library/:agentId')
  meetingLibrary(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agentId: string) {
    return this.reviews.meetingLibrary(this.caller(req), agentId);
  }

  @Get('meeting-preferences/:agentId')
  meetingPreferences(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agentId: string) {
    return this.reviews.meetingSettings(this.caller(req), agentId);
  }

  @Post('meeting-preferences/:agentId')
  saveMeetingPreferences(@Req() req: Request, @Param('agentId', ParseUUIDPipe) agentId: string, @Body() body: unknown) {
    return this.reviews.saveMeetingSettings(this.caller(req), agentId, body);
  }

  @Post('zoom')
  @Header('Cache-Control', 'private, no-store')
  zoom(@Req() req: Request, @Body() body: unknown) {
    return directMeeting(this.tokens, this.caller(req), 'zoom', body);
  }

  @Post('teams')
  @Header('Cache-Control', 'private, no-store')
  teams(@Req() req: Request, @Body() body: unknown) {
    return directMeeting(this.tokens, this.caller(req), 'teams', body);
  }

  @Post('google-meet')
  @Header('Cache-Control', 'private, no-store')
  meet(@Req() req: Request, @Body() body: unknown) {
    return googleMeet(this.tokens, this.caller(req), body);
  }

  @Post('meeting-invitations')
  invitation(@Req() req: Request, @Body('agentId', ParseUUIDPipe) agentId: string) {
    return this.reviews.proposeInvitation(this.caller(req), agentId);
  }

  @Post('meeting-reviews')
  meetingReview(@Req() req: Request, @Body('agentId', ParseUUIDPipe) agentId: string,
    @Body('actionId', ParseUUIDPipe) actionId: string, @Body('args') args?: Record<string, unknown>) {
    return this.reviews.proposeMeeting(this.caller(req), agentId, actionId, args ?? {});
  }

  @Get('reviews/:id')
  @Header('Cache-Control', 'private, no-store')
  preview(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.review(this.caller(req), id, 'preview');
  }

  @Post('reviews/:id')
  @Header('Cache-Control', 'private, no-store')
  decide(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body('action') action: string, @Body('meeting') meeting?: unknown, @Body('approvedUsd') approvedUsd?: unknown) {
    if (action !== 'approve' && action !== 'reject') throw new BadRequestException('Choose approve or reject.');
    const caller = this.caller(req);
    if (approvedUsd !== undefined) return this.reviews.review(caller, id, action, meeting, approvedUsd);
    return meeting === undefined ? this.reviews.review(caller, id, action) : this.reviews.review(caller, id, action, meeting);
  }

  @Get()
  async catalog(@Req() req: Request, @Query('discover') discover?: string) {
    const ownerId = this.caller(req);
    const [tools, providers] = await Promise.all([this.tools.getAllTools({ ownerType: 'platform', visibility: 'platform' }), this.providers.listProviders()]);
    const apps = await Promise.all(providers.filter((p) => !requiresPrivateReview(p.providerKey) && !['zoom', 'teams'].includes(p.providerKey)).map(async (provider) => {
      const connection = await this.connections.getConnectionByOwner(ownerId, provider.providerKey, 'user');
      const appTools = tools.filter((tool) => tool.apiSpec?.authType === 'oauth2' && tool.apiSpec.oauthProviderKey === provider.providerKey);
      const scopes = [...new Set([...((provider.scopes as any)?.default ?? []), ...appTools.flatMap((tool) => tool.apiSpec?.oauthScopes ?? [])])];
      if (provider.providerKey === 'hubspot_mcp') {
        let error: string | undefined;
        const remote = connection?.status === 'active' && discover === '1' ? await this.mcp.list(ownerId, 'hubspot_mcp', connection.connectionId).catch(() => { error = 'Unable to discover HubSpot actions. Check the account connection.'; return []; }) : [];
        return { id: 'oauth:hubspot_mcp', providerKey: provider.providerKey, name: provider.displayName, connected: connection?.status === 'active', connectionId: connection?.connectionId, accountName: connection?.providerUserEmail || connection?.providerUserName, scopes: [], error, tools: remote.slice(0, 90).map((tool) => ({ name: `hubspot_mcp__${tool.name}`, readOnly: tool.annotations?.readOnlyHint === true && tool.annotations?.destructiveHint !== true, schema: { type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.inputSchema } } })) };
      }
      return { id: `oauth:${provider.providerKey}`, providerKey: provider.providerKey, name: provider.displayName, connected: connection?.status === 'active', connectionId: connection?.connectionId, accountName: connection?.providerUserEmail || connection?.providerUserName, scopes, tools: connection?.status === 'active' ? appTools.filter((tool) => hasToolScopes(connection.scopes, tool.apiSpec?.oauthScopes, connection.disabledScopes)).map((tool) => ({ schema: tool.schema, readOnly: !needsReview(tool.apiSpec!), name: tool.name })) : [] };
    }));
    return { apps };
  }

  @Post(':name/invoke')
  async invoke(@Req() req: Request, @Param('name') name: string, @Body() args: Record<string, unknown>) {
    const ownerId = this.caller(req);
    if (!args || typeof args !== 'object' || Array.isArray(args) || JSON.stringify(args).length > 16000) throw new BadRequestException('Provide a JSON object with up to 16,000 characters.');
    const { _commonsConnectionId, _commonsConfirmed, confirmed: _ignored, ...inputArgs } = args;
    const expectedConnectionId = typeof _commonsConnectionId === "string" ? _commonsConnectionId : undefined;
    if (name.startsWith('hubspot_mcp__')) {
      if (!expectedConnectionId) throw new BadRequestException('Select the HubSpot account first.');
      return this.mcp.invoke(ownerId, 'hubspot_mcp', name.slice('hubspot_mcp__'.length), inputArgs, _commonsConfirmed === true, expectedConnectionId);
    }
    const tool = await this.tools.getToolByName(name);
    const spec = tool.apiSpec;
    if (tool.ownerType !== 'platform' || tool.visibility !== 'platform' || spec?.authType !== 'oauth2' || !spec.oauthProviderKey) throw new NotFoundException('Connected app tool not found.');
    if (requiresPrivateReview(spec.oauthProviderKey)) {
      throw new ForbiddenException('Use a private agent chat and approve this Google action once.');
    }
    const connection = await this.connections.getConnectionByOwner(ownerId, spec.oauthProviderKey, 'user');
    if (connection?.status !== 'active' || !hasToolScopes(connection.scopes, spec.oauthScopes, connection.disabledScopes)) throw new UnauthorizedException('Connect this app and approve the required permissions first.');
    if (expectedConnectionId && connection.connectionId !== expectedConnectionId) throw new UnauthorizedException('The connected account changed. Select the app again.');
    const approved = _commonsConfirmed === true && !!expectedConnectionId;
    return this.invocation.invokeDynamicTool(spec, inputArgs, {
      sessionInitiator: ownerId, expectedConnectionId: connection.connectionId, approved,
    });
  }
}
