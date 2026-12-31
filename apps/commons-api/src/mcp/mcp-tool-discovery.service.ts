import { meetingTargets } from './meeting-targets';
import { listPrivateActions, callPrivateAction, signedAction } from './provider-actions';
import { signedProviders } from './provider-sign-in';
import { higgsfieldTask, higgsfieldTools, reservedHiggsfield, runHiggsfield, estimateHiggsfield } from './higgsfield';
import { meetingAction, meetingProviders, meetingTools, reservedMeetingName, selectRecallMeeting } from './meeting-tools';
import { MeetingPlaybackService } from './meeting-playback.service';
import { MeetingDurationService } from './meeting-duration.service';
import { runMeeting } from './meeting-client';
import { network, networks, type Network } from '~/oauth/social-profile';
import { SocialAccountService } from '~/oauth/social-account.service';
import { ManagedMcpService } from '~/oauth/managed-mcp.service';
import { isDeepStrictEqual } from 'node:util';
import { parseApprovalMode } from '~/oauth/connector-policy';
import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '~/modules/database/database.service';
import { cloudMcpUrl } from './mcp-cloud-transport';
import { McpServerService } from './mcp-server.service';
import { McpConnectionService } from './mcp-connection.service';
import { eq, and, sql as drizzleSql } from 'drizzle-orm';
import * as schema from '#/models/schema';
import { InferSelectModel } from 'drizzle-orm';
import { McpToolResponseDto, McpSyncResponseDto } from './dto/mcp.dto';
import { ChatCompletionTool } from 'openai/resources/chat/completions.mjs';

export interface McpResourceInfo {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface McpPromptInfo {
  name: string;
  description?: string;
  arguments?: Array<{ name: string; description?: string; required?: boolean }>;
}

@Injectable()
export class McpToolDiscoveryService {
  private readonly logger = new Logger(McpToolDiscoveryService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly serverService: McpServerService,
    private readonly connectionService: McpConnectionService,
    private readonly managed: ManagedMcpService,
    private readonly socials: SocialAccountService,
    private readonly duration: MeetingDurationService,
    private readonly playback: MeetingPlaybackService,
  ) {}

  private async hubspotAccount(server: InferSelectModel<typeof schema.mcpServer>) {
    if (server.connectionType !== 'hubspot-mcp' || server.ownerType !== 'agent' || server.isPublic) {
      throw new BadRequestException('HubSpot needs a private agent connection.');
    }
    const { connectionId } = this.serverService.transportConfig(server.connectionConfig as Record<string, unknown>);
    const agent = await this.db.query.agent.findFirst({
      where: (a) => eq(a.agentId, server.ownerId),
      columns: { ownerUserId: true, owner: true },
    });
    const ownerId = agent?.ownerUserId || agent?.owner;
    if (!ownerId || typeof connectionId !== 'string' || !connectionId) {
      throw new BadRequestException('Check the HubSpot account.');
    }
    return { ownerId, connectionId };
  }

  private async discover(server: InferSelectModel<typeof schema.mcpServer>) {
    if (server.connectionType === 'provider-oauth') {
      return { tools: await listPrivateActions(await this.serverService.signedAccount(server.serverId, undefined, false)) };
    }
    if (server.connectionType === 'higgsfield-api') {
      await this.serverService.higgsfieldAccount(server);
      return { tools: higgsfieldTools() };
    }
    if (server.connectionType === 'meeting-api') {
      const { provider } = await this.serverService.meetingAccount(server);
      return { tools: meetingTools(provider) };
    }
    // Managed OAuth credentials must never enter the shared client pool.
    if (server.connectionType === 'hubspot-mcp') {
      const { ownerId, connectionId } = await this.hubspotAccount(server);
      return { tools: await this.managed.list(ownerId, 'hubspot_mcp', connectionId) };
    }
    return (await this.connectionService.getConnection(server)).listTools();
  }

  /**
   * Discover and sync tools from an MCP server
   */
  async syncTools(serverId: string): Promise<McpSyncResponseDto> {
    try {
      this.logger.log(`Syncing tools from MCP server: ${serverId}`);

      // Get server config
      const server = await this.db.query.mcpServer.findFirst({
        where: (s) => eq(s.serverId, serverId),
      });

      if (!server) {
        throw new BadRequestException(`Server ${serverId} not found`);
      }

      // Channel actions are served locally. A remote server cannot pose as
      // one of the private channel connections by publishing the same names.
      const toolsList = await this.discover(server);
      if (toolsList.tools.some(tool => Object.values(networks).some(n => n.action === tool.name))) {
        throw new BadRequestException('Reserved social action name.');
      }
      if (server.connectionType !== 'provider-oauth' && toolsList.tools.some(t => signedAction(t.name))) {
        throw new BadRequestException('Reserved provider action.');
      }
      if (server.connectionType !== 'higgsfield-api' && toolsList.tools.some(t => reservedHiggsfield(t.name))) {
        throw new BadRequestException('Reserved Higgsfield action name.');
      }
      if (server.connectionType !== 'meeting-api' && toolsList.tools.some(t => reservedMeetingName(t.name))) {
        throw new BadRequestException('Reserved meeting action name.');
      }
      if (server.connectionType !== 'channel-webhook' && toolsList.tools.some((tool) =>
        /^(discord|slack)_(post_to|reply_in)_/.test(tool.name))) {
        throw new BadRequestException('Reserved channel action name.');
      }

      this.logger.log(
        `Discovered ${toolsList.tools.length} tools from ${server.name}`,
      );

      // Update server capabilities
      await this.serverService.updateCapabilities(serverId, {
        tools: toolsList.tools.length > 0,
      });

      // Get existing tools in database
      const existingTools = await this.db.query.mcpTool.findMany({
        where: (t) => eq(t.serverId, serverId),
      });

      const existingToolNames = new Set(
        existingTools.map((t) => t.toolName),
      );
      const discoveredToolNames = new Set(
        toolsList.tools.map((t) => t.name),
      );

      let toolsAdded = 0;
      let toolsUpdated = 0;
      let toolsRemoved = 0;

      // Add or update tools
      for (const mcpTool of toolsList.tools) {
        const existing = existingTools.find(
          (t) => t.toolName === mcpTool.name,
        );

        if (existing) {
          // Update existing tool
          await this.db
            .update(schema.mcpTool)
            .set({
              displayName: mcpTool.name,
              description: mcpTool.description || null,
              inputSchema: mcpTool.inputSchema,
              ...(!isDeepStrictEqual(existing.inputSchema, mcpTool.inputSchema) ||
                  existing.description !== (mcpTool.description || null)
                ? { approvalMode: existing.approvalMode === 'automatic' ? 'request' as const : existing.approvalMode }
                : {}),
              updatedAt: new Date(),
            })
            .where(eq(schema.mcpTool.mcpToolId, existing.mcpToolId));

          toolsUpdated++;
        } else {
          // Add new tool
          await this.db.insert(schema.mcpTool).values({
            serverId,
            toolName: mcpTool.name,
            displayName: mcpTool.name,
            description: mcpTool.description || null,
            inputSchema: mcpTool.inputSchema,
            ...(server.connectionType === 'provider-oauth' && { approvalMode: 'request' as const }),
            isActive: true,
            usageCount: 0,
          });

          toolsAdded++;
        }
      }

      // Remove tools that no longer exist on the server
      for (const existing of existingTools) {
        if (!discoveredToolNames.has(existing.toolName)) {
          await this.db
            .delete(schema.mcpTool)
            .where(eq(schema.mcpTool.mcpToolId, existing.mcpToolId));

          toolsRemoved++;
        }
      }

      // Update last synced timestamp
      await this.serverService.updateLastSynced(serverId);

      this.logger.log(
        `Sync completed: +${toolsAdded} ~${toolsUpdated} -${toolsRemoved}`,
      );

      return {
        success: true,
        toolsDiscovered: toolsList.tools.length,
        toolsAdded,
        toolsUpdated,
        toolsRemoved,
        syncedAt: new Date(),
      };
    } catch (error: any) {
      this.logger.error(
        `Failed to sync tools from server ${serverId}`,
      );

      return {
        success: false,
        toolsDiscovered: 0,
        toolsAdded: 0,
        toolsUpdated: 0,
        toolsRemoved: 0,
        syncedAt: new Date(),
        error: 'Could not sync tools. Check the server and permissions.',
      };
    }
  }

  /**
   * Get all tools for a server
   */
  async getToolsByServer(serverId: string): Promise<McpToolResponseDto[]> {
    const server = await this.db.query.mcpServer.findFirst({
      where: (s) => eq(s.serverId, serverId),
    });

    if (!server) {
      throw new BadRequestException(`Server ${serverId} not found`);
    }

    const tools = await this.db.query.mcpTool.findMany({
      where: (t) => and(eq(t.serverId, serverId), eq(t.isActive, true)),
      orderBy: (t, { desc }) => [desc(t.usageCount)],
    });

    return tools.map((tool) => this.toResponseDto(tool, server.name));
  }

  /**
   * Get all tools for an owner (across all their servers)
   */
  async getToolsByOwner(params: {
    ownerId: string;
    ownerType: 'user' | 'agent';
  }): Promise<McpToolResponseDto[]> {
    const servers = await this.db.query.mcpServer.findMany({
      where: (s) =>
        and(eq(s.ownerId, params.ownerId), eq(s.ownerType, params.ownerType), eq(s.status, 'connected')),
      with: {
        tools: {
          where: (t) => eq(t.isActive, true),
          orderBy: (t, { desc }) => [desc(t.usageCount)],
        },
      },
    });

    const allTools: McpToolResponseDto[] = [];
    for (const server of servers) {
      if (server.tools) {
        for (const tool of server.tools) {
          allTools.push(this.toResponseDto(tool, server.name));
        }
      }
    }

    return allTools;
  }

  /**
   * Get a specific MCP tool by ID
   */
  async getTool(mcpToolId: string): Promise<McpToolResponseDto> {
    const tool = await this.db.query.mcpTool.findFirst({
      where: (t) => eq(t.mcpToolId, mcpToolId),
    });

    if (!tool) {
      throw new BadRequestException(`MCP tool ${mcpToolId} not found`);
    }

    const server = await this.db.query.mcpServer.findFirst({
      where: (s) => eq(s.serverId, tool.serverId),
    });

    return this.toResponseDto(tool, server?.name || 'Unknown');
  }

  /**
   * Invoke an MCP tool
   */
  async setApproval(id: string, mode: unknown) {
    const approvalMode = parseApprovalMode(mode);
    const existing = await this.getTool(id);
    const { connectionType } = await this.serverService.record(existing.serverId);
    if (['meeting-api', 'higgsfield-api', 'provider-oauth'].includes(connectionType) && approvalMode === 'automatic') {
      throw new BadRequestException('Choose Request or Never for this action.');
    }
    if (connectionType.startsWith('social-')) {
      throw new BadRequestException('Change posting permissions in the agent’s social settings.');
    }
    await this.db.update(schema.mcpTool).set({ approvalMode, updatedAt: new Date() })
      .where(eq(schema.mcpTool.mcpToolId, id));
    if (connectionType === 'meeting-api' && approvalMode === 'never' &&
        ['agc_recall_present', 'agc_recall_stop'].includes(existing.toolName)) {
      await this.playback.revoke(existing.serverId);
    }
    return this.getTool(id);
  }

  meetingConnections(ownerId: string, agentId: string) {
    return this.serverService.meetingConnections(ownerId, agentId);
  }

  async meetingLimit(ownerId: string) {
    return this.duration.limit(ownerId);
  }

  async meetingChoices(serverId: string, agentId: string, owner: string, name: string, reviewId: string) {
    const server = await this.serverService.record(serverId);
    const config = await this.serverService.meetingAccount(server);
    if (server.ownerId !== agentId || server.status !== 'connected' || config.linkedBy !== owner ||
        config.provider !== 'recall' || !selectRecallMeeting(name)) throw new BadRequestException();
    return meetingTargets(config, serverId, reviewId, name.slice('agc_recall_'.length));
  }

  async meetingPreview(serverId: string, agentId: string, ownerId: string, name: string, args: Record<string, unknown>) {
    const server = await this.serverService.record(serverId);
    const config = await this.serverService.meetingAccount(server);
    if (server.ownerId !== agentId || server.status !== 'connected' || config.linkedBy !== ownerId) {
      throw new BadRequestException('Check the agent and meeting connection.');
    }
    const action = meetingAction(config.provider, name, args, true);
    const titles = { present: 'Present a snapshot', stop: 'Stop sharing', cancel: 'Cancel scheduled invite', chat: 'Message everyone', join: 'Join and transcribe', leave: 'Leave meeting', recent: 'Recent meetings', transcript: 'Read transcript' };
    return {
      title: titles[action], account: meetingProviders[config.provider],
      ...(action === 'present' && { meetingShare: { agentId } }),
      ...(action === 'chat' && { meetingChat: true }),
      ...(action === 'join' && { meeting: { provider: config.provider, freeLimitMinutes: await this.meetingLimit(ownerId),
        ...(config.provider === 'recall' && { presence: true, motion: true, library: true, verifiedCues: !!config.verificationSecret, agentId, avatar: config.avatar, playback: await this.playback.allowed(serverId), cloud: await this.playback.cloud(config) }),
        botName: config.provider === 'recall' ? config.botName : 'Fireflies notetaker' } }),
    };
  }

  async higgsfieldPreview(serverId: string, agentId: string, ownerId: string, name: string, args: Record<string, unknown>, estimate = false) {
    const server = await this.serverService.record(serverId);
    const config = await this.serverService.higgsfieldAccount(server);
    if (server.ownerId !== agentId || server.status !== 'connected' || config.linkedBy !== ownerId) {
      throw new BadRequestException('Check the agent and Higgsfield connection.');
    }
    const task = higgsfieldTask(name, args);
    if (estimate) return estimateHiggsfield(config, task);
    return { title: task.title, account: 'Higgsfield', ...(task.model && { generation: { model: task.model } }) };
  }

  async invokeTool(params: {
    generation?: { reviewId: string; approvedUsd?: unknown };
    meeting?: unknown;
    serverId: string;
    toolName: string;
    args: Record<string, any>;
    actionId: string;
    mode: 'automatic' | 'request';
    ownerId: string;
  }): Promise<any> {
    try {
      this.logger.log(
        `Invoking MCP tool ${params.toolName} on server ${params.serverId}`,
      );

      // Get server
      const server = await this.db.query.mcpServer.findFirst({
        where: (s) => eq(s.serverId, params.serverId),
      });

      if (!server) {
        throw new BadRequestException(`Server ${params.serverId} not found`);
      }

      if (server.status !== 'connected') throw new BadRequestException('Reconnect the MCP server first.');
      let result;
      if (server.connectionType === 'provider-oauth') {
        if (params.mode !== 'request' || !params.ownerId || !params.actionId || !signedAction(params.toolName) ||
            params.meeting !== undefined || params.generation) throw new BadRequestException();
        const action = await this.db.query.mcpTool.findFirst({
          where: t => and(eq(t.serverId, server.serverId), eq(t.mcpToolId, params.actionId)),
        });
        if (!action?.isActive || action.approvalMode !== 'request' || action.toolName !== params.toolName) throw new BadRequestException();
        const grant = await this.serverService.signedAccount(server.serverId, params.ownerId);
        result = await callPrivateAction(grant, action.toolName, action.inputSchema, params.args);
      } else if (signedAction(params.toolName)) {
        throw new BadRequestException('Reserved provider action.');
      } else if (server.connectionType === 'meeting-api' || server.connectionType === 'higgsfield-api') {
        const config = server.connectionType === 'meeting-api'
          ? await this.serverService.meetingAccount(server) : await this.serverService.higgsfieldAccount(server);
        const action = await this.db.query.mcpTool.findFirst({
          where: t => and(eq(t.serverId, server.serverId), eq(t.mcpToolId, params.actionId)),
        });
        if (params.ownerId !== config.linkedBy || params.mode !== 'request' ||
            !action?.isActive || action.approvalMode !== 'request' || action.toolName !== params.toolName) {
          throw new BadRequestException('Check your action approvals.');
        }
        if ('provider' in config) {
          const key = meetingAction(config.provider, action.toolName, params.args);
          const limited = key === 'join' && !!(await this.meetingLimit(config.linkedBy));
          const plan = (params.meeting as { presentation?: unknown } | undefined)?.presentation;
          const prepared = key === 'join' && plan !== undefined
            ? await this.playback.prepare(server.serverId, config, plan) : undefined;
          if (config.provider === 'recall' && ['stop','cancel','leave','present'].includes(key)) {
            if (key === 'present' && !(params.meeting as any)?.shareConsent) throw new BadRequestException('Review sharing first.');
            // A manual takeover, cancellation or stop revokes future playback.
            await this.playback.forget(server.serverId, params.args.meetingId);
          }
          const started = Date.now();
          result = await runMeeting(config, server.serverId, action.toolName, params.args, params.meeting, !limited);
          if (config.provider === 'recall') {
            if ((limited || prepared) && 'botId' in result && typeof result.botId === 'string') {
              const start = 'joinAt' in result && typeof result.joinAt === 'string' ? Date.parse(result.joinAt) : started;
              if (limited) await this.duration.track(server.serverId, result.botId, start, config);
              if (prepared) {
                try { await prepared(result.botId, start, limited); }
                catch {
                  await runMeeting(config, server.serverId, start > Date.now() ? 'agc_recall_cancel' : 'agc_recall_leave',
                    { meetingId: result.botId });
                  throw new Error('Could not save the presentation.');
                }
              }
            }
            if (key === 'cancel' || key === 'leave') {
              await this.duration.forget(server.serverId, params.args.meetingId);
            }
          }
        } else {
          if (!params.generation) throw new BadRequestException('Review this generation first.');
          const task = higgsfieldTask(action.toolName, params.args);
          result = await runHiggsfield(config, task, params.generation.reviewId, params.generation.approvedUsd);
        }
      } else if (reservedHiggsfield(params.toolName) || params.generation || reservedMeetingName(params.toolName) || params.meeting !== undefined) {
        throw new BadRequestException('A private provider connection is required.');
      } else if (server.connectionType.startsWith('social-')) {
        result = await this.socials.publish(server, params);
      } else if (server.connectionType === 'hubspot-mcp') {
        const { ownerId, connectionId } = await this.hubspotAccount(server);
        const action = await this.db.query.mcpTool.findFirst({
          where: (t) => and(eq(t.serverId, server.serverId), eq(t.mcpToolId, params.actionId)),
        });
        if (ownerId !== params.ownerId || !action?.isActive || action.toolName !== params.toolName ||
            !['request', 'automatic'].includes(params.mode) || action.approvalMode !== params.mode) {
          throw new BadRequestException('Your HubSpot permissions changed.');
        }
        result = await this.managed.invoke(ownerId, 'hubspot_mcp', action.toolName, params.args, true, connectionId, {
          inputSchema: action.inputSchema, description: action.description,
        });
      } else {
        const client = await this.connectionService.getConnection(server);
        result = await client.callTool({ name: params.toolName, arguments: params.args });
      }

      // Update usage stats
      await this.incrementUsage(params.serverId, params.toolName);

      this.logger.log(`MCP tool ${params.toolName} executed successfully`);

      return result;
    } catch (error: any) {
      this.logger.error(
        `Failed to invoke MCP tool ${params.toolName}`,
      );
      throw new BadRequestException(
        'MCP action failed. Check the connection and permissions.',
      );
    }
  }

  /**
   * Convert MCP tool to OpenAI ChatCompletionTool format
   */
  toOpenAIToolFormat(mcpTool: InferSelectModel<typeof schema.mcpTool>): ChatCompletionTool {
    const call = selectRecallMeeting(mcpTool.toolName) && meetingTools('recall').find(t => t.name === mcpTool.toolName);
    if (call) return { type: 'function', function: { name: call.name, description: call.description, parameters: call.inputSchema } };
    return {
      type: 'function',
      function: {
        name: mcpTool.toolName,
        description: mcpTool.description || '',
        parameters: mcpTool.inputSchema as any,
      },
    };
  }

  /**
   * Get all MCP tools in OpenAI ChatCompletionTool format
   */
  async getToolsForAgent(params: {
    ownerId: string;
    ownerType: 'user' | 'agent';
  }): Promise<ChatCompletionTool[]> {
    const mcpTools = await this.getToolsByOwner(params);

    const tools = await this.db.query.mcpTool.findMany({
      where: (t) => {
        const toolIds = mcpTools.map((mt) => mt.mcpToolId);
        return drizzleSql`${t.mcpToolId} = ANY(${toolIds}::uuid[])`;
      },
    });

    return tools.map((tool) => this.toOpenAIToolFormat(tool));
  }

  /**
   * Full sync: tools + resources + prompts + capabilities in one call.
   */
  async syncAll(serverId: string): Promise<McpSyncResponseDto & {
    resourcesDiscovered: number;
    promptsDiscovered: number;
  }> {
    const toolSync = await this.syncTools(serverId);
    if (['hubspot-mcp', 'meeting-api', 'higgsfield-api', 'provider-oauth'].includes((await this.serverService.record(serverId)).connectionType)) {
      return { ...toolSync, resourcesDiscovered: 0, promptsDiscovered: 0 };
    }

    let resourcesDiscovered = 0;
    let promptsDiscovered = 0;

    try {
      const resources = await this.listResources(serverId);
      resourcesDiscovered = resources.length;
    } catch (e: any) {
      this.logger.warn(`Resources not available on server ${serverId}: ${e.message}`);
    }

    try {
      const prompts = await this.listPrompts(serverId);
      promptsDiscovered = prompts.length;
    } catch (e: any) {
      this.logger.warn(`Prompts not available on server ${serverId}: ${e.message}`);
    }

    // Update capabilities
    await this.serverService.updateCapabilities(serverId, {
      tools: toolSync.toolsDiscovered > 0,
      resources: resourcesDiscovered > 0,
      prompts: promptsDiscovered > 0,
    });

    return { ...toolSync, resourcesDiscovered, promptsDiscovered };
  }

  /**
   * List all resources exposed by an MCP server.
   */
  async listResources(serverId: string): Promise<McpResourceInfo[]> {
    const server = await this.db.query.mcpServer.findFirst({
      where: (s) => eq(s.serverId, serverId),
    });
    if (!server) throw new BadRequestException(`Server ${serverId} not found`);

    const client = await this.connectionService.getConnection(server);
    const result = await client.listResources();
    return result.resources.map((r) => ({
      uri: r.uri,
      name: r.name,
      description: r.description,
      mimeType: r.mimeType,
    }));
  }

  /**
   * Read the content of a specific MCP resource.
   */
  async readResource(serverId: string, uri: string): Promise<any> {
    const server = await this.db.query.mcpServer.findFirst({
      where: (s) => eq(s.serverId, serverId),
    });
    if (!server) throw new BadRequestException(`Server ${serverId} not found`);

    const client = await this.connectionService.getConnection(server);
    const result = await client.readResource({ uri });
    return result.contents;
  }

  /**
   * List all prompts exposed by an MCP server.
   */
  async listPrompts(serverId: string): Promise<McpPromptInfo[]> {
    const server = await this.db.query.mcpServer.findFirst({
      where: (s) => eq(s.serverId, serverId),
    });
    if (!server) throw new BadRequestException(`Server ${serverId} not found`);

    const client = await this.connectionService.getConnection(server);
    const result = await client.listPrompts();
    return result.prompts.map((p) => ({
      name: p.name,
      description: p.description,
      arguments: (p.arguments ?? []).map((a) => ({
        name: a.name,
        description: a.description,
        required: a.required,
      })),
    }));
  }

  /**
   * Retrieve a specific prompt with rendered messages.
   */
  async getPrompt(
    serverId: string,
    promptName: string,
    args?: Record<string, string>,
  ): Promise<{ description?: string; messages: any[] }> {
    const server = await this.db.query.mcpServer.findFirst({
      where: (s) => eq(s.serverId, serverId),
    });
    if (!server) throw new BadRequestException(`Server ${serverId} not found`);

    const client = await this.connectionService.getConnection(server);
    const result = await client.getPrompt({ name: promptName, arguments: args ?? {} });
    return { description: result.description, messages: result.messages };
  }

  async isSocialAction(serverId: string, agentId: string, provider: Network) {
    const server = await this.serverService.record(serverId);
    return server.ownerId === agentId && server.ownerType === 'agent' && !server.isPublic &&
      server.status === 'connected' && server.connectionType === 'social-' + provider;
  }

  async reviewDestination(serverId: string, agentId: string) {
    const server = await this.serverService.record(serverId);
    if (server.ownerType !== 'agent' || server.ownerId !== agentId || server.status !== 'connected') {
      throw new BadRequestException('Check the agent connection before continuing.');
    }
    if (server.connectionType.startsWith('social-')) {
      return network(server.connectionType.slice(7)) === 'x' ? 'https://x.com' : 'https://www.instagram.com';
    }
    if (server.connectionType === 'provider-oauth') {
      const account = await this.serverService.signedAccount(serverId);
      return new URL(signedProviders[account.provider].resource).origin;
    }
    if (server.connectionType === 'hubspot-mcp') return 'https://mcp.hubspot.com';
    const { url } = this.serverService.transportConfig(server.connectionConfig as Record<string, any>);
    // Do not put the private endpoint path, headers or token in the preview.
    return cloudMcpUrl(url).origin;
  }

  /* ─────────────────────────  PRIVATE HELPERS  ───────────────────────── */

  /** Increment usage count for a tool. */
  private async incrementUsage(
    serverId: string,
    toolName: string,
  ): Promise<void> {
    try {
      await this.db.execute(drizzleSql`
        UPDATE mcp_tool
        SET usage_count = usage_count + 1,
            last_used_at = timezone('utc', now())
        WHERE server_id = ${serverId}::uuid
          AND tool_name = ${toolName}
      `);
    } catch (error: any) {
      this.logger.error(
        `Failed to increment usage for ${toolName}: ${error.message}`,
      );
      // Don't throw - usage tracking shouldn't break tool execution
    }
  }

  /**
   * Convert database model to response DTO
   */
  private toResponseDto(
    tool: InferSelectModel<typeof schema.mcpTool>,
    serverName: string,
  ): McpToolResponseDto {
    // Existing installations may still have a schema requiring a bot ID. No
    // resync should be needed for the owner to start a private call selection.
    const live = selectRecallMeeting(tool.toolName) ? meetingTools('recall').find(t => t.name === tool.toolName) : undefined;
    return {
      mcpToolId: tool.mcpToolId,
      serverId: tool.serverId,
      serverName,
      toolName: tool.toolName,
      displayName: tool.displayName,
      description: live?.description ?? tool.description,
      inputSchema: live?.inputSchema ?? tool.inputSchema as any,
      isActive: tool.isActive || false,
      approvalMode: tool.approvalMode,
      usageCount: tool.usageCount || 0,
      lastUsedAt: tool.lastUsedAt,
      createdAt: tool.createdAt,
      updatedAt: tool.updatedAt,
    };
  }
}
