import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { OAuthProviderService } from './oauth-provider.service';
import { OAuthConnectionService } from './oauth-connection.service';
import { pendingWorkspaceScopes } from './connector-policy';
import { HUBSPOT_MCP_RESOURCE, hubSpotMcpIdentity, verifyHubSpotMcpAccess } from './hubspot-mcp';
import { OAuthStateService } from './oauth-state.service';

type ProviderRuntimeConfig = {
  scopeDelimiter?: string;
  pkce?: boolean;
  tokenClientAuth?: 'body' | 'basic';
  omitAuthorizationCodeGrantType?: boolean;
  revokeRefreshToken?: boolean;
  includeClientCredentialsOnRevoke?: boolean;
};

type ProviderTokenSet = {
  accessToken?: string;
  refreshToken?: string;
  idToken?: string;
  expiresIn?: number;
  scope?: string | string[];
};

type ProviderUserIdentity = {
  id?: string;
  email?: string;
  name?: string;
};

function optionalString(value: unknown) {
  return value === undefined || value === null ? undefined : String(value);
}

function providerRuntimeConfig(providerKey: string): ProviderRuntimeConfig {
  switch (providerKey) {
    case 'google_workspace':
    case 'google':
    case 'google_oauth':
    case 'github':
    case 'teams':
    case 'hubspot_mcp':
      return { pkce: true };
    case 'zoom':
      return { tokenClientAuth: 'basic', includeClientCredentialsOnRevoke: true };
    case 'hubspot':
      return { revokeRefreshToken: true, includeClientCredentialsOnRevoke: true };
    case 'canva':
      return {
        pkce: true,
        tokenClientAuth: 'basic',
        revokeRefreshToken: true,
        includeClientCredentialsOnRevoke: true,
      };
    case 'instagram':
      return { scopeDelimiter: ',' };
    case 'slack':
      return {
        scopeDelimiter: ',',
        omitAuthorizationCodeGrantType: true,
      };
    case 'x':
    case 'twitter':
      return {
        pkce: true,
        tokenClientAuth: 'basic',
        revokeRefreshToken: true,
        includeClientCredentialsOnRevoke: true,
      };
    default:
      return {};
  }
}

function parseScopes(scopes?: string | string[]) {
  if (Array.isArray(scopes)) return scopes;
  if (!scopes) return [];
  return scopes
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

// A tenant may return a wider grant. Neither initial consent nor a refresh can
// expand the actions the user selected in Agent Commons.
function meetingGrants(provider: string, selected: string[], reported?: string | string[]) {
  const granted = parseScopes(reported).map(s => provider === 'teams'
    ? s.replace(/^https:\/\/graph\.microsoft\.com\//i, '') : s);
  return selected.filter(s => granted.includes(s));
}

function extractTokenSet(providerKey: string, payload: any): ProviderTokenSet {
  if (providerKey === 'slack') {
    if (payload?.ok === false) {
      throw new Error(payload.error || 'Slack OAuth token exchange failed');
    }

    const authedUser = payload?.authed_user;
    return {
      accessToken: payload?.access_token || authedUser?.access_token,
      refreshToken: payload?.refresh_token || authedUser?.refresh_token,
      expiresIn: payload?.expires_in || authedUser?.expires_in,
      scope: payload?.scope || authedUser?.scope,
    };
  }

  return {
    accessToken: payload?.access_token,
    refreshToken: payload?.refresh_token,
    idToken: payload?.id_token,
    expiresIn: payload?.expires_in,
    scope: providerKey === 'instagram' ? payload?.permissions ?? [] : payload?.scope ?? payload?.scopes,
  };
}

function extractProviderUserIdentity(
  providerKey: string,
  userInfo: any,
  tokenPayload: any,
): ProviderUserIdentity {
  if (providerKey === 'hubspot_mcp') return hubSpotMcpIdentity(tokenPayload);
  if (providerKey === 'teams') return { id: optionalString(userInfo?.id), name: userInfo?.displayName };
  if (providerKey === 'zoom') return { id: optionalString(userInfo?.id), name: userInfo?.display_name };

  if (providerKey === 'hubspot') {
    return { id: optionalString(userInfo?.user_id ?? tokenPayload?.hub_id), email: userInfo?.user, name: userInfo?.hub_domain ?? (tokenPayload?.hub_id ? `HubSpot account ${tokenPayload.hub_id}` : undefined) };
  }

  if (providerKey === 'instagram') {
    return { id: optionalString(userInfo?.user_id), name: userInfo?.username };
  }

  if (providerKey === 'slack') {
    return {
      id: optionalString(
        userInfo?.user_id ||
          userInfo?.bot_id ||
          tokenPayload?.authed_user?.id ||
          tokenPayload?.bot_user_id,
      ),
      name: userInfo?.user || userInfo?.team || tokenPayload?.team?.name,
    };
  }

  if (providerKey === 'canva') {
    return {
      id: optionalString(userInfo?.user?.id || userInfo?.profile?.id),
      email: userInfo?.user?.email || userInfo?.profile?.email,
      name: userInfo?.profile?.display_name || userInfo?.user?.display_name,
    };
  }

  if (providerKey === 'x' || providerKey === 'twitter') {
    return {
      id: optionalString(userInfo?.data?.id),
      name: userInfo?.data?.username || userInfo?.data?.name,
    };
  }

  return {
    id: optionalString(userInfo?.id || userInfo?.sub),
    email: userInfo?.email,
    name: userInfo?.name || userInfo?.login,
  };
}

async function fetchProviderUserInfo(
  providerKey: string,
  userInfoUrl: string,
  accessToken: string,
  clientId?: string,
  clientSecret?: string,
) {
  if (['hubspot', 'hubspot_mcp'].includes(providerKey)) {
    // HubSpot's MCP authorization server expects RFC 7662's "token" field.
    // Treat a response for a different client as an invalid grant.
    const response = await fetch(userInfoUrl, {
      redirect: 'error', method: 'POST', signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId!, client_secret: clientSecret!, token: accessToken, token_type_hint: 'access_token',
      }).toString(),
    });
    if (!response.ok) return null;
    const info: any = await response.json();
    if (info.client_id != null && info.client_id !== clientId) return null;
    // Introspection also returns the token and signed token. Never put either
    // in unencrypted account metadata or expose them to the UI.
    return { active: info.active, hub_id: info.hub_id, user_id: info.user_id, user: info.user, hub_domain: info.hub_domain, scopes: info.scopes };
  }
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    ...(providerKey === 'github'
      ? { 'X-GitHub-Api-Version': '2022-11-28' }
      : {}),
  };
  const response = await fetch(userInfoUrl, { headers, redirect: 'error' });
  if (!response.ok) return null;

  const userInfo: any = await response.json();
  return userInfo;
}

/**
 * OAuthFlowService
 *
 * Orchestrates OAuth 2.0 authorization code flows.
 * Handles initiation, callback, token refresh, and revocation.
 *
 * Key features:
 * - Generate authorization URLs with CSRF protection
 * - Exchange authorization codes for tokens
 * - Automatic token refresh
 * - Token revocation
 * - User info fetching
 */
@Injectable()
export class OAuthFlowService {
  private readonly logger = new Logger(OAuthFlowService.name);
  private readonly refreshInFlight = new Map<
    string,
    Promise<{ accessToken: string; expiresAt?: Date }>
  >();

  constructor(
    private readonly providerService: OAuthProviderService,
    private readonly connectionService: OAuthConnectionService,
    private readonly stateService: OAuthStateService,
  ) {}

  /**
   * Initiate OAuth flow (generate authorization URL)
   *
   * @param params - Flow parameters
   * @returns Authorization URL and state ID
   */
  async initiateFlow(params: {
    userId: string; // Wallet address
    providerKey: string; // 'google_workspace', 'github', etc.
    requestedScopes?: string[]; // Optional: specific scopes to request
    scopeGroups?: string[]; // Optional: scope groups (e.g., ['classroom', 'drive'])
    redirectUri: string; // Where provider should redirect after authorization
    socialAgentId?: string;
    userAgent?: string;
    ipAddress?: string;
  }): Promise<{
    authorizationUrl: string;
    state: string;
  }> {
    try {
      // Get provider configuration
      const provider = await this.providerService.getProvider(
        params.providerKey,
      );

      if (!provider.isActive) {
        throw new BadRequestException(
          `Provider ${params.providerKey} is not active`,
        );
      }

      // Determine scopes to request
      let scopes: string[];

      if (params.requestedScopes && params.requestedScopes.length > 0) {
        // Use explicitly requested scopes
        scopes = params.requestedScopes;
      } else if (params.scopeGroups && params.scopeGroups.length > 0) {
        // Use scope groups
        scopes = await this.providerService.getProviderScopes(
          params.providerKey,
          params.scopeGroups,
        );
      } else {
        // Use default scopes
        const providerScopes = provider.scopes as Record<string, string[]>;
        scopes = providerScopes.default || [];
      }

      const groups = provider.scopes as Record<string, string[]>;
      const allowed = new Set(Object.values(groups).flat());
      if (scopes.some((scope) => !allowed.has(scope))) {
        throw new BadRequestException('Unsupported permission for this app.');
      }
      if (pendingWorkspaceScopes(provider.providerKey, scopes).length) {
        throw new BadRequestException('Google verification is pending for these permissions.');
      }
      if (['google_workspace', 'google', 'google_oauth'].includes(provider.providerKey)) {
        // Bind even a single-product grant to a verified account.
        scopes = ['openid', 'email', ...scopes];
      }
      if (['teams', 'zoom'].includes(provider.providerKey)) {
        scopes = [...groups.default, ...scopes];
      }
      scopes = [...new Set(scopes)];

      if ((provider.providerKey === 'instagram' || (provider.providerKey === 'x' && scopes.includes('tweet.write'))) &&
          !params.socialAgentId) {
        throw new BadRequestException('Connect this publishing account from the agent’s social settings.');
      }
      // Create state for CSRF protection
      const runtimeConfig = providerRuntimeConfig(provider.providerKey);
      const codeVerifier = runtimeConfig.pkce
        ? this.stateService.generateCodeVerifier()
        : undefined;
      const state = await this.stateService.createState({
        ownerId: params.userId,
        providerId: provider.providerId,
        redirectUri: params.redirectUri,
        requestedScopes: scopes,
        codeVerifier,
        socialAgentId: params.socialAgentId,
        userAgent: params.userAgent,
        ipAddress: params.ipAddress,
      });

      // Build authorization URL
      const authUrl = new URL(provider.authUrl);

      // Standard OAuth 2.0 parameters
      authUrl.searchParams.append('client_id', provider.clientId);
      authUrl.searchParams.append('redirect_uri', params.redirectUri);
      authUrl.searchParams.append('response_type', 'code');
      authUrl.searchParams.append('state', state.stateId);
      if (provider.providerKey === 'zoom') {
        authUrl.searchParams.set('scope', groups.default.join(' '));
        const optional = scopes.filter(s => !groups.default.includes(s));
        if (optional.length) authUrl.searchParams.set('optional_scope', optional.join(' '));
      } else if (scopes.length > 0) {
        authUrl.searchParams.append(
          'scope',
          scopes.join(runtimeConfig.scopeDelimiter || ' '),
        );
      }

      if (runtimeConfig.pkce && codeVerifier) {
        const codeChallenge =
          await this.stateService.generateCodeChallenge(codeVerifier);
        authUrl.searchParams.append('code_challenge', codeChallenge);
        authUrl.searchParams.append('code_challenge_method', 'S256');
      }

      // Add provider-specific authorization parameters
      const authParams = provider.authorizationParams as Record<string, any>;
      if (authParams) {
        Object.entries(authParams).forEach(([key, value]) => {
          authUrl.searchParams.append(key, String(value));
        });
      }

      // Google incremental authorization: without this, re-consenting for one
      // product (e.g. Calendar) issues a token limited to the newly requested
      // scopes and silently drops previously granted ones (e.g. Gmail),
      // because we keep a single connection per user per provider.
      if (
        authUrl.hostname.endsWith('google.com') &&
        !authUrl.searchParams.has('include_granted_scopes')
      ) {
        authUrl.searchParams.append('include_granted_scopes', 'true');
      }

      this.logger.log(
        `Initiated OAuth flow with provider ${params.providerKey}`,
      );

      return {
        authorizationUrl: authUrl.toString(),
        state: state.stateId,
      };
    } catch (error: any) {
      this.logger.error(`Failed to initiate OAuth flow`);
      throw error;
    }
  }

  /**
   * Handle OAuth callback (exchange code for tokens)
   *
   * @param params - Callback parameters
   * @returns Connection info
   */
  async handleCallback(params: {
    code: string; // Authorization code from provider
    state: string; // State parameter for CSRF validation
    redirectUri: string; // Must match the redirect_uri used in initiate
    expectedProviderKey?: string; // Callback route must match the state provider
  }): Promise<{
    connectionId: string;
    userId: string;
    providerKey: string;
  }> {
    try {
      // Validate state (CSRF check)
      const stateRecord = await this.stateService.consumeState(params.state);
      const redirectUri = stateRecord.redirectUri || params.redirectUri;

      // Get provider configuration
      const provider = await this.providerService.getProviderById(
        stateRecord.providerId,
      );
      if (
        params.expectedProviderKey &&
        provider.providerKey !== params.expectedProviderKey
      ) {
        throw new BadRequestException(
          'OAuth callback provider does not match state',
        );
      }
      const runtimeConfig = providerRuntimeConfig(provider.providerKey);

      // Get decrypted client secret
      const clientSecret = await this.providerService.getDecryptedClientSecret(
        provider.providerId,
      );

      if (provider.providerKey === 'hubspot_mcp' && (!provider.isActive || !stateRecord.codeVerifier ||
          provider.tokenUrl !== HUBSPOT_MCP_RESOURCE + '/oauth/v3/token')) {
        throw new BadRequestException('Check the HubSpot authorization settings.');
      }

      // Exchange authorization code for tokens
      const tokenParams = new URLSearchParams({
        code: params.code,
        redirect_uri: redirectUri,
      });

      // For Basic-authenticated confidential clients the identity is already
      // in the header; X omits both client fields from the form body.
      if (runtimeConfig.tokenClientAuth !== 'basic') {
        tokenParams.append('client_id', provider.clientId);
        tokenParams.append('client_secret', clientSecret);
      }

      if (!runtimeConfig.omitAuthorizationCodeGrantType) {
        tokenParams.append('grant_type', 'authorization_code');
      }

      if (runtimeConfig.pkce && stateRecord.codeVerifier) {
        tokenParams.append('code_verifier', stateRecord.codeVerifier);
      }

      // Add provider-specific token parameters
      const providerTokenParams = provider.tokenParams as Record<string, any>;
      if (providerTokenParams) {
        Object.entries(providerTokenParams).forEach(([key, value]) => {
          tokenParams.append(key, String(value));
        });
      }

      // Request tokens from provider
      const tokenResponse = await fetch(provider.tokenUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          ...(runtimeConfig.tokenClientAuth === 'basic'
            ? {
                Authorization: `Basic ${Buffer.from(
                  `${provider.clientId}:${clientSecret}`,
                ).toString('base64')}`,
              }
            : {}),
        },
        body: tokenParams.toString(),
      });

      if (!tokenResponse.ok) {
        this.logger.error(
          `Token exchange failed: ${tokenResponse.status}`,
        );
        throw new Error(`Token exchange failed: ${tokenResponse.statusText}`);
      }

      const tokens: any = await tokenResponse.json();
      const tokenSet = extractTokenSet(provider.providerKey, tokens);

      if (!tokenSet.accessToken) {
        throw new Error('No access token received from provider');
      }

      if (!tokenSet.refreshToken && tokenSet.expiresIn) {
        this.logger.warn(
          `No refresh token received for expiring ${provider.providerKey} access token`,
        );
      }

      // Calculate access token expiry
      let accessTokenExpiresAt: Date | undefined;
      if (tokenSet.expiresIn) {
        accessTokenExpiresAt = new Date(Date.now() + tokenSet.expiresIn * 1000);
      }

      // Fetch user info from provider (if supported)
      let providerUserInfo: any = null;
      if (provider.providerKey !== 'hubspot_mcp' && provider.userInfoUrl && tokenSet.accessToken) {
        try {
          providerUserInfo = await fetchProviderUserInfo(
            provider.providerKey,
            provider.userInfoUrl,
            tokenSet.accessToken,
            provider.clientId,
            clientSecret,
          );
        } catch (error) {
          this.logger.warn(`Failed to fetch user info from provider`);
        }
      }

      // Parse scopes (handle both string and array formats)
      let grantedScopes: string[];
      if (['zoom', 'teams'].includes(provider.providerKey)) {
        grantedScopes = meetingGrants(provider.providerKey, stateRecord.requestedScopes, tokenSet.scope);
        if (!grantedScopes.includes(provider.providerKey === 'zoom' ? 'user:read:user' : 'User.Read')) {
          throw new BadRequestException('Grant access to identify the connected meeting account.');
        }
      } else if (tokenSet.scope !== undefined) {
        grantedScopes = parseScopes(tokenSet.scope);
      } else {
        grantedScopes = stateRecord.requestedScopes;
      }
      const providerUserIdentity = extractProviderUserIdentity(
        provider.providerKey,
        providerUserInfo,
        tokens,
      );

      if (provider.providerKey === 'hubspot_mcp' && !(await verifyHubSpotMcpAccess(tokenSet.accessToken))) {
        throw new BadRequestException('HubSpot could not confirm access. Check your permissions and reconnect.');
      }

      if (['google_workspace', 'google', 'google_oauth', 'github', 'zoom', 'teams'].includes(provider.providerKey)
        && !providerUserIdentity.id) {
        throw new BadRequestException('The account identity could not be verified. Reconnect the app.');
      }

      if (!stateRecord.socialAgentId && (provider.providerKey === 'instagram' ||
          (provider.providerKey === 'x' && grantedScopes.includes('tweet.write')))) {
        throw new BadRequestException('Connect a dedicated publishing account.');
      }
      if (stateRecord.socialAgentId) {
        if (!provider.isActive || !['instagram', 'x'].includes(provider.providerKey) || tokenSet.scope === undefined || !providerUserIdentity.id ||
            !providerUserIdentity.name || !stateRecord.requestedScopes.every((s: string) => grantedScopes.includes(s))) {
          throw new BadRequestException('Verify the social profile and approve its publishing permissions.');
        }
        // Use short-lived Instagram grants. Never place an app secret in a token exchange URL.
        if (provider.providerKey === 'instagram') {
          accessTokenExpiresAt = new Date(Math.min(accessTokenExpiresAt?.getTime() ?? Infinity, Date.now() + 55 * 60_000));
        }
      }
      // Store connection
      const connection = await this.connectionService.createConnection({
        ownerId: stateRecord.socialAgentId || stateRecord.ownerId,
        ownerType: stateRecord.socialAgentId ? 'agent' : 'user',
        providerId: provider.providerId,
        accessToken: tokenSet.accessToken,
        accessTokenExpiresAt,
        refreshToken: tokenSet.refreshToken,
        idToken: tokenSet.idToken,
        scopes: grantedScopes,
        providerUserId: providerUserIdentity.id,
        providerUserEmail: providerUserIdentity.email,
        providerUserName: providerUserIdentity.name,
        providerMetadata: stateRecord.socialAgentId ? { socialOwner: stateRecord.ownerId } : {},
      });

      this.logger.log(
        `Completed OAuth flow with provider ${provider.providerKey}`,
      );

      return {
        connectionId: connection.connectionId,
        userId: stateRecord.ownerId,
        providerKey: provider.providerKey,
      };
    } catch (error: any) {
      this.logger.error(`Failed to handle OAuth callback`);
      throw error;
    }
  }

  /**
   * Refresh access token using refresh token
   *
   * @param connectionId - Connection UUID
   * @returns New access token and expiry
   */
  async refreshAccessToken(connectionId: string): Promise<{
    accessToken: string;
    expiresAt?: Date;
  }> {
    const existing = this.refreshInFlight.get(connectionId);
    if (existing) return existing;

    const refresh = this.connectionService
      .withRefreshLock(connectionId, async () => {
        // A different API replica may have completed the refresh while this
        // caller waited for the advisory lock.
        const current =
          await this.connectionService.getConnection(connectionId);
        const refreshedRecently =
          current.lastRefreshedAt &&
          Date.now() - new Date(current.lastRefreshedAt).getTime() < 30_000;
        if (
          current.status === 'active' &&
          refreshedRecently &&
          !(await this.connectionService.needsRefresh(connectionId))
        ) {
          const tokens =
            await this.connectionService.getDecryptedTokens(connectionId);
          return {
            accessToken: tokens.accessToken,
            expiresAt: tokens.expiresAt,
          };
        }
        return this.refreshAccessTokenOnce(connectionId);
      })
      .finally(() => {
        if (this.refreshInFlight.get(connectionId) === refresh) {
          this.refreshInFlight.delete(connectionId);
        }
      });
    this.refreshInFlight.set(connectionId, refresh);
    return refresh;
  }

  private async refreshAccessTokenOnce(connectionId: string): Promise<{
    accessToken: string;
    expiresAt?: Date;
  }> {
    try {
      // Get connection and verify it's active
      const connection =
        await this.connectionService.getConnection(connectionId);

      if (connection.status === 'revoked') {
        throw new Error(
          'Connection has been revoked and cannot be refreshed',
        );
      }

      // Get provider configuration
      const provider = await this.providerService.getProviderById(
        connection.providerId,
      );
      const runtimeConfig = providerRuntimeConfig(provider.providerKey);

      // Get decrypted tokens
      const tokens = await this.connectionService.getDecryptedTokens(
        connectionId,
        { allowInactive: true },
      );

      if (!tokens.refreshToken) {
        throw new Error('No refresh token available for this connection');
      }

      // Get decrypted client secret
      const clientSecret = await this.providerService.getDecryptedClientSecret(
        provider.providerId,
      );

      if (provider.providerKey === 'hubspot_mcp' && (!provider.isActive ||
          provider.tokenUrl !== HUBSPOT_MCP_RESOURCE + '/oauth/v3/token')) {
        throw new BadRequestException('Check the HubSpot authorization settings.');
      }

      // Request new access token using refresh token
      const tokenParams = new URLSearchParams({
        refresh_token: tokens.refreshToken,
        grant_type: 'refresh_token',
      });

      if (runtimeConfig.tokenClientAuth !== 'basic') {
        tokenParams.append('client_id', provider.clientId);
        tokenParams.append('client_secret', clientSecret);
      }

      // Add provider-specific token parameters
      const providerTokenParams = provider.tokenParams as Record<string, any>;
      if (providerTokenParams) {
        Object.entries(providerTokenParams).forEach(([key, value]) => {
          tokenParams.append(key, String(value));
        });
      }

      const tokenResponse = await fetch(provider.tokenUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          ...(runtimeConfig.tokenClientAuth === 'basic'
            ? {
                Authorization: `Basic ${Buffer.from(
                  `${provider.clientId}:${clientSecret}`,
                ).toString('base64')}`,
              }
            : {}),
        },
        body: tokenParams.toString(),
      });

      if (!tokenResponse.ok) {
        this.logger.error(
          `Token refresh failed for connection ${connectionId}: ${tokenResponse.status}`,
        );

        // Record error in connection
        await this.connectionService.recordError(
          connectionId,
          `Token refresh failed: ${tokenResponse.statusText}`,
        );

        throw new Error(`Token refresh failed: ${tokenResponse.statusText}`);
      }

      const newTokens: any = await tokenResponse.json();
      const newTokenSet = extractTokenSet(provider.providerKey, newTokens);

      if (!newTokenSet.accessToken) {
        throw new Error('No access token received from token refresh');
      }

      // Calculate access token expiry
      let accessTokenExpiresAt: Date | undefined;
      if (newTokenSet.expiresIn) {
        accessTokenExpiresAt = new Date(
          Date.now() + newTokenSet.expiresIn * 1000,
        );
      }

      if (provider.providerKey === 'hubspot_mcp' &&
          (hubSpotMcpIdentity(newTokens).id !== connection.providerUserId ||
           !(await verifyHubSpotMcpAccess(newTokenSet.accessToken)))) {
        throw new BadRequestException('HubSpot access changed. Reconnect in Tools.');
      }

      // Update connection with new tokens
      // Note: Some providers return new refresh tokens, some don't
      await this.connectionService.updateConnectionTokens(connectionId, {
        accessToken: newTokenSet.accessToken,
        accessTokenExpiresAt,
        scopes: newTokenSet.scope === undefined ? undefined :
          ['zoom', 'teams'].includes(provider.providerKey)
            ? meetingGrants(provider.providerKey, connection.scopes, newTokenSet.scope)
            : parseScopes(newTokenSet.scope),
        refreshToken: newTokenSet.refreshToken, // May be undefined
        idToken: newTokenSet.idToken, // May be undefined
      });

      this.logger.log(`Refreshed access token for connection ${connectionId}`);

      return {
        accessToken: newTokenSet.accessToken,
        expiresAt: accessTokenExpiresAt,
      };
    } catch (error: any) {
      this.logger.error(
        `Failed to refresh access token for connection ${connectionId}`,
      );

      // Record error in connection
      await this.connectionService.recordError(
        connectionId,
        `Token refresh failed`,
      );

      throw error;
    }
  }

  /**
   * Revoke OAuth token and delete connection
   *
   * @param connectionId - Connection UUID
   */
  async revokeToken(connectionId: string): Promise<void> {
    try {
      // Get connection
      const connection =
        await this.connectionService.getConnection(connectionId);

      // Get provider configuration
      const provider = await this.providerService.getProviderById(
        connection.providerId,
      );

      // If provider supports token revocation, call revoke endpoint
      if (provider.revokeUrl) {
        try {
          // Get decrypted tokens
          const tokens =
            await this.connectionService.getDecryptedTokens(connectionId);
          const runtimeConfig = providerRuntimeConfig(provider.providerKey);

          let revokeResponse: Response;
          if (provider.providerKey === 'github') {
            // GitHub OAuth Apps use their application-management REST API for
            // revocation rather than an RFC 7009 form endpoint.
            const clientSecret =
              await this.providerService.getDecryptedClientSecret(
                provider.providerId,
              );
            const revokeUrl = provider.revokeUrl.replace(
              '{client_id}',
              encodeURIComponent(provider.clientId),
            );
            revokeResponse = await fetch(revokeUrl, {
              redirect: 'error',
              method: 'DELETE',
              headers: {
                Authorization: `Basic ${Buffer.from(
                  `${provider.clientId}:${clientSecret}`,
                ).toString('base64')}`,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ access_token: tokens.accessToken }),
            });
          } else {
            const revokeParams = new URLSearchParams({
              token:
                runtimeConfig.revokeRefreshToken && tokens.refreshToken
                  ? tokens.refreshToken
                  : tokens.accessToken,
            });

            if (['hubspot', 'hubspot_mcp'].includes(provider.providerKey)) revokeParams.append('token_type_hint', tokens.refreshToken ? 'refresh_token' : 'access_token');

            let revokeAuthorization: string | undefined;
            if (runtimeConfig.includeClientCredentialsOnRevoke) {
              const clientSecret =
                await this.providerService.getDecryptedClientSecret(
                  provider.providerId,
                );
              if (runtimeConfig.tokenClientAuth === 'basic') {
                revokeAuthorization = `Basic ${Buffer.from(
                  `${provider.clientId}:${clientSecret}`,
                ).toString('base64')}`;
              } else {
                revokeParams.append('client_id', provider.clientId);
                revokeParams.append('client_secret', clientSecret);
              }
            }

            revokeResponse = await fetch(provider.revokeUrl, {
              redirect: 'error',
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                ...(revokeAuthorization
                  ? { Authorization: revokeAuthorization }
                  : {}),
              },
              body: revokeParams.toString(),
            });
          }

          let revokeSucceeded = revokeResponse.ok;
          let revokeError = revokeResponse.statusText;
          if (revokeResponse.ok && provider.providerKey === 'slack') {
            const payload: any = await revokeResponse.json();
            revokeSucceeded =
              payload?.ok !== false && payload?.revoked !== false;
            revokeError = payload?.error || 'Slack did not revoke the token';
          }

          if (!revokeSucceeded) {
            this.logger.warn(
              `Failed to revoke token at provider: ${revokeError}`,
            );
          } else {
            this.logger.log(
              `Revoked token at provider for connection ${connectionId}`,
            );
          }
        } catch (error) {
          this.logger.warn(`Error revoking token at provider`);
          // Continue with local deletion even if remote revocation fails
        }
      }

      // Delete connection from database
      await this.connectionService.deleteConnection(connectionId);

      this.logger.log(`Revoked and deleted connection ${connectionId}`);
    } catch (error: any) {
      this.logger.error(
        `Failed to revoke token for connection ${connectionId}`,
      );
      throw error;
    }
  }

  /**
   * Validate that a connection's access token is valid
   *
   * @param connectionId - Connection UUID
   * @returns True if token is valid and not expired
   */
  async validateToken(connectionId: string): Promise<boolean> {
    const connection = await this.connectionService.getConnection(connectionId);
    if (connection.status !== 'active') return false;

    const provider = await this.providerService.getProviderById(
      connection.providerId,
    );
    if (provider.providerKey === 'hubspot_mcp') {
      if (!provider.isActive || !connection.providerUserId) return false;
      return verifyHubSpotMcpAccess(await this.getFreshAccessToken(connectionId));
    }
    if (!provider.userInfoUrl) {
      // No validation endpoint is configured, so expiry/status is the best
      // available signal.
      return (
        !connection.accessTokenExpiresAt ||
        new Date(connection.accessTokenExpiresAt) > new Date()
      );
    }

    const accessToken = await this.getFreshAccessToken(connectionId);
    if (provider.providerKey === 'hubspot') {
      const info = await fetchProviderUserInfo(provider.providerKey, provider.userInfoUrl, accessToken, provider.clientId, await this.providerService.getDecryptedClientSecret(provider.providerId));
      if (!info) throw new Error('HubSpot token validation is temporarily unavailable');
      if (!info.active) { await this.connectionService.recordError(connectionId, 'HubSpot connection expired or was revoked'); return false; }
      return true;
    }
    const response = await fetch(provider.userInfoUrl, {
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        ...(provider.providerKey === 'github'
          ? { 'X-GitHub-Api-Version': '2022-11-28' }
          : {}),
      },
    });

    let providerRejected = !response.ok;
    let providerError = `${response.status} ${response.statusText}`.trim();
    if (response.ok && provider.providerKey === 'slack') {
      const payload: any = await response.json();
      providerRejected = payload?.ok === false;
      providerError = payload?.error || 'Slack rejected the token';
    }

    if (providerRejected) {
      if (response.status < 500) {
        await this.connectionService.recordError(
          connectionId,
          `Provider token validation failed: ${providerError}`,
        );
        return false;
      }
      throw new Error(
        `Provider token validation is temporarily unavailable: ${providerError}`,
      );
    }

    return true;
  }

  /**
   * Get fresh access token (auto-refresh if needed)
   *
   * @param connectionId - Connection UUID
   * @returns Fresh access token
   */
  async getFreshAccessToken(connectionId: string): Promise<string> {
    // Check if token needs refresh
    const needsRefresh =
      await this.connectionService.needsRefresh(connectionId);

    if (needsRefresh) {
      this.logger.debug(
        `Access token for connection ${connectionId} needs refresh`,
      );
      const refreshed = await this.refreshAccessToken(connectionId);
      return refreshed.accessToken;
    }

    // Token is still valid, return it
    const tokens =
      await this.connectionService.getDecryptedTokens(connectionId);
    return tokens.accessToken;
  }
}
