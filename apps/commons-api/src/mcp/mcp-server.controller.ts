import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Header,
  HttpCode,
  HttpStatus,
  BadRequestException,
  Req,
  UseGuards,
} from '@nestjs/common';
import { resolveCallerId } from '~/modules/auth';
import { McpServerService } from './mcp-server.service';
import { McpConnectionService } from './mcp-connection.service';
import { McpToolDiscoveryService } from './mcp-tool-discovery.service';
import { McpOwnerGuard, PublicMcpCatalog, type McpRequest } from './mcp-owner.guard';
import {
  CreateMcpServerDto,
  UpdateMcpServerDto,
  SyncMcpToolsDto,
  McpServerResponseDto,
  McpServerListResponseDto,
  McpStatusResponseDto,
  McpSyncResponseDto,
} from './dto/mcp.dto';

@Controller({ version: '1', path: 'mcp/servers' })
@UseGuards(McpOwnerGuard)
export class McpServerController {
  constructor(
    private readonly serverService: McpServerService,
    private readonly connectionService: McpConnectionService,
    private readonly toolDiscovery: McpToolDiscoveryService,
  ) {}

  /**
   * Create a new MCP server
   */
  @Post()
  async createServer(
    @Body() dto: CreateMcpServerDto,
    @Req() req: McpRequest,
  ): Promise<McpServerResponseDto> {
    return await this.serverService.createServer({
      ...req.mcpOwner!,
      callerId: resolveCallerId(req) ?? undefined,
      dto,
    });
  }

  @Post('provider-sign-in')
  @Header('Cache-Control', 'private, no-store')
  async providerSignIn(@Req() req: McpRequest, @Body() body: Record<string, unknown>) {
    const caller = resolveCallerId(req);
    const target = req.mcpOwner;
    if (!caller || target?.ownerType !== 'agent' || (req as any).principal?.principalType === 'agent') throw new BadRequestException();
    const result = await this.serverService.signIn(caller, target.ownerId, body);
    if (!('serverId' in result)) return result;
    try {
      const status = await this.connect(result.serverId);
      return { connected: true, actions: status.toolsDiscovered };
    } catch {
      await this.serverService.deleteServer(result.serverId);
      throw new BadRequestException('No supported actions were available. Check your account or use advanced setup.');
    }
  }

  @Post('recall-setup')
  @Header('Cache-Control', 'private, no-store')
  async setupRecall(@Req() req: McpRequest, @Body() body: Record<string, unknown>) {
    const caller = resolveCallerId(req);
    const target = req.mcpOwner;
    if (!caller || target?.ownerType !== 'agent') throw new BadRequestException();
    const result = await this.serverService.setupRecall(caller, target.ownerId, body);
    if ('serverId' in result) {
      await this.connect(result.serverId);
      return { connected: true };
    }
    return result;
  }

  /**
   * List MCP servers for an owner
   */
  @Get()
  async listServers(
    @Req() req: McpRequest,
  ): Promise<McpServerListResponseDto> {
    const servers = await this.serverService.listServers({
      ...req.mcpOwner!,
    });

    return {
      servers,
      total: servers.length,
    };
  }

  /**
   * Get public MCP servers (marketplace)
   */
  @Get('marketplace')
  @PublicMcpCatalog()
  async getMarketplace(): Promise<McpServerListResponseDto> {
    const servers = await this.serverService.listPublicServers();

    return {
      servers: servers.map((server) => ({ ...server, connectionConfig: {} })),
      total: servers.length,
    };
  }

  /**
   * Get a specific MCP server
   */
  @Get(':serverId')
  async getServer(
    @Param('serverId') serverId: string,
  ): Promise<McpServerResponseDto> {
    return await this.serverService.getServer(serverId);
  }

  /**
   * Update an MCP server
   */
  @Put(':serverId')
  async updateServer(
    @Param('serverId') serverId: string,
    @Body() dto: UpdateMcpServerDto,
  ): Promise<McpServerResponseDto> {
    if (dto.connectionConfig) await this.connectionService.disconnect(serverId);
    return this.serverService.updateServer(serverId, dto);
  }

  /**
   * Delete an MCP server
   */
  @Delete(':serverId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteServer(@Param('serverId') serverId: string): Promise<void> {
    if ((await this.serverService.record(serverId)).connectionType === 'provider-oauth') {
      await this.serverService.deleteServer(serverId);
      return;
    }
    await this.connectionService.disconnect(serverId);
    await this.serverService.deleteServer(serverId);
  }

  /**
   * Connect to an MCP server
   */
  @Post(':serverId/connect')
  async connect(
    @Param('serverId') serverId: string,
  ): Promise<McpStatusResponseDto> {
    const serverDto = await this.serverService.getServer(serverId);
    const server = await this.serverService.record(serverId);

    if (['hubspot-mcp', 'meeting-api', 'higgsfield-api', 'provider-oauth'].includes(server.connectionType)) {
      const result = await this.toolDiscovery.syncTools(serverId);
      if (!result.success || result.toolsDiscovered === 0) {
        throw new BadRequestException('Check the connection and try again.');
      }
      await this.serverService.updateStatus(serverId, 'connected');
      return { connected: true, capabilities: ['tools'], toolsDiscovered: result.toolsDiscovered, lastConnectedAt: new Date(), lastError: null };
    }
    await this.connectionService.connect(server as any);

    return {
      connected: true,
      capabilities: server?.capabilities
        ? Object.keys(server.capabilities)
        : [],
      toolsDiscovered: serverDto.toolsCount,
      lastConnectedAt: new Date(),
      lastError: null,
    };
  }

  /**
   * Disconnect from an MCP server
   */
  @Post(':serverId/disconnect')
  @HttpCode(HttpStatus.NO_CONTENT)
  async disconnect(@Param('serverId') serverId: string): Promise<void> {
    if ((await this.serverService.record(serverId)).connectionType === 'provider-oauth') {
      await this.serverService.deleteServer(serverId);
      return;
    }
    await this.connectionService.disconnect(serverId);
  }

  /**
   * Get server connection status
   */
  @Get(':serverId/status')
  async getStatus(
    @Param('serverId') serverId: string,
  ): Promise<McpStatusResponseDto> {
    const server = await this.serverService.getServer(serverId);
    const connected = ['hubspot-mcp', 'meeting-api', 'higgsfield-api', 'provider-oauth'].includes(server.connectionType)
      ? server.status === 'connected'
      : this.connectionService.isConnected(serverId);

    return {
      connected,
      capabilities: server.capabilities
        ? Object.keys(server.capabilities)
        : [],
      toolsDiscovered: server.toolsCount,
      lastConnectedAt: server.lastConnectedAt,
      lastError: server.lastError,
    };
  }

  /**
   * Full sync: tools + resources + prompts
   * POST /v1/mcp/servers/:serverId/sync
   */
  @Post(':serverId/sync')
  async syncAll(
    @Param('serverId') serverId: string,
    @Body() _dto: SyncMcpToolsDto,
  ) {
    return await this.toolDiscovery.syncAll(serverId);
  }

  /**
   * Get tools for a server
   * GET /v1/mcp/servers/:serverId/tools
   */
  @Get(':serverId/tools')
  async getTools(@Param('serverId') serverId: string) {
    const tools = await this.toolDiscovery.getToolsByServer(serverId);
    return { tools, total: tools.length };
  }

  /**
   * List resources from a connected MCP server
   * GET /v1/mcp/servers/:serverId/resources
   */
  @Get(':serverId/resources')
  async listResources(@Param('serverId') serverId: string) {
    const resources = await this.toolDiscovery.listResources(serverId);
    return { resources, total: resources.length };
  }

  /**
   * Read a specific resource by URI
   * GET /v1/mcp/servers/:serverId/resources/read?uri=...
   */
  @Get(':serverId/resources/read')
  async readResource(
    @Param('serverId') serverId: string,
    @Query('uri') uri: string,
  ) {
    const contents = await this.toolDiscovery.readResource(serverId, uri);
    return { uri, contents };
  }

  /**
   * List prompts from a connected MCP server
   * GET /v1/mcp/servers/:serverId/prompts
   */
  @Get(':serverId/prompts')
  async listPrompts(@Param('serverId') serverId: string) {
    const prompts = await this.toolDiscovery.listPrompts(serverId);
    return { prompts, total: prompts.length };
  }

  /**
   * Get a rendered prompt with arguments
   * POST /v1/mcp/servers/:serverId/prompts/:promptName
   */
  @Post(':serverId/prompts/:promptName')
  async getPrompt(
    @Param('serverId') serverId: string,
    @Param('promptName') promptName: string,
    @Body() body: { arguments?: Record<string, string> },
  ) {
    return this.toolDiscovery.getPrompt(serverId, promptName, body.arguments);
  }
}
