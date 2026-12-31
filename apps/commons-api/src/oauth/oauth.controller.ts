// src/oauth/oauth.controller.ts

import {
  Controller,
  Post,
  Get,
  Delete,
  Put,
  Body,
  Param,
  Query,
  Req,
  Res,
  HttpException,
  HttpStatus,
  Header,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { pendingWorkspaceScopes, requiresPrivateReview, hasToolScopes } from './connector-policy';
import { OAuthProviderService } from './oauth-provider.service';
import { OAuthConnectionService } from './oauth-connection.service';
import { OAuthFlowService } from './oauth-flow.service';
import {
  InitiateOAuthFlowDto,
  InitiateOAuthFlowResponseDto,
  OAuthCallbackQueryDto,
  OAuthCallbackResponseDto,
  ListOAuthProvidersResponseDto,
  ListOAuthConnectionsResponseDto,
  GetOAuthConnectionResponseDto,
  RefreshOAuthTokenResponseDto,
  RevokeOAuthConnectionResponseDto,
  TestOAuthConnectionResponseDto,
  UpdateOAuthConnectionDto,
  UpdateOAuthConnectionResponseDto,
  GetOAuthProviderResponseDto,
  OAuthProviderDto,
  OAuthConnectionDto,
} from './dto/oauth.dto';
import { Public } from '../modules/auth/public.decorator';
import { resolveCallerId } from '../modules/auth/owner.guard';

function redirectOAuthError(res: Response, code = 'oauth_failed') {
  return res.redirect(`/oauth/error?code=${encodeURIComponent(code)}`);
}

@Controller({ version: '1', path: 'oauth' })
export class OAuthController {
  constructor(
    private readonly providerService: OAuthProviderService,
    private readonly connectionService: OAuthConnectionService,
    private readonly flowService: OAuthFlowService,
  ) {}

  private permissionOwner(req: Request) {
    const ownerId = resolveCallerId(req);
    if (!ownerId || (req as any).principal?.principalType === 'agent') {
      throw new HttpException('Sign in as the account owner.', HttpStatus.FORBIDDEN);
    }
    return ownerId;
  }

  @Get('workspace-permissions')
  @Header('Cache-Control', 'private, no-store')
  async workspacePermissions(@Req() req: Request) {
    return { choices: await this.connectionService.workspacePermissions(this.permissionOwner(req)) };
  }

  @Put('workspace-permissions')
  @Header('Cache-Control', 'private, no-store')
  async setWorkspacePermission(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.connectionService.saveWorkspacePermission(this.permissionOwner(req), body);
  }

  private async requireOwnedConnection(req: Request, connectionId: string) {
    const callerId = resolveCallerId(req);
    if (!callerId) {
      throw new HttpException(
        'User identity required',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const connection = await this.connectionService.getConnection(connectionId);
    if (
      connection.ownerType !== 'user' ||
      connection.ownerId.toLowerCase() !== callerId.toLowerCase()
    ) {
      // Do not reveal whether another user's connection ID exists.
      throw new HttpException('Connection not found', HttpStatus.NOT_FOUND);
    }
    return connection;
  }

  private async toConnectionDto(conn: any): Promise<OAuthConnectionDto> {
    const [provider, canRefresh] = await Promise.all([
      this.providerService.getProviderById(conn.providerId),
      this.connectionService.hasRefreshToken(conn.connectionId),
    ]);
    const workspace = requiresPrivateReview(provider.providerKey);
    const choices = workspace ? await this.connectionService.workspacePermissions(conn.ownerId) : {};
    // Raw provider scopes remain accurate. Map broad legacy consent to individual actions separately.
    const covered = workspace ? Object.values(provider.scopes as Record<string, string[]>).flat().filter(scope =>
      scope.startsWith('https://www.googleapis.com/auth/') && hasToolScopes(conn.scopes ?? [], [scope])) : [];
    return {
      connectionId: conn.connectionId,
      ...(workspace && { coveredScopes: covered, disabledScopes: Object.keys(choices).filter(key => choices[key] === false) }),
      ownerId: conn.ownerId,
      ownerType: conn.ownerType as 'user' | 'agent',
      providerKey: provider.providerKey,
      providerDisplayName: provider.displayName,
      providerLogoUrl: provider.logoUrl || '',
      providerUserEmail: conn.providerUserEmail || '',
      providerUserName: conn.providerUserName || '',
      scopes: conn.scopes || [],
      status: conn.status as any,
      canRefresh,
      displayName: conn.displayName || undefined,
      description: conn.description || undefined,
      accessTokenExpiresAt: conn.accessTokenExpiresAt || undefined,
      lastRefreshedAt: conn.lastRefreshedAt || undefined,
      lastUsedAt: conn.lastUsedAt || undefined,
      usageCount: conn.usageCount || 0,
      lastError: conn.lastError ? 'Please reconnect this account.' : undefined,
      lastErrorAt: conn.lastErrorAt || undefined,
      createdAt: conn.createdAt,
      updatedAt: conn.updatedAt,
    };
  }

  // ==================== Provider Endpoints ====================

  /**
   * GET /v1/oauth/providers
   * List all available OAuth providers
   */
  @Get('providers')
  @Public()
  async listProviders(): Promise<ListOAuthProvidersResponseDto> {
    const providers = await this.providerService.listProviders();

    const providersDto: OAuthProviderDto[] = providers.map((p) => ({
      providerId: p.providerId,
      providerKey: p.providerKey,
      displayName: p.displayName,
      description: p.description || '',
      logoUrl: p.logoUrl || '',
      defaultScopes:
        typeof p.scopes === 'object' && p.scopes !== null
          ? (p.scopes as any).default || []
          : [],
      ...(requiresPrivateReview(p.providerKey) && { supportsWorkspacePermissions: true }),
      pendingScopes: pendingWorkspaceScopes(p.providerKey, Object.values(p.scopes as Record<string, string[]> ?? {}).flat()),
      isActive: p.isActive,
      isPlatform: p.isPlatform,
    }));

    return { providers: providersDto };
  }

  /**
   * GET /v1/oauth/providers/:providerKey
   * Get provider details including auth URL and scope groups
   */
  @Get('providers/:providerKey')
  @Public()
  async getProvider(
    @Param('providerKey') providerKey: string,
  ): Promise<GetOAuthProviderResponseDto> {
    const provider = await this.providerService.getProvider(providerKey);

    if (!provider) {
      throw new HttpException('Provider not found', HttpStatus.NOT_FOUND);
    }

    return {
      provider: {
        providerId: provider.providerId,
        providerKey: provider.providerKey,
        displayName: provider.displayName,
        description: provider.description || '',
        logoUrl: provider.logoUrl || '',
        authUrl: provider.authUrl,
        defaultScopes:
          typeof provider.scopes === 'object' && provider.scopes !== null
            ? (provider.scopes as any).default || []
            : [],
        scopeGroups:
          typeof provider.scopes === 'object' && provider.scopes !== null
            ? (provider.scopes as Record<string, string[]>)
            : {},
        authorizationParams:
          typeof provider.authorizationParams === 'object' &&
          provider.authorizationParams !== null
            ? (provider.authorizationParams as Record<string, any>)
            : {},
        ...(requiresPrivateReview(provider.providerKey) && { supportsWorkspacePermissions: true }),
        pendingScopes: pendingWorkspaceScopes(provider.providerKey, Object.values(provider.scopes as Record<string, string[]> ?? {}).flat()),
        isActive: provider.isActive,
        isPlatform: provider.isPlatform,
      },
    };
  }

  // ==================== OAuth Flow Endpoints ====================

  /**
   * POST /v1/oauth/connect
   * Initiate OAuth flow - returns authorization URL
   */
  @Post('connect')
  async initiateFlow(
    @Body() dto: InitiateOAuthFlowDto,
    @Req() req: Request,
  ): Promise<InitiateOAuthFlowResponseDto> {
    const ownerId = resolveCallerId(req);
    if (!ownerId || (req as any).principal?.principalType === 'agent') {
      throw new HttpException('User identity required', HttpStatus.UNAUTHORIZED);
    }
    const appOrigin = process.env.APP_ORIGIN ||
      (process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : '');
    if (!appOrigin || !/^[a-z0-9_-]+$/.test(dto.providerKey)) {
      throw new HttpException('Invalid OAuth configuration', HttpStatus.BAD_REQUEST);
    }
    const redirectUri = new URL('/api/oauth/callback/' + dto.providerKey, appOrigin).href;
    if (dto.redirectUri && dto.redirectUri !== redirectUri) {
      throw new HttpException('Unregistered OAuth callback', HttpStatus.BAD_REQUEST);
    }
    const result = await this.flowService.initiateFlow({
      userId: ownerId,
      providerKey: dto.providerKey,
      requestedScopes: dto.scopes,
      redirectUri,
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });

    return {
      authorizationUrl: result.authorizationUrl,
      state: result.state,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes from now
    };
  }

  /**
   * GET /v1/oauth/callback/:providerKey
   * OAuth callback endpoint - exchanges code for tokens
   */
  @Get('callback/:providerKey')
  @Public()
  async handleCallback(
    @Param('providerKey') providerKey: string,
    @Query() query: OAuthCallbackQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      // Handle OAuth errors from provider
      if (query.error) {
        return redirectOAuthError(res, 'provider_authorization_failed');
      }

      if (!query.code) {
        return redirectOAuthError(res, 'missing_authorization_code');
      }

      // Exchange code for tokens
      const result = await this.flowService.handleCallback({
        code: query.code,
        state: query.state,
        redirectUri: `${req.protocol}://${req.get('host')}/api/oauth/callback/${providerKey}`,
        expectedProviderKey: providerKey,
      });
      if (result.providerKey !== providerKey) {
        throw new Error('OAuth callback provider does not match state');
      }

      // Redirect to success page
      return res.redirect(
        `/oauth/success?connectionId=${result.connectionId}&provider=${providerKey}`,
      );
    } catch (error) {
      console.error('OAuth callback failed');

      return redirectOAuthError(res, 'callback_failed');
    }
  }

  // ==================== Connection Management Endpoints ====================

  /**
   * GET /v1/oauth/connections
   * List user's OAuth connections
   */
  @Get('connections')
  async listConnections(
    @Query('ownerId') ownerId: string,
    @Query('ownerType') ownerType: 'user' | 'agent' = 'user',
    @Req() req: Request,
  ): Promise<ListOAuthConnectionsResponseDto> {
    const effectiveOwnerId = resolveCallerId(req);
    if (!effectiveOwnerId) {
      throw new HttpException(
        'User identity required',
        HttpStatus.UNAUTHORIZED,
      );
    }
    const connections = await this.connectionService.listConnections({
      ownerId: effectiveOwnerId,
      ownerType: 'user',
    });

    const connectionsWithProviderInfo = await Promise.all(
      connections.map((conn) => this.toConnectionDto(conn)),
    );

    return { connections: connectionsWithProviderInfo };
  }

  /**
   * GET /v1/oauth/connections/:connectionId
   * Get connection details
   */
  @Get('connections/:connectionId')
  async getConnection(
    @Param('connectionId') connectionId: string,
    @Req() req: Request,
  ): Promise<GetOAuthConnectionResponseDto> {
    const conn = await this.requireOwnedConnection(req, connectionId);
    return { connection: await this.toConnectionDto(conn) };
  }

  /**
   * PUT /v1/oauth/connections/:connectionId
   * Update connection metadata (display name, description)
   */
  @Put('connections/:connectionId')
  async updateConnection(
    @Param('connectionId') connectionId: string,
    @Body() dto: UpdateOAuthConnectionDto,
    @Req() req: Request,
  ): Promise<UpdateOAuthConnectionResponseDto> {
    await this.requireOwnedConnection(req, connectionId);
    const updated = await this.connectionService.updateConnection(
      connectionId,
      dto,
    );

    return {
      success: true,
      connection: await this.toConnectionDto(updated),
    };
  }

  /**
   * DELETE /v1/oauth/connections/:connectionId
   * Revoke and delete OAuth connection
   */
  @Delete('connections/:connectionId')
  async revokeConnection(
    @Param('connectionId') connectionId: string,
    @Req() req: Request,
  ): Promise<RevokeOAuthConnectionResponseDto> {
    try {
      await this.requireOwnedConnection(req, connectionId);
      await this.flowService.revokeToken(connectionId);

      return {
        success: true,
        connectionId,
        message: 'Connection revoked successfully',
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      console.error('Revoke connection error');

      throw new HttpException(
        'Failed to revoke connection',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * POST /v1/oauth/connections/:connectionId/refresh
   * Manually refresh access token
   */
  @Post('connections/:connectionId/refresh')
  async refreshToken(
    @Param('connectionId') connectionId: string,
    @Req() req: Request,
  ): Promise<RefreshOAuthTokenResponseDto> {
    try {
      await this.requireOwnedConnection(req, connectionId);
      if (!(await this.connectionService.hasRefreshToken(connectionId))) {
        throw new HttpException(
          'This provider issued a non-expiring token and does not support refresh for this connection',
          HttpStatus.BAD_REQUEST,
        );
      }
      await this.flowService.refreshAccessToken(connectionId);

      // Get updated connection to return fresh data
      const connection =
        await this.connectionService.getConnection(connectionId);

      return {
        success: true,
        connectionId,
        accessTokenExpiresAt: connection.accessTokenExpiresAt || undefined,
        lastRefreshedAt: connection.lastRefreshedAt || connection.updatedAt,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      console.error('Refresh token error');

      throw new HttpException(
        'Failed to refresh token',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * GET /v1/oauth/connections/:connectionId/test
   * Test connection validity
   */
  @Get('connections/:connectionId/test')
  async testConnection(
    @Param('connectionId') connectionId: string,
    @Req() req: Request,
  ): Promise<TestOAuthConnectionResponseDto> {
    try {
      await this.requireOwnedConnection(req, connectionId);
      const accessTokenValid =
        await this.flowService.validateToken(connectionId);
      const conn = await this.connectionService.getConnection(connectionId);

      return {
        success: true,
        connectionId,
        status: conn.status as any,
        providerUserEmail: conn.providerUserEmail || undefined,
        accessTokenValid,
        accessTokenExpiresAt: conn.accessTokenExpiresAt || undefined,
        error: conn.lastError ? 'Please reconnect this account.' : undefined,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      console.error('Test connection error');

      throw new HttpException(
        'Failed to test connection',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
