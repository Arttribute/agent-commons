import { reservedHiggsfield } from '~/mcp/higgsfield';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '~/modules/database';
import { EncryptionService } from '~/modules/encryption';
import { networks, socialDraft, type Network } from '~/oauth/social-profile';
import { meetingInvite, reservedMeetingName } from '~/mcp/meeting-tools';
import { McpToolDiscoveryService } from '~/mcp/mcp-tool-discovery.service';
import type { McpToolResponseDto } from '~/mcp/dto/mcp.dto';
import { agentApproval, assertWorkspaceActionAvailable, hasToolScopes, isPlatformConnector, needsReview } from '~/oauth/connector-policy';
import { OAuthConnectionService } from '~/oauth/oauth-connection.service';
import { ToolInvocationService } from './tool-invocation.service';
import { ToolService } from './tool.service';

type Review = { name: string; spec: unknown; args: Record<string, unknown> };
type StoredReview = {
  review_id: string;
  connection_id: string;
  assignment_id: string;
  mcp_tool_id?: string;
  payload: ReturnType<EncryptionService['encrypt']>;
  expires_at: Date;
};

/** The model gets only a review ID. Approval always consumes the exact stored
 * action once, including across separate API instances and retries. */
@Injectable()
export class ConnectorReviewService {
  constructor(
    private readonly db: DatabaseService,
    private readonly encryption: EncryptionService,
    private readonly connections: OAuthConnectionService,
    private readonly tools: ToolService,
    private readonly invocation: ToolInvocationService,
    private readonly mcp: McpToolDiscoveryService,
  ) {}

  private cleanup?: NodeJS.Timeout;

  onModuleInit() {
    this.cleanup = setInterval(() => {
      void this.expire().catch(() => console.error('Connector review cleanup failed'));
    }, 60_000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.cleanup);
  }

  async expire() {
    await this.db.execute(sql`delete from connector_review where expires_at <= now()`);
  }

  async propose(ownerId: string, assignmentId: string, tool: Awaited<ReturnType<ToolService['getToolByName']>>,
    args: Record<string, unknown>) {
    const spec = tool.apiSpec;
    if (!isPlatformConnector(tool) || !spec?.oauthProviderKey) throw new ForbiddenException();
    assertWorkspaceActionAvailable(spec.oauthProviderKey, spec.oauthScopes);
    const connection = await this.connections.getConnectionByOwner(ownerId, spec.oauthProviderKey, 'user');
    if (connection?.status !== 'active' || !hasToolScopes(connection.scopes, spec.oauthScopes)) {
      throw new ForbiddenException('Connect the account and grant this permission first.');
    }
    const { confirmed, _commonsConfirmed, _commonsConnectionId, ...inputs } = args;
    const data = JSON.stringify({ name: tool.name, spec, args: inputs });
    if (data.length > 32000) throw new BadRequestException('This action is too large to review.');
    const payload = JSON.stringify(this.encryption.encrypt(data));
    const [row] = await this.db.execute<{ review_id: string }>(sql`
      insert into connector_review (owner_id, connection_id, assignment_id, payload)
      values (${ownerId}, ${connection.connectionId}, ${assignmentId}, ${payload}::jsonb)
      returning review_id`);
    return this.pending(row.review_id);
  }

  proposeMeeting(ownerId: string, agentId: string, actionId: string, args: Record<string, unknown>) {
    return this.proposePrivate(ownerId, agentId, actionId, args, reservedMeetingName);
  }

  proposeHiggsfield(ownerId: string, agentId: string, actionId: string, args: Record<string, unknown>) {
    return this.proposePrivate(ownerId, agentId, actionId, args, reservedHiggsfield);
  }

  private async proposePrivate(ownerId: string, agentId: string, actionId: string, args: Record<string, unknown>, allowed: (name: string) => boolean) {
    await this.checkAgentOwner(agentId, ownerId);
    const actions = await this.mcp.getToolsByOwner({ ownerId: agentId, ownerType: 'agent' });
    const tool = actions.find(t => t.mcpToolId === actionId);
    if (!tool || tool.approvalMode !== 'request' || !allowed(tool.toolName)) {
      throw new ForbiddenException('Choose an available action set to Request.');
    }
    return this.proposeMcp(ownerId, agentId, tool, args);
  }

  async proposeMcp(ownerId: string, agentId: string, tool: McpToolResponseDto, args: Record<string, unknown>) {
    if (reservedHiggsfield(tool.toolName)) {
      if (tool.approvalMode !== 'request') throw new ForbiddenException();
      await this.mcp.higgsfieldPreview(tool.serverId, agentId, ownerId, tool.toolName, args);
    }
    if (reservedMeetingName(tool.toolName)) {
      if (tool.approvalMode !== 'request') throw new ForbiddenException();
      await this.mcp.meetingPreview(tool.serverId, agentId, ownerId, tool.toolName, args);
    }
    const social = (Object.keys(networks) as Network[]).find(p => networks[p].action === tool.toolName);
    if (social) {
      if (!await this.mcp.isSocialAction(tool.serverId, agentId, social)) throw new ForbiddenException();
      socialDraft(social, args);
    }
    const data = JSON.stringify({ social, agentId, serverId: tool.serverId, name: tool.toolName, args, schema: tool.inputSchema, description: tool.description ?? null });
    if (data.length > 32000) throw new BadRequestException('This action is too large to review.');
    const payload = JSON.stringify(this.encryption.encrypt(data));
    const [row] = await this.db.execute<{ review_id: string }>(sql`
      insert into connector_review (owner_id, mcp_tool_id, payload)
      values (${ownerId}, ${tool.mcpToolId}, ${payload}::jsonb)
      returning review_id`);
    return this.pending(row.review_id);
  }

  private pending(id: string) {
    return {
      connectorReviewId: id, requiresConfirmation: true,
      message: 'Waiting for the user to review the action in chat. It has not run. Do not retry it.',
    };
  }

  private async checkAgentOwner(agentId: string, ownerId: string) {
    const agent = await this.db.query.agent.findFirst({
      where: (a) => eq(a.agentId, agentId),
      columns: { ownerUserId: true, owner: true },
    });
    if ((agent?.ownerUserId || agent?.owner) !== ownerId) throw new ForbiddenException();
  }

  async review(ownerId: string, id: string, action: 'preview' | 'approve' | 'reject' | 'estimate', meeting?: unknown, approvedUsd?: unknown) {
    const select = action === 'preview' || action === 'estimate';
    const query = select ? sql`select * from connector_review` : sql`delete from connector_review`;
    const [row] = await this.db.execute<StoredReview>(sql`${query}
      where owner_id = ${ownerId} and review_id = ${id} and expires_at > now()
      ${select ? sql`` : sql`returning *`}`);
    if (!row) throw new NotFoundException('Review expired or already completed.');
    if (action === 'reject') return { status: 'rejected' };

    const { encryptedValue, iv, tag } = row.payload;
    const stored = JSON.parse(this.encryption.decrypt(encryptedValue, iv, tag));
    if ((action === 'estimate' || approvedUsd !== undefined) && (!row.mcp_tool_id || !reservedHiggsfield(stored.name))) {
      throw new BadRequestException('This action does not accept a price.');
    }
    if (meeting !== undefined && (!row.mcp_tool_id || !reservedMeetingName(stored.name))) {
      throw new BadRequestException('This review does not accept a meeting link.');
    }
    if (row.mcp_tool_id) {
      const { agentId, serverId, name, args, schema } = stored;
      await this.checkAgentOwner(agentId, ownerId);
      const actions = await this.mcp.getToolsByOwner({ ownerId: agentId, ownerType: 'agent' });
      const current = actions.find((t) => t.mcpToolId === row.mcp_tool_id);
      if (!current || current.approvalMode !== 'request' || current.serverId !== serverId ||
          current.toolName !== name || ('description' in stored && (current.description ?? null) !== stored.description) ||
          JSON.stringify(current.inputSchema) !== JSON.stringify(schema)) {
        throw new ForbiddenException('This MCP action or its permissions have changed.');
      }
      if (reservedHiggsfield(name)) {
        const preview = await this.mcp.higgsfieldPreview(serverId, agentId, ownerId, name, args, action === 'estimate');
        if (action === 'estimate') return preview;
        if (select) return { id, ...preview, args, expiresAt: row.expires_at };
        const result = await this.mcp.invokeTool({
          serverId, toolName: name, args, actionId: row.mcp_tool_id, mode: 'request', ownerId,
          generation: { reviewId: id, approvedUsd },
        });
        return { status: 'completed', result };
      }
      if (reservedMeetingName(name)) {
        const preview = await this.mcp.meetingPreview(serverId, agentId, ownerId, name, args);
        if (select) return { id, ...preview, args, expiresAt: row.expires_at };
        if (preview.meeting) meetingInvite(meeting);
        else if (meeting !== undefined) throw new BadRequestException('This action does not accept a meeting link.');
        const result = await this.mcp.invokeTool({
          serverId, toolName: name, args, actionId: row.mcp_tool_id, mode: 'request', ownerId, meeting,
        });
        return { status: 'completed', result };
      }
      if (select) {
        const origin = await this.mcp.reviewDestination(serverId, agentId);
        return { id, title: stored.social ? 'Publish a public post' : name,
          account: `${current.serverName} · ${origin}`,
          args: stored.social ? socialDraft(stored.social, args) : args, expiresAt: row.expires_at };
      }
      const result = await this.mcp.invokeTool({
        serverId, toolName: name, args, actionId: row.mcp_tool_id, mode: 'request', ownerId,
      });
      if (result.isError) throw new BadRequestException('The MCP server did not confirm the action.');
      return { status: 'completed', result };
    }
    const { name, args, spec }: Review = stored;
    const tool = await this.tools.getToolByName(name);
    const assignment = await this.db.query.agentTool.findFirst({
      where: (t) => eq(t.id, row.assignment_id),
    });
    if (!assignment?.isEnabled || assignment.toolId !== tool.toolId || !isPlatformConnector(tool) ||
        !tool.apiSpec?.oauthProviderKey || agentApproval(assignment, tool.apiSpec) !== 'request' || JSON.stringify(tool.apiSpec) !== JSON.stringify(spec)) {
      throw new ForbiddenException('This action or its permissions have changed.');
    }
    await this.checkAgentOwner(assignment.agentId, ownerId);
    assertWorkspaceActionAvailable(tool.apiSpec.oauthProviderKey, tool.apiSpec.oauthScopes);
    const connection = await this.connections.getConnectionByOwner(ownerId, tool.apiSpec.oauthProviderKey, 'user');
    if (connection?.status !== 'active' || connection.connectionId !== row.connection_id ||
        !hasToolScopes(connection.scopes, tool.apiSpec.oauthScopes)) {
      throw new ForbiddenException('The connected account or its permissions changed.');
    }
    if (select) {
      return {
        id, title: tool.displayName || name, account: connection.providerUserEmail || connection.providerUserName,
        args, expiresAt: row.expires_at,
      };
    }
    const result = await this.invocation.invokeDynamicTool(tool.apiSpec, args, {
      sessionInitiator: ownerId, expectedConnectionId: row.connection_id, approved: true, privateReview: true,
    });
    return { status: 'completed', result: needsReview(tool.apiSpec) ? undefined : result };
  }
}
