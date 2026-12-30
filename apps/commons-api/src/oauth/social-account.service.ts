import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import * as schema from '#/models/schema';
import { DatabaseService } from '~/modules/database';
import { EncryptionService } from '~/modules/encryption';
import { OAuthConnectionService } from './oauth-connection.service';
import { OAuthProviderService } from './oauth-provider.service';
import { OAuthFlowService } from './oauth-flow.service';
import { type Network, network, networks, sendSocialPost, verifySocialProfile } from './social-profile';

type Server = typeof schema.mcpServer.$inferSelect;

@Injectable()
export class SocialAccountService {
  constructor(
    private readonly db: DatabaseService,
    private readonly connections: OAuthConnectionService,
    private readonly providers: OAuthProviderService,
    private readonly flow: OAuthFlowService,
    private readonly encryption: EncryptionService,
  ) {}

  async requireOwner(ownerId: string, agentId: string) {
    const agent = await this.db.query.agent.findFirst({
      where: (a) => eq(a.agentId, agentId), columns: { owner: true, ownerUserId: true },
    });
    if (!ownerId || (agent?.ownerUserId || agent?.owner) !== ownerId) {
      throw new ForbiddenException('Only the owner can manage this agent’s social accounts.');
    }
  }

  async connect(ownerId: string, agentId: string, provider: Network) {
    await this.requireOwner(ownerId, agentId);
    const origin = process.env.APP_ORIGIN || (process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : '');
    if (!origin) throw new BadRequestException('Missing registered app origin.');
    return this.flow.initiateFlow({
      userId: ownerId, socialAgentId: agentId, providerKey: provider, requestedScopes: [...networks[provider].scopes],
      redirectUri: new URL('/api/oauth/callback/' + provider, origin).href,
    });
  }

  private async grant(ownerId: string, agentId: string, provider: Network) {
    await this.requireOwner(ownerId, agentId);
    const conn = await this.connections.getConnectionByOwner(agentId, provider, 'agent');
    if (!conn || conn.providerMetadata?.socialOwner !== ownerId) {
      throw new ForbiddenException('Connect a dedicated social account for this agent.');
    }
    return conn;
  }

  private async current(ownerId: string, agentId: string, provider: Network) {
    const conn = await this.grant(ownerId, agentId, provider);
    if (conn.status !== 'active' || !conn.provider?.isActive || !conn.providerUserName || !conn.providerUserId ||
        !networks[provider].scopes.every(s => conn.scopes?.includes(s))) {
      throw new ForbiddenException('Reconnect the labeled social profile.');
    }
    return conn;
  }

  async list(ownerId: string, agentId: string) {
    await this.requireOwner(ownerId, agentId);
    const providers = await this.providers.listProviders();
    const profiles = await Promise.all((['x', 'instagram'] as const).map(async provider => {
      const enabled = providers.some(p => p.providerKey === provider && p.isPlatform && p.isActive);
      const conn = providers.some(p => p.providerKey === provider && p.isPlatform) ? await this.connections.getConnectionByOwner(agentId, provider, 'agent') : null;
      const linked = conn && conn.providerMetadata?.socialOwner === ownerId;
      const server = linked ? await this.server(agentId, provider) : null;
      const tool = server?.tools[0];
      return {
        provider, enabled, connected: !!linked, label: 'AI agent',
        handle: linked ? conn.providerUserName : undefined,
        reconnect: !!linked && (conn.status !== 'active' || (provider === 'instagram' &&
          !!conn.accessTokenExpiresAt && new Date(conn.accessTokenExpiresAt).getTime() <= Date.now() + 5 * 60_000)),
        approvalMode: enabled && tool?.isActive && tool.approvalMode === 'request' && server?.status === 'connected' ? 'request' : 'never',
      };
    }));
    return { profiles };
  }

  private server(agentId: string, provider: Network) {
    return this.db.query.mcpServer.findFirst({
      where: s => and(eq(s.ownerType, 'agent'), eq(s.ownerId, agentId), eq(s.connectionType, 'social-' + provider)),
      with: { tools: true },
    });
  }

  async permission(ownerId: string, agentId: string, provider: Network, mode: unknown, labeled: unknown) {
    await this.requireOwner(ownerId, agentId);
    const type = 'social-' + provider;
    if (mode === 'never') {
      await this.db.delete(schema.mcpServer).where(and(eq(schema.mcpServer.ownerId, agentId),
        eq(schema.mcpServer.ownerType, 'agent'), eq(schema.mcpServer.connectionType, type)));
      return { approvalMode: mode };
    }
    if (mode !== 'request' || labeled !== true) {
      throw new BadRequestException('Confirm the account label and use Request for public posts.');
    }
    const conn = await this.current(ownerId, agentId, provider);
    const token = await this.flow.getFreshAccessToken(conn.connectionId);
    await verifySocialProfile(provider, token, conn.providerUserId, conn.providerUserName);
    const { action, label } = networks[provider];
    const name = `${label} @${conn.providerUserName} · AI agent`;
    const photo = provider === 'instagram';
    const sealed = this.encryption.encrypt(JSON.stringify({
      connectionId: conn.connectionId, profileId: conn.providerUserId, handle: conn.providerUserName,
    }));
    await this.db.transaction(async tx => {
      // A disconnect must also invalidate actions, including in-flight approvals.
      const [bound] = await tx.execute(sql`select connection_id from oauth_connection
        where connection_id = ${conn.connectionId} and status = 'active' for update`);
      if (!bound) throw new ForbiddenException('The connection changed.');
      await tx.delete(schema.mcpServer).where(and(eq(schema.mcpServer.ownerId, agentId),
        eq(schema.mcpServer.ownerType, 'agent'), eq(schema.mcpServer.connectionType, type)));
      const [server] = await tx.insert(schema.mcpServer).values({
        name, ownerType: 'agent', ownerId: agentId, connectionType: type, isPublic: false,
        connectionConfig: { sealed }, status: 'connected', capabilities: { tools: true },
      }).returning();
      const inputSchema = {
        type: 'object' as const, additionalProperties: false,
        required: photo ? ['text', 'imageUrl'] : ['text'],
        properties: {
          text: { type: 'string', description: 'Post text. Agent Commons adds the AI agent disclosure.' },
          ...(photo ? { imageUrl: { type: 'string', description: 'Direct public HTTPS JPEG URL without parameters.' } } : {}),
        },
      };
      await tx.insert(schema.mcpTool).values({ serverId: server.serverId, toolName: action,
        displayName: 'Publish a post', description: `Request approval to publish on ${name}. Always wait for the owner.`,
        inputSchema, isActive: true, approvalMode: 'request' });
    });
    return { approvalMode: mode };
  }

  async publish(server: Server, params: { actionId: string; toolName: string; ownerId: string; mode: string; args: Record<string, unknown> }) {
    const provider = network(server.connectionType.slice(7));
    if (params.mode !== 'request' || params.toolName !== networks[provider].action ||
        server.ownerType !== 'agent' || server.isPublic || server.status !== 'connected') throw new ForbiddenException();
    const conn = await this.current(params.ownerId, server.ownerId, provider);
    const sealed = server.connectionConfig.sealed;
    if (!sealed) throw new ForbiddenException();
    const saved = JSON.parse(this.encryption.decrypt(sealed.encryptedValue, sealed.iv, sealed.tag));
    const current = await this.server(server.ownerId, provider);
    if (saved.connectionId !== conn.connectionId || saved.profileId !== conn.providerUserId ||
        saved.handle !== conn.providerUserName || current?.serverId !== server.serverId ||
        !current.tools.some(t => t.mcpToolId === params.actionId && t.isActive && t.approvalMode === 'request' && t.toolName === params.toolName)) {
      throw new ForbiddenException('Check the publishing account and permissions again.');
    }
    const token = await this.flow.getFreshAccessToken(conn.connectionId);
    return sendSocialPost(provider, token, conn.providerUserId, conn.providerUserName, params.args);
  }

  async disconnect(ownerId: string, agentId: string, provider: Network) {
    const conn = await this.grant(ownerId, agentId, provider);
    await this.flow.revokeToken(conn.connectionId);
    return { disconnected: true };
  }
}
