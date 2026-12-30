import { Injectable, Logger } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../modules/database';
import { ToolAccessService } from './tool-access.service';
import { ToolKeyService } from './tool-key.service';
import { McpToolDiscoveryService } from '../mcp/mcp-tool-discovery.service';
import type { ChatCompletionTool } from 'openai/resources';
import * as schema from '../../models/schema';

/**
 * Tool definition with endpoint for execution
 */
export interface ToolDefinition extends ChatCompletionTool {
  endpoint: string;
  toolId?: string;
  requiresKey?: boolean;
  hasKey?: boolean;
  category?: string;
}

const KEY_LOOKUP_CONCURRENCY = 8;

function byToolName(a: { name?: string }, b: { name?: string }) {
  const left = a?.name ?? '';
  const right = b?.name ?? '';
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * ToolLoaderService
 *
 * Centralized service for loading and building tool definitions for agents.
 * Replaces the scattered tool loading logic in agent.service.ts
 *
 * Responsibilities:
 * - Load static (platform) tools
 * - Load dynamic (user-created) tools with access control
 * - Load space-specific tools
 * - Resolve API keys for tools that require them
 * - Build complete tool definitions for LLM consumption
 */
@Injectable()
export class ToolLoaderService {
  private readonly logger = new Logger(ToolLoaderService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly toolAccess: ToolAccessService,
    private readonly toolKey: ToolKeyService,
    private readonly mcpToolDiscovery: McpToolDiscoveryService,
  ) {}

  /**
   * Load all tools accessible to an agent
   *
   * @param agentId - The agent ID
   * @param userId - The user who owns the agent (for user-level keys)
   * @param spaceId - Optional space ID for space-specific tools
   * @param staticToolDefs - Static tool definitions (from Typia/common-tools)
   * @param spaceToolDefs - Space-specific tool definitions (optional)
   * @returns Complete list of tool definitions
   */
  async loadToolsForAgent(params: {
    agentId: string;
    userId?: string;
    spaceId?: string;
    staticToolDefs: ChatCompletionTool[];
    spaceToolDefs?: ChatCompletionTool[];
    endpoint: string;
  }): Promise<ToolDefinition[]> {
    const { agentId, userId, spaceId, staticToolDefs, spaceToolDefs, endpoint } =
      params;

    this.logger.log(
      `Loading tools for agent ${agentId}${spaceId ? ` in space ${spaceId}` : ''}`,
    );

    const toolDefs: ToolDefinition[] = [];

    // 1. Add static (platform) tools - always available
    const staticDefs = staticToolDefs.map((tool) => ({
      ...tool,
      endpoint,
      category: 'platform',
    }));
    toolDefs.push(...staticDefs);

    this.logger.debug(`Loaded ${staticDefs.length} static tools`);

    // 2-4. Dynamic (access-controlled), agent-specific (agent_tool mapping)
    // and MCP tools are independent lookups, so load them together. Each
    // source handles its own errors and returns [] on failure, and the
    // sources keep their precedence order for de-duplication below.
    const [dynamicDefs, agentSpecificDefs, mcpDefs] = await Promise.all([
      this.loadDynamicTools(agentId, userId, endpoint),
      this.loadAgentSpecificTools(agentId, endpoint),
      this.loadMcpTools(agentId, userId, endpoint),
    ]);

    toolDefs.push(...dynamicDefs);

    this.logger.debug(`Loaded ${dynamicDefs.length} dynamic tools`);

    toolDefs.push(...agentSpecificDefs);

    this.logger.debug(`Loaded ${agentSpecificDefs.length} agent-specific tools`);

    toolDefs.push(...mcpDefs);

    this.logger.debug(`Loaded ${mcpDefs.length} MCP tools`);

    // 5. Add space-specific tools if in a space
    if (spaceId && spaceToolDefs?.length) {
      const spaceDefs = spaceToolDefs.map((tool) => ({
        ...tool,
        endpoint,
        category: 'space',
      }));
      toolDefs.push(...spaceDefs);

      this.logger.debug(`Loaded ${spaceDefs.length} space tools`);
    }

    // 6. Deduplicate by function name (a tool can be reachable through more
    // than one source, and LLM providers reject duplicate tool names).
    const seen = new Set<string>();
    const dedupedDefs = toolDefs.filter((def) => {
      const name = def.function?.name;
      if (!name || seen.has(name)) return false;
      seen.add(name);
      return true;
    });

    // 7. Resolve keys and mark tools that require/have keys
    await this.resolveToolKeys(dedupedDefs, agentId, userId);

    this.logger.log(
      `Total ${dedupedDefs.length} tools loaded for agent ${agentId}`,
    );

    return dedupedDefs;
  }

  /**
   * Load MCP tools from connected MCP servers
   *
   * @param agentId - The agent ID
   * @param userId - The user ID (for user-owned servers)
   * @param endpoint - Tool execution endpoint
   * @returns List of MCP tools
   */
  private async loadMcpTools(
    agentId: string,
    userId: string | undefined,
    endpoint: string,
  ): Promise<ToolDefinition[]> {
    try {
      // Use only servers explicitly connected to this agent.
      const mcpTools = await this.mcpToolDiscovery.getToolsByOwner({
        ownerId: agentId,
        ownerType: 'agent',
      });

      // Convert MCP tools to ToolDefinition format
      return mcpTools.filter((t) => t.approvalMode !== 'never').map((mcpTool) => ({
        type: 'function' as const,
        function: {
          name: mcpTool.toolName,
          description: mcpTool.description || '',
          parameters: mcpTool.inputSchema,
        },
        endpoint,
        toolId: mcpTool.mcpToolId,
        category: 'mcp',
        requiresKey: false, // MCP tools don't use our key system
        hasKey: true, // MCP servers handle their own auth
      }));
    } catch (error: any) {
      this.logger.error(`Failed to load MCP tools: ${error.message}`);
      return [];
    }
  }

  /**
   * Load dynamic tools from database with access control
   *
   * @param agentId - The agent ID
   * @param userId - The user ID (for user-level permissions)
   * @param endpoint - Tool execution endpoint
   * @returns List of accessible dynamic tools
   */
  private async loadDynamicTools(
    agentId: string,
    userId: string | undefined,
    endpoint: string,
  ): Promise<ToolDefinition[]> {
    try {
      // Tools the agent can use, plus the owning user's when provided.
      const [accessibleTools, userAccessibleTools] = await Promise.all([
        this.toolAccess.getAccessibleTools(agentId, 'agent'),
        userId
          ? this.toolAccess.getAccessibleTools(userId, 'user')
          : Promise.resolve([] as any[]),
      ]);

      // Combine and deduplicate
      const allAccessible = [
        ...accessibleTools,
        ...userAccessibleTools,
      ].filter((tool) => {
        // Filter out deprecated tools
        if (tool.isDeprecated) return false;
        // OAuth-backed tools act with a user's connected account, so they are
        // never implicitly available: they must be explicitly assigned to the
        // agent (agent_tool), which loadAgentSpecificTools handles.
        if (tool.apiSpec?.authType === 'oauth2') return false;
        return true;
      });

      // Remove duplicates based on toolId. The catalog query is unordered;
      // a stable order keeps the model's tool list, and so its cached prompt
      // prefix, identical from one run to the next.
      const uniqueTools = Array.from(
        new Map(allAccessible.map((t) => [t.toolId, t])).values(),
      ).sort(byToolName);

      // Build tool definitions
      return uniqueTools.map((tool) => ({
        type: 'function' as const,
        function: {
          name: tool.name,
          description:
            tool.description || tool.schema.function?.description || '',
          parameters:
            tool.schema.function?.parameters ||
            ({ type: 'object', properties: {} } as any),
        },
        endpoint,
        toolId: tool.toolId,
        category: tool.category || 'dynamic',
        requiresKey:
          tool.apiSpec?.authType &&
          tool.apiSpec.authType !== 'none' &&
          !!tool.apiSpec.authKeyName,
      }));
    } catch (error: any) {
      this.logger.error(`Failed to load dynamic tools: ${error.message}`);
      return [];
    }
  }

  /**
   * Load tools specifically mapped to an agent via agent_tool table
   *
   * @param agentId - The agent ID
   * @param endpoint - Tool execution endpoint
   * @returns List of agent-specific tools
   */
  private async loadAgentSpecificTools(
    agentId: string,
    endpoint: string,
  ): Promise<ToolDefinition[]> {
    try {
      // Get agent tool mappings.
      // Cast agent_id to text explicitly — the DB column may be uuid while
      // agentId here is an Ethereum address (text), causing "uuid = text" errors.
      const mappings = await this.db.query.agentTool.findMany({
        // Use the column ref so Drizzle applies its table alias ("agentTool");
        // a hardcoded "agent_tool.agent_id" breaks the relational query.
        where: (t) => sql`${t.agentId}::text = ${agentId}`,
        with: {
          tool: true,
        },
      });

      // Filter enabled tools, in a stable order (see loadDynamicTools)
      const enabledMappings = mappings
        .filter((m: any) => m.isEnabled && m.tool)
        .sort((a: any, b: any) => byToolName(a.tool, b.tool));

      // Build tool definitions
      return (enabledMappings
        .map((mapping: any) => {
          const tool = mapping.tool;
          if (!tool || tool.isDeprecated) return null;

          const baseDescription =
            tool.description || tool.schema.function?.description || '';
          // Per-agent usage instructions ride along in the tool description
          // so the model sees them next to the tool definition.
          const description = mapping.usageComments
            ? `${baseDescription}\n\nUsage notes from the agent owner: ${mapping.usageComments}`
            : baseDescription;

          return {
            type: 'function' as const,
            function: {
              name: tool.name,
              description,
              parameters:
                tool.schema.function?.parameters ||
                ({ type: 'object', properties: {} } as any),
            },
            endpoint,
            toolId: tool.toolId,
            category: tool.category || 'agent-specific',
            requiresKey:
              tool.apiSpec?.authType &&
              tool.apiSpec.authType !== 'none' &&
              !!tool.apiSpec.authKeyName,
          };
        })
        .filter((def: any) => def !== null)) as any[];
    } catch (error: any) {
      this.logger.error(
        `Failed to load agent-specific tools: ${error.message}`,
      );
      return [];
    }
  }

  /**
   * Resolve keys for tools and mark which ones have keys available
   *
   * @param toolDefs - List of tool definitions
   * @param agentId - The agent ID
   * @param userId - The user ID (optional)
   */
  private async resolveToolKeys(
    toolDefs: ToolDefinition[],
    agentId: string,
    userId?: string,
  ) {
    const keyed: ToolDefinition[] = [];
    for (const toolDef of toolDefs) {
      if (!toolDef.requiresKey || !toolDef.toolId) toolDef.hasKey = false;
      else keyed.push(toolDef);
    }

    // Look keys up a few at a time rather than one after another, without
    // taking over the shared database pool.
    for (let start = 0; start < keyed.length; start += KEY_LOOKUP_CONCURRENCY) {
      await Promise.all(
        keyed.slice(start, start + KEY_LOOKUP_CONCURRENCY).map(async (toolDef) => {
          try {
            // Try to resolve key (agent-specific → user-specific → global)
            const key = await this.toolKey.resolveKeyForTool(
              toolDef.toolId!,
              agentId,
              userId,
            );

            toolDef.hasKey = !!key;
          } catch (error: any) {
            this.logger.warn(
              `Failed to resolve key for tool ${toolDef.toolId}: ${error.message}`,
            );
            toolDef.hasKey = false;
          }
        }),
      );
    }
  }

  /**
   * Get a specific tool definition by name
   *
   * @param toolName - The tool name
   * @param agentId - The agent ID
   * @param userId - The user ID (optional)
   * @returns Tool definition or null
   */
  async getToolByName(
    toolName: string,
    agentId: string,
    userId?: string,
  ): Promise<ToolDefinition | null> {
    try {
      // Look up in tool table
      const tool = await this.db.query.tool.findFirst({
        where: (t: any) => eq(t.name, toolName),
      });

      if (!tool) {
        return null;
      }

      // Check access
      const canExecute = await this.toolAccess.canExecuteTool(
        tool.toolId,
        agentId,
        'agent',
      );

      if (!canExecute) {
        return null;
      }

      // Build tool definition
      const toolDef: ToolDefinition = {
        type: 'function' as const,
        function: {
          name: tool.name,
          description: tool.description || tool.schema.function?.description || '',
          parameters:
            tool.schema.function?.parameters ||
            ({ type: 'object', properties: {} } as any),
        },
        endpoint: `http://localhost:${process.env.PORT}/v1/agents/tools`,
        toolId: tool.toolId,
        category: tool.category || 'dynamic',
        requiresKey:
          tool.apiSpec?.authType &&
          tool.apiSpec.authType !== 'none' &&
          !!tool.apiSpec.authKeyName,
      };

      // Resolve key
      if (toolDef.requiresKey && toolDef.toolId) {
        const key = await this.toolKey.resolveKeyForTool(
          toolDef.toolId,
          agentId,
          userId,
        );
        toolDef.hasKey = !!key;
      }

      return toolDef;
    } catch (error: any) {
      this.logger.error(
        `Failed to get tool by name ${toolName}: ${error.message}`,
      );
      return null;
    }
  }

  /**
   * Get tool metadata including access and key status
   *
   * @param toolId - The tool ID
   * @param agentId - The agent ID
   * @param userId - The user ID (optional)
   * @returns Tool metadata
   */
  async getToolMetadata(toolId: string, agentId: string, userId?: string) {
    const tool = await this.db.query.tool.findFirst({
      where: (t: any) => eq(t.toolId, toolId),
    });

    if (!tool) {
      return null;
    }

    // Check access
    const accessCheck = await this.toolAccess.checkAgentToolAccess(
      toolId,
      agentId,
      userId,
    );

    // Check key availability if required
    let hasKey = false;
    if (accessCheck.requiresKey) {
      const key = await this.toolKey.resolveKeyForTool(toolId, agentId, userId);
      hasKey = !!key;
    }

    return {
      ...tool,
      ...accessCheck,
      hasKey,
    };
  }

  /**
   * Filter tool definitions to only include those with available keys
   * Useful when an agent should only see tools they can actually use
   *
   * @param toolDefs - List of tool definitions
   * @returns Filtered list with only usable tools
   */
  filterUsableTools(toolDefs: ToolDefinition[]): ToolDefinition[] {
    return toolDefs.filter((tool) => {
      // Include tools that don't require keys
      if (!tool.requiresKey) {
        return true;
      }

      // Only include tools with keys available
      return tool.hasKey;
    });
  }
}
