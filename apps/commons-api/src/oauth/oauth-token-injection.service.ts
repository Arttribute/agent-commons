import { Injectable, UnauthorizedException } from '@nestjs/common';
import { OAuthConnectionService } from './oauth-connection.service';
import { OAuthFlowService } from './oauth-flow.service';

import { requiresPrivateReview, assertProviderDestination, assertWorkspaceActionAvailable, hasToolScopes } from './connector-policy';

@Injectable()
export class OAuthTokenInjectionService {

  constructor(
    private readonly connectionService: OAuthConnectionService,
    private readonly flowService: OAuthFlowService,
  ) {}

  /**
   * Inject OAuth token into HTTP request
   *
   * @param params - Injection parameters
   * @returns Modified HTTP request with OAuth token
   */
  async injectOAuthToken(params: {
    toolConfig: {
      authType?: string;
      oauthProviderKey?: string;
      oauthScopes?: string[];
    };
    sessionInitiator?: string; // Wallet address of user who started conversation
    expectedConnectionId?: string;
    httpRequest: {
      url: string;
      method: string;
      headers: Record<string, string>;
      body?: any;
    };
  }): Promise<{
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: any;
  }> {
    const { toolConfig, httpRequest, sessionInitiator, expectedConnectionId } = params;
    if (toolConfig.authType !== 'oauth2') return httpRequest;
    const providerKey = toolConfig.oauthProviderKey;
    if (!providerKey) throw new UnauthorizedException('Missing connector provider.');
    assertProviderDestination(providerKey, httpRequest.url);
    assertWorkspaceActionAvailable(providerKey, toolConfig.oauthScopes);
    const connection = await this.resolveOAuthConnection({ providerKey, sessionInitiator });
    if (!connection || (expectedConnectionId && expectedConnectionId !== connection.connectionId) ||
        !hasToolScopes(connection.scopes, toolConfig.oauthScopes, connection.disabledScopes)) {
      throw new UnauthorizedException('Connect the correct account and grant the required permissions.');
    }
    const accessToken = await this.getFreshAccessToken(connection.connectionId);
    // Refresh or a concurrent change can remove an authorization while we wait.
    if (requiresPrivateReview(providerKey)) {
      const current = await this.resolveOAuthConnection({ providerKey, sessionInitiator });
      if (current?.connectionId !== connection.connectionId ||
          !hasToolScopes(current.scopes, toolConfig.oauthScopes, current.disabledScopes)) {
        throw new UnauthorizedException('Check your Google permissions.');
      }
    }
    await this.connectionService.incrementUsage(connection.connectionId);
    return {
      ...httpRequest,
      headers: { ...httpRequest.headers, Authorization: `Bearer ${accessToken}` },
    };
  }

  /** A shared agent never lends the agent owner's account to another caller. */
  async resolveOAuthConnection(params: {
    providerKey: string;
    sessionInitiator?: string;
  }) {
    if (!params.sessionInitiator) return null;
    const connection = await this.connectionService.getConnectionByOwner(
      params.sessionInitiator, params.providerKey, 'user',
    );
    return connection?.status === 'active' ? connection : null;
  }

  /**
   * Get fresh access token (auto-refresh if needed)
   *
   * @param connectionId - Connection UUID
   * @returns Fresh access token
   */
  async getFreshAccessToken(connectionId: string): Promise<string> {
    return this.flowService.getFreshAccessToken(connectionId);
  }

  /**
   * Check if a tool requires OAuth authentication
   *
   * @param toolConfig - Tool configuration
   * @returns True if OAuth is required
   */
  requiresOAuth(toolConfig: {
    authType?: string;
    oauthProviderKey?: string;
  }): boolean {
    return (
      toolConfig.authType === 'oauth2' && !!toolConfig.oauthProviderKey
    );
  }

  /**
   * Get OAuth provider key from tool configuration
   *
   * @param toolConfig - Tool configuration
   * @returns Provider key or null
   */
  getProviderKey(toolConfig: {
    authType?: string;
    oauthProviderKey?: string;
  }): string | null {
    if (this.requiresOAuth(toolConfig)) {
      return toolConfig.oauthProviderKey || null;
    }
    return null;
  }

  /**
   * Validate OAuth connection availability for a user
   *
   * @param params - Validation parameters
   * @returns True if connection is available
   */
  async hasOAuthConnection(params: {
    providerKey: string;
    sessionInitiator?: string;
  }): Promise<boolean> {
    const connection = await this.resolveOAuthConnection(params);
    return connection !== null && connection.status === 'active';
  }

  /**
   * Get OAuth connection info for a user (for error messages)
   *
   * @param params - Connection parameters
   * @returns Connection info or suggestion
   */
  async getOAuthConnectionInfo(params: {
    providerKey: string;
    sessionInitiator?: string;
  }): Promise<{
    hasConnection: boolean;
    status?: string;
    message: string;
  }> {
    const connection = await this.resolveOAuthConnection(params);

    if (!connection) {
      return {
        hasConnection: false,
        message: `No OAuth connection found for ${params.providerKey}. Please connect your account.`,
      };
    }

    if (connection.status !== 'active') {
      return {
        hasConnection: true,
        status: connection.status,
        message: `OAuth connection is not active (status: ${connection.status}). Please reconnect your account.`,
      };
    }

    return {
      hasConnection: true,
      status: 'active',
      message: 'OAuth connection is active and ready to use.',
    };
  }
}
