import { higgsfieldConfig, type HiggsfieldAccount } from './higgsfield';
import { meetingAvatar } from './meeting-camera';
import { meetingConfig, meetingName, meetingProviders, type MeetingConnection } from './meeting-tools';
import { channelDestination } from './channel-webhook';
import { EncryptionService } from '~/modules/encryption';
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DatabaseService } from '~/modules/database/database.service';
import { eq, and } from 'drizzle-orm';
import * as schema from '#/models/schema';
import { InferSelectModel } from 'drizzle-orm';
import {
  CreateMcpServerDto,
  UpdateMcpServerDto,
  McpServerResponseDto,
} from './dto/mcp.dto';
import { cloudMcpUrl, requireCloudMcpTransport } from './mcp-cloud-transport';

@Injectable()
export class McpServerService {
  private readonly logger = new Logger(McpServerService.name);

  constructor(private readonly db: DatabaseService, private readonly encryption: EncryptionService) {}

  private seal(config: Record<string, unknown>) {
    return { sealed: this.encryption.encrypt(JSON.stringify(config)) };
  }

  // Return a catalog identifier only for an exact official endpoint. A custom
  // server's display name cannot establish its identity. Never return its URL.
  private preset(config: Record<string, any>, connectionType: string): string | undefined {
    try {
      const settings = this.transportConfig(config);
      if (connectionType === 'higgsfield-api') return 'media:higgsfield';
      if (connectionType === 'meeting-api') return `meeting:${settings.provider}`;
      if (connectionType === 'hubspot-mcp') return 'oauth:hubspot-mcp';
      if (connectionType === 'channel-webhook') return `channel:${channelDestination(settings).provider}`;
      const { url } = settings;
      return new Map([
        ['https://learn.microsoft.com/api/mcp', 'mcp:microsoft-learn'],
        ['https://mcp.deepwiki.com/mcp', 'mcp:deepwiki'],
        ['https://knowledge-mcp.global.api.aws', 'mcp:aws-knowledge'],
        ['https://docs.mcp.cloudflare.com/mcp', 'mcp:cloudflare-docs'],
        ['https://mcp.linear.app/mcp', 'mcp:linear'],
      ]).get(url);
    } catch { return undefined; }
  }

  // Decrypted credentials are for the transport only.
  transportConfig(config: Record<string, any>): Record<string, any> {
    if (!config.sealed) return config;
    const { encryptedValue, iv, tag } = config.sealed;
    return JSON.parse(this.encryption.decrypt(encryptedValue, iv, tag));
  }

  // A transfer must not give the new owner access to previously linked meeting accounts.
  meetingAccount(server: InferSelectModel<typeof schema.mcpServer>) {
    return this.privateAccount<MeetingConnection>(server, 'meeting-api');
  }

  higgsfieldAccount(server: InferSelectModel<typeof schema.mcpServer>) {
    return this.privateAccount<HiggsfieldAccount>(server, 'higgsfield-api');
  }

  private async privateAccount<T extends { linkedBy: string }>(server: InferSelectModel<typeof schema.mcpServer>, kind: string) {
    if (server.ownerType !== 'agent' || server.isPublic || server.connectionType !== kind ||
        !server.connectionConfig.sealed) throw new BadRequestException('Check the private connection.');
    const current = await this.db.query.agent.findFirst({
      where: a => eq(a.agentId, server.ownerId), columns: { ownerUserId: true, owner: true, avatar: true, name: true },
    });
    const config = this.transportConfig(server.connectionConfig) as T;
    if (!config.linkedBy || (current?.ownerUserId || current?.owner) !== config.linkedBy) {
      throw new BadRequestException('Reconnect this account to the agent.');
    }
    if (kind === 'meeting-api' && 'provider' in config && config.provider === 'recall') {
      return { ...config, agentId: server.ownerId, botName: meetingName(current?.name), avatar: meetingAvatar(current?.avatar) };
    }
    return config;
  }

  async record(serverId: string) {
    const server = await this.db.query.mcpServer.findFirst({ where: (s) => eq(s.serverId, serverId) });
    if (!server) throw new NotFoundException('MCP server not found.');
    return server;
  }

  /**
   * Create a new MCP server
   */
  async createServer(params: {
    ownerId: string;
    ownerType: 'user' | 'agent';
    dto: CreateMcpServerDto;
    callerId?: string;
  }): Promise<McpServerResponseDto> {
    try {
      if (params.dto.connectionType === 'meeting-api' || params.dto.connectionType === 'higgsfield-api') {
        if (params.ownerType !== 'agent' || params.dto.isPublic || !params.callerId) {
          throw new BadRequestException('Connect privately to an agent you own.');
        }
        const agent = await this.db.query.agent.findFirst({
          where: a => eq(a.agentId, params.ownerId), columns: { ownerUserId: true, owner: true, name: true },
        });
        if (!agent || (agent.ownerUserId || agent.owner) !== params.callerId) {
          throw new BadRequestException('Only the current agent owner can add this connection.');
        }
        const { connectionType, connectionConfig } = params.dto;
        if (connectionType === 'higgsfield-api') {
          params.dto = { name: 'Higgsfield', connectionType, isPublic: false,
            connectionConfig: higgsfieldConfig(connectionConfig ?? {}, params.callerId) };
        } else {
          const config = meetingConfig(connectionConfig ?? {}, params.callerId, agent.name);
          params.dto = { name: meetingProviders[config.provider], connectionType, connectionConfig: config, isPublic: false };
        }
      } else if (params.dto.connectionType === 'hubspot-mcp') {
        const connectionId = params.dto.connectionConfig?.connectionId;
        if (params.ownerType !== 'agent' || params.dto.isPublic || typeof connectionId !== 'string' ||
            !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(connectionId)) {
          throw new BadRequestException('Select a HubSpot account for this agent.');
        }
        // Store only a reference. The transport always resolves a current grant
        // for the agent owner. An endpoint, headers or owner supplied here are ignored.
        params.dto = { name: 'HubSpot MCP', connectionType: 'hubspot-mcp', connectionConfig: { connectionId }, isPublic: false };
      } else if (params.dto.connectionType === 'channel-webhook') {
        if (params.ownerType !== 'agent' || params.dto.isPublic) {
          throw new BadRequestException('Channels belong to one private agent connection.');
        }
        const { name } = channelDestination(params.dto.connectionConfig ?? {});
        params.dto = { name, connectionType: 'channel-webhook', connectionConfig: params.dto.connectionConfig, isPublic: false };
      } else {
        this.validateConnectionConfig(params.dto.connectionType, params.dto.connectionConfig);
      }

      const [server] = await this.db
        .insert(schema.mcpServer)
        .values({
          name: params.dto.name,
          description: params.dto.description || null,
          ownerId: params.ownerId,
          ownerType: params.ownerType,
          connectionType: params.dto.connectionType,
          connectionConfig: this.seal(params.dto.connectionConfig),
          isPublic: params.dto.isPublic || false,
          tags: params.dto.tags || null,
          status: 'disconnected',
        })
        .returning();

      this.logger.log(
        `Created MCP server: ${server.name} (${server.serverId})`,
      );

      return this.toResponseDto(server, 0);
    } catch (error: any) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Could not save the MCP connection.');
    }
  }

  /**
   * Get MCP server by ID
   */
  async getServer(serverId: string): Promise<McpServerResponseDto> {
    const server = await this.db.query.mcpServer.findFirst({
      where: (s) => eq(s.serverId, serverId),
      with: {
        tools: true,
      },
    });

    if (!server) {
      throw new NotFoundException(`MCP server ${serverId} not found`);
    }

    const toolsCount = server.tools?.length || 0;
    return this.toResponseDto(server, toolsCount);
  }

  /**
   * List MCP servers by owner
   */
  async listServers(params: {
    ownerId: string;
    ownerType: 'user' | 'agent';
  }): Promise<McpServerResponseDto[]> {
    const servers = await this.db.query.mcpServer.findMany({
      where: (s) =>
        and(eq(s.ownerId, params.ownerId), eq(s.ownerType, params.ownerType)),
      with: {
        tools: true,
      },
      orderBy: (s, { desc }) => [desc(s.createdAt)],
    });

    return servers.map((server) => {
      const toolsCount = server.tools?.length || 0;
      return this.toResponseDto(server, toolsCount);
    });
  }

  /**
   * List all public MCP servers (marketplace)
   */
  async listPublicServers(): Promise<McpServerResponseDto[]> {
    const servers = await this.db.query.mcpServer.findMany({
      where: (s) => eq(s.isPublic, true),
      with: {
        tools: true,
      },
      orderBy: (s, { desc }) => [desc(s.createdAt)],
    });

    return servers.map((server) => {
      const toolsCount = server.tools?.length || 0;
      return this.toResponseDto(server, toolsCount);
    });
  }

  /**
   * Update MCP server
   */
  async updateServer(
    serverId: string,
    dto: UpdateMcpServerDto,
  ): Promise<McpServerResponseDto> {
    try {
      const server = await this.record(serverId);
      if (['channel-webhook', 'hubspot-mcp', 'meeting-api', 'higgsfield-api'].includes(server.connectionType) || server.connectionType.startsWith('social-')) {
        throw new BadRequestException('Remove this connection and add a new one to change the destination.');
      }
      if (dto.connectionConfig) {
        this.validateConnectionConfig(server.connectionType as CreateMcpServerDto['connectionType'], dto.connectionConfig);
      }

      const updateData: any = {};
      if (dto.name) updateData.name = dto.name;
      if (dto.description !== undefined)
        updateData.description = dto.description;
      if (dto.connectionConfig)
        updateData.connectionConfig = this.seal(dto.connectionConfig);
      if (dto.isPublic !== undefined) updateData.isPublic = dto.isPublic;
      if (dto.tags !== undefined) updateData.tags = dto.tags;

      const [updated] = await this.db
        .update(schema.mcpServer)
        .set(updateData)
        .where(eq(schema.mcpServer.serverId, serverId))
        .returning();

      if (!updated) {
        throw new NotFoundException(`MCP server ${serverId} not found`);
      }

      this.logger.log(`Updated MCP server: ${updated.name} (${serverId})`);

      const toolsCount = await this.getToolsCount(serverId);
      return this.toResponseDto(updated, toolsCount);
    } catch (error: any) {
      if (error instanceof BadRequestException || error instanceof NotFoundException) throw error;
      throw new BadRequestException('Could not update the MCP connection.');
    }
  }

  /**
   * Delete MCP server (and all its tools via cascade)
   */
  async deleteServer(serverId: string): Promise<void> {
    try {
      const result = await this.db
        .delete(schema.mcpServer)
        .where(eq(schema.mcpServer.serverId, serverId))
        .returning();

      if (result.length === 0) {
        throw new NotFoundException(`MCP server ${serverId} not found`);
      }

      this.logger.log(`Deleted MCP server: ${serverId}`);
    } catch (error: any) {
      this.logger.error(
        `Failed to delete MCP server ${serverId}: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }

  /**
   * Update server status
   */
  async updateStatus(
    serverId: string,
    status: 'connected' | 'disconnected' | 'error',
    error?: string,
  ): Promise<void> {
    try {
      await this.db
        .update(schema.mcpServer)
        .set({
          status,
          lastError: error || null,
          lastConnectedAt:
            status === 'connected' ? new Date() : undefined,
        })
        .where(eq(schema.mcpServer.serverId, serverId));

      this.logger.log(`Updated server ${serverId} status to: ${status}`);
    } catch (error: any) {
      this.logger.error(
        `Failed to update server status: ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Update capabilities after discovery
   */
  async updateCapabilities(
    serverId: string,
    capabilities: {
      tools?: boolean;
      resources?: boolean;
      prompts?: boolean;
    },
  ): Promise<void> {
    try {
      await this.db
        .update(schema.mcpServer)
        .set({ capabilities })
        .where(eq(schema.mcpServer.serverId, serverId));

      this.logger.log(`Updated server ${serverId} capabilities`);
    } catch (error: any) {
      this.logger.error(
        `Failed to update capabilities: ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Update last synced timestamp
   */
  async updateLastSynced(serverId: string): Promise<void> {
    try {
      await this.db
        .update(schema.mcpServer)
        .set({ lastSyncedAt: new Date() })
        .where(eq(schema.mcpServer.serverId, serverId));
    } catch (error: any) {
      this.logger.error(
        `Failed to update last synced: ${error.message}`,
        error.stack,
      );
    }
  }

  /* ─────────────────────────  PRIVATE HELPERS  ───────────────────────── */

  /**
   * Validate connection configuration based on type
   */
  private validateConnectionConfig(
    connectionType: CreateMcpServerDto['connectionType'],
    config: any,
  ): void {
    requireCloudMcpTransport(connectionType);
    const target = cloudMcpUrl(config?.url);
    if (target.hostname === 'hooks.slack.com' || (target.hostname === 'discord.com' && target.pathname.includes('/webhooks/'))) {
      throw new BadRequestException('Use the dedicated private channel connection.');
    }
    if (config.apiKey !== undefined && typeof config.apiKey !== 'string') {
      throw new BadRequestException('Enter a valid access token.');
    }
    if (Object.keys(config).some((key) => !['url', 'headers', 'apiKey'].includes(key))) {
      throw new BadRequestException('Unsupported MCP connection setting.');
    }
    if (config.headers !== undefined && (!config.headers || typeof config.headers !== 'object' ||
        Array.isArray(config.headers) || Object.entries(config.headers).some(([name, value]) =>
          !/^(authorization|x-api-key|api-key)$/i.test(name) || typeof value !== 'string'))) {
      throw new BadRequestException('Unsupported MCP header.');
    }
  }

  /**
   * Get count of tools for a server
   */
  private async getToolsCount(serverId: string): Promise<number> {
    const tools = await this.db.query.mcpTool.findMany({
      where: (t) => eq(t.serverId, serverId),
    });
    return tools.length;
  }

  /**
   * Convert database model to response DTO
   */
  private toResponseDto(
    server: InferSelectModel<typeof schema.mcpServer>,
    toolsCount: number,
  ): McpServerResponseDto {
    return {
      serverId: server.serverId,
      name: server.name,
      description: server.description,
      connectionType: server.connectionType as CreateMcpServerDto['connectionType'],
      connectionConfig: {},
      presetId: this.preset(server.connectionConfig as Record<string, any>, server.connectionType),
      status: (server.status as 'connected' | 'disconnected' | 'error') || 'disconnected',
      lastError: server.lastError ? 'Connection failed. Check the endpoint and permissions.' : null,
      lastConnectedAt: server.lastConnectedAt,
      capabilities: server.capabilities as any,
      toolsCount,
      lastSyncedAt: server.lastSyncedAt,
      isPublic: server.isPublic || false,
      tags: server.tags as string[] | null,
      ownerId: server.ownerId,
      ownerType: server.ownerType as 'user' | 'agent',
      createdAt: server.createdAt,
      updatedAt: server.updatedAt,
    };
  }
}
