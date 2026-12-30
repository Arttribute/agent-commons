import { channelClient } from './channel-webhook';
import type { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { safeFetch } from '~/utils/safe-fetch';
import { Injectable, Logger, BadRequestException, OnModuleDestroy } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { McpServerService } from './mcp-server.service';
import { cloudMcpUrl, requireCloudMcpTransport } from './mcp-cloud-transport';
import { InferSelectModel } from 'drizzle-orm';
import * as schema from '#/models/schema';

type AnyTransport = SSEClientTransport | StreamableHTTPClientTransport | InMemoryTransport;

interface McpConnection {
  client: Client;
  transport: AnyTransport;
  serverId: string;
  connectionType: string;
  connectedAt: Date;
  lastUsedAt: Date;
}

/**
 * Manages a pool of MCP client connections.
 *
 * Supported transports:
 *   sse            — legacy SSE transport (MCP pre-2025-03-26 spec)
 *   http / streamable-http — StreamableHTTP (MCP 2025-03-26 spec, production default)
 */
@Injectable()
export class McpConnectionService implements OnModuleDestroy {
  private readonly logger = new Logger(McpConnectionService.name);
  private readonly pool: Map<string, McpConnection> = new Map();
  private reconnectAttempts: Map<string, number> = new Map();
  private readonly MAX_RECONNECT = 3;
  private readonly RECONNECT_BASE_MS = 2000;
  /** Idle connections are cleaned up after this period (ms). */
  private readonly IDLE_TIMEOUT_MS = 10 * 60_000; // 10 minutes

  constructor(private readonly serverService: McpServerService) {
    // Periodically evict idle connections
    setInterval(() => this.evictIdle(), 5 * 60_000).unref();
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * Connect to an MCP server and return a ready Client.
   * Idempotent — returns an existing connection if one is alive.
   */
  async connect(server: InferSelectModel<typeof schema.mcpServer>): Promise<Client> {
    if (server.connectionType !== 'channel-webhook') requireCloudMcpTransport(server.connectionType);
    const existing = this.pool.get(server.serverId);
    if (existing) {
      existing.lastUsedAt = new Date();
      this.logger.debug(`Reusing connection to MCP server: ${server.name}`);
      return existing.client;
    }

    this.logger.log(`Connecting to MCP server: ${server.name} (${server.connectionType})`);

    try {
      const { client, transport } = await this.buildConnection(server);
      this.pool.set(server.serverId, {
        client,
        transport,
        serverId: server.serverId,
        connectionType: server.connectionType,
        connectedAt: new Date(),
        lastUsedAt: new Date(),
      });
      this.reconnectAttempts.delete(server.serverId);
      await this.serverService.updateStatus(server.serverId, 'connected');
      this.logger.log(`Connected to MCP server: ${server.name}`);
      return client;
    } catch (error: any) {
      const reason = 'Could not reach the MCP server. Check the HTTPS endpoint and credentials.';
      await this.serverService.updateStatus(server.serverId, 'error', reason);
      throw new BadRequestException(reason);
    }
  }

  /** Get client for a server, connecting lazily on first call. */
  async getConnection(server: InferSelectModel<typeof schema.mcpServer>): Promise<Client> {
    if (server.connectionType !== 'channel-webhook') requireCloudMcpTransport(server.connectionType);
    const existing = this.pool.get(server.serverId);
    if (existing) {
      existing.lastUsedAt = new Date();
      return existing.client;
    }
    return this.connect(server);
  }

  async disconnect(serverId: string): Promise<void> {
    const conn = this.pool.get(serverId);
    this.reconnectAttempts.delete(serverId);
    if (!conn) {
      await this.serverService.updateStatus(serverId, 'disconnected');
      return;
    }
    this.pool.delete(serverId);
    try {
      await conn.client.close();
    } catch (e: any) {
      this.logger.warn(`Error closing MCP client ${serverId}: ${e.message}`);
    }
    this.pool.delete(serverId);
    await this.serverService.updateStatus(serverId, 'disconnected');
    this.logger.log(`Disconnected from MCP server: ${serverId}`);
  }

  async disconnectAll(): Promise<void> {
    const clients = [...this.pool.values()];
    this.pool.clear();
    this.reconnectAttempts.clear();
    await Promise.allSettled(clients.map((conn) => conn.client.close()));
  }

  isConnected(serverId: string): boolean {
    return this.pool.has(serverId);
  }

  getActiveConnections(): string[] {
    return [...this.pool.keys()];
  }

  async onModuleDestroy() {
    await this.disconnectAll();
  }

  // ── Private: transport factory ─────────────────────────────────────────────

  private async buildConnection(
    server: InferSelectModel<typeof schema.mcpServer>,
  ): Promise<{ client: Client; transport: AnyTransport }> {
    const config = this.serverService.transportConfig(server.connectionConfig);
    if (server.connectionType === 'channel-webhook') {
      if (server.ownerType !== 'agent' || server.isPublic) throw new BadRequestException('Private agent required.');
      return channelClient(config);
    }
    const endpoint = cloudMcpUrl(config.url);
    const headers = new Headers(config.headers);
    if (config.apiKey) headers.set('Authorization', `Bearer ${config.apiKey}`);

    // Apply the same network policy to discovery, SSE callbacks and tool calls.
    const guardedFetch = (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin !== endpoint.origin || url.username || url.password) {
        throw new BadRequestException('MCP requests must stay on the configured origin.');
      }
      const merged = new Headers(init?.headers);
      headers.forEach((value, name) => merged.set(name, value));
      return safeFetch(url.href, { ...init, headers: merged, redirect: 'error' });
    };
    const transport = server.connectionType === 'sse'
      ? new SSEClientTransport(endpoint, { fetch: guardedFetch, eventSourceInit: { fetch: guardedFetch } })
      : new StreamableHTTPClientTransport(endpoint, { fetch: guardedFetch });

    const client = new Client(
      { name: 'commons-api', version: '1.0.0' },
      { capabilities: { roots: { listChanged: true } } },
    );

    client.onerror = () => {
      if (this.pool.get(server.serverId)?.client === client) {
        this.handleDisconnect(server.serverId, 'MCP connection closed.').catch(() => undefined);
      }
    };

    await client.connect(transport);
    return { client, transport };
  }

  // ── Private: reconnect + idle eviction ────────────────────────────────────

  private async handleDisconnect(serverId: string, reason: string): Promise<void> {
    this.logger.warn(`MCP server ${serverId} disconnected: ${reason}`);
    this.pool.delete(serverId);
    await this.serverService.updateStatus(serverId, 'error', reason).catch(() => undefined);

    const attempts = this.reconnectAttempts.get(serverId) ?? 0;
    if (attempts >= this.MAX_RECONNECT) {
      this.logger.error(`Max reconnect attempts reached for ${serverId}`);
      this.reconnectAttempts.delete(serverId);
      return;
    }

    this.reconnectAttempts.set(serverId, attempts + 1);
    const delay = this.RECONNECT_BASE_MS * Math.pow(2, attempts);
    this.logger.log(`Reconnecting ${serverId} in ${delay}ms (attempt ${attempts + 1}/${this.MAX_RECONNECT})`);

    setTimeout(async () => {
      try {
        if (!this.reconnectAttempts.has(serverId)) return;
        const record = await this.serverService.record(serverId);
        if (record.status === 'error') await this.connect(record);
      } catch (e: any) {
        this.logger.error(`Reconnect failed for ${serverId}: ${e.message}`);
      }
    }, delay).unref();
  }

  private evictIdle(): void {
    const cutoff = Date.now() - this.IDLE_TIMEOUT_MS;
    for (const [id, conn] of this.pool.entries()) {
      if (conn.lastUsedAt.getTime() < cutoff) {
        this.logger.log(`Evicting idle MCP connection: ${id}`);
        this.pool.delete(id);
        conn.client.close().catch(() => undefined);
      }
    }
  }
}
