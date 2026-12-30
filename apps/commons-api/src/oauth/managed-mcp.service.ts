import { isDeepStrictEqual } from 'node:util';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { withHubSpotMcp } from './hubspot-mcp';
import { OAuthConnectionService } from './oauth-connection.service';
import { OAuthFlowService } from './oauth-flow.service';

/** Fresh, account-scoped transports prevent another user's MCP session being reused. */
@Injectable()
export class ManagedMcpService {
  constructor(private readonly connections: OAuthConnectionService, private readonly flow: OAuthFlowService) {}
  private async withClient<T>(ownerId: string, provider: string, execute: (client: Client) => Promise<T>, expectedConnectionId?: string) {
    if (provider !== 'hubspot_mcp') throw new BadRequestException('Unsupported managed MCP provider.');
    const connection = await this.connections.getConnectionByOwner(ownerId, provider, 'user');
    if (connection?.status !== 'active') throw new UnauthorizedException('Connect HubSpot MCP in Tools first.');
    if (expectedConnectionId && connection.connectionId !== expectedConnectionId) throw new UnauthorizedException('The connected account changed. Select the app again before continuing.');
    const token = await this.flow.getFreshAccessToken(connection.connectionId);
    return withHubSpotMcp(token, execute);
  }
  private async catalog(client: Client) {
    const tools: Awaited<ReturnType<Client['listTools']>>['tools'] = [];
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined, { timeout: 15_000 });
      tools.push(...page.tools);
      cursor = page.nextCursor;
      if (cursor && cursors.has(cursor)) throw new BadRequestException('MCP server repeated a catalog page.');
      if (cursor) cursors.add(cursor);
    } while (cursor && tools.length < 1000);
    return tools;
  }
  list(ownerId: string, provider = 'hubspot_mcp', expectedConnectionId?: string) {
    return this.withClient(ownerId, provider, (client) => this.catalog(client), expectedConnectionId);
  }
  invoke(ownerId: string, provider: string, name: string, args: Record<string, unknown>, approved: boolean, expectedConnectionId: string, definition?: { inputSchema: unknown; description: string | null }) {
    if (!expectedConnectionId) throw new BadRequestException('Select the connected account first.');
    return this.withClient(ownerId, provider, async (client) => {
      const tool = (await this.catalog(client)).find((tool) => tool.name === name);
      if (!tool) throw new BadRequestException('This HubSpot MCP tool is unavailable for the connected account.');
      if (definition && (!isDeepStrictEqual(definition.inputSchema, tool.inputSchema) ||
          definition.description !== (tool.description || null))) {
        throw new BadRequestException('This action changed. Sync and review the HubSpot tools again.');
      }
      const readOnly = tool.annotations?.readOnlyHint === true && tool.annotations?.destructiveHint !== true;
      if (!readOnly && approved !== true) throw new BadRequestException('Review and approve the HubSpot action first.');
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 30_000 });
      if (result.isError) throw new BadRequestException('HubSpot MCP tool failed.');
      return result;
    }, expectedConnectionId);
  }
}
