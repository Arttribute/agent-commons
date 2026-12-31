import { signedAction } from '~/mcp/provider-actions';
import { selectRecallMeeting } from '~/mcp/meeting-tools';
import { reservedHiggsfield } from '~/mcp/higgsfield';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '~/modules/database';
import { EncryptionService } from '~/modules/encryption';
import { networks, socialDraft, type Network } from '~/oauth/social-profile';
import { meetingName, reservedMeetingName } from '~/mcp/meeting-tools';
import { calendarStart, meetingPreferences } from '~/mcp/meeting-preferences';
import { validateInvitation } from '~/mcp/meeting-presence';
import { assetPermissions, meetingAssets } from '~/mcp/meeting-library';
import { meetingAvatar } from '~/mcp/meeting-camera';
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
    if (connection?.status !== 'active' || !hasToolScopes(connection.scopes, spec.oauthScopes, connection.disabledScopes)) {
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

  private async savedPreferences(ownerId: string, agentId: string) {
    const [row] = await this.db.execute<{ settings: unknown }>(sql`
      select settings from meeting_preference where owner_id = ${ownerId} and agent_id = ${agentId}`);
    return row ? meetingPreferences(row.settings) : undefined;
  }

  meetingAssetAccess(ownerId: string, itemId: string, input?: unknown) {
    return assetPermissions(this.db, ownerId, itemId, input);
  }

  async meetingLibrary(ownerId: string, agentId: string) {
    await this.checkAgentOwner(agentId, ownerId);
    return { assets: (await meetingAssets(this.db, ownerId, agentId)).map(({ version, ...asset }) => asset) };
  }

  async meetingSettings(ownerId: string, agentId: string) {
    const agent = await this.checkAgentOwner(agentId, ownerId);
    return {
      meeting: { provider: 'recall', freeLimitMinutes: await this.mcp.meetingLimit(ownerId), presence: true, motion: true, library: true, botName: meetingName(agent.name), avatar: meetingAvatar(agent.avatar), agentId },
      preferences: (await this.savedPreferences(ownerId, agentId)) ?? null,
      connections: await this.mcp.meetingConnections(ownerId, agentId),
    };
  }

  async saveMeetingSettings(ownerId: string, agentId: string, input: unknown) {
    await this.checkAgentOwner(agentId, ownerId);
    if (input && typeof input === 'object' && Object.keys(input).length === 1 && (input as { reset?: unknown }).reset === true) {
      await this.db.execute(sql`delete from meeting_preference where owner_id = ${ownerId} and agent_id = ${agentId}`);
      return { preferences: null };
    }
    const preferences = meetingPreferences(input);
    await this.db.execute(sql`insert into meeting_preference (owner_id, agent_id, settings)
      values (${ownerId}, ${agentId}, ${JSON.stringify(preferences)}::jsonb)
      on conflict (agent_id, owner_id) do update set settings = excluded.settings, updated_at = now()`);
    return { preferences };
  }

  // Only an owner-approved event created here can include a scheduled invite.
  // Do not inspect third-party calendars, infer a link or forward a Google result.
  private async calendarInvite(ownerId: string, agentId: string, start: unknown) {
    const joinAt = calendarStart(start);
    if (!joinAt) return;
    const preferences = await this.savedPreferences(ownerId, agentId);
    if (!preferences?.inviteOnCreate) return;
    const tools = await this.mcp.getToolsByOwner({ ownerType: 'agent', ownerId: agentId });
    const joins = tools.filter(t => t.toolName === 'agc_recall_join' && t.approvalMode === 'request');
    if (joins.length !== 1) return;
    const { serverId, mcpToolId: actionId } = joins[0];
    const preview = await this.mcp.meetingPreview(serverId, agentId, ownerId, 'agc_recall_join', {});
    if (preview.meeting?.provider !== 'recall') return;
    return { serverId, actionId, joinAt, meeting: { ...preview.meeting, preferences } };
  }

  async proposeInvitation(ownerId: string, agentId: string) {
    await this.checkAgentOwner(agentId, ownerId);
    const tools = await this.mcp.getToolsByOwner({ ownerType: 'agent', ownerId: agentId });
    const joins = tools.filter(t => t.toolName === 'agc_recall_join' && t.approvalMode === 'request');
    if (joins.length !== 1) throw new ForbiddenException('Choose one meeting connection with Join set to Request.');
    return this.proposeMcp(ownerId, agentId, joins[0], {});
  }

  proposeMeeting(ownerId: string, agentId: string, actionId: string, args: Record<string, unknown>) {
    return this.proposePrivate(ownerId, agentId, actionId, args, reservedMeetingName);
  }

  proposeAccountRead(ownerId: string, agentId: string, actionId: string, args: Record<string, unknown>) {
    return this.proposePrivate(ownerId, agentId, actionId, args, signedAction);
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
      columns: { ownerUserId: true, owner: true, name: true, avatar: true },
    });
    if (!agent || (agent.ownerUserId || agent.owner) !== ownerId) throw new ForbiddenException();
    return agent;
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
    const calendar = !row.mcp_tool_id && stored.name === 'google_calendar_create_event';
    if (meeting !== undefined && !calendar && (!row.mcp_tool_id || !reservedMeetingName(stored.name))) {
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
        if (selectRecallMeeting(name) && (select || args.meetingId === undefined)) {
          const { targets, more } = await this.mcp.meetingChoices(serverId, agentId, ownerId, name, id);
          const { meetingId, ...fields } = args;
          const eligible = targets.filter(t => meetingId === undefined || t.id === meetingId);
          if (select) {
            const choices = eligible.map(({ id: _private, ...option }) => option);
            return { id, ...preview, args: fields, expiresAt: row.expires_at, meetingChoice: {
              choices, kind: name === 'agc_recall_cancel' ? 'scheduled' : name === 'agc_recall_transcript' ? 'past' : 'live',
              automatic: choices.length === 1 && (!more || meetingId !== undefined), fixed: meetingId !== undefined,
            } };
          }
          // Do not guess again when the set of calls changes while the owner is reviewing.
          if (!meeting || typeof meeting !== 'object' || Array.isArray(meeting)) throw new BadRequestException('Choose a meeting first.');
          const { choice, ...details } = meeting as Record<string, unknown>;
          const chosen = eligible.find(t => t.key === choice);
          if (!chosen) throw new BadRequestException('Meeting unavailable. Review again.');
          args.meetingId = chosen.id;
          meeting = Object.keys(details).length ? details : undefined;
        }
        if (select) {
          const preferences = preview.meeting?.provider === 'recall' ? await this.savedPreferences(ownerId, agentId) : undefined;
          return { id, ...preview, args, expiresAt: row.expires_at,
            ...(preferences && { meeting: { ...preview.meeting, preferences } }) };
        }
        if (!preview.meeting && !preview.meetingShare && meeting !== undefined) throw new BadRequestException('This action does not accept a meeting link.');
        const result = await this.mcp.invokeTool({
          serverId, toolName: name, args, actionId: row.mcp_tool_id, mode: 'request', ownerId, meeting,
        });
        return { status: 'completed', result };
      }
      if (select) {
        const origin = await this.mcp.reviewDestination(serverId, agentId);
        const label = signedAction(name) ? name.replace(/^ac_private_[a-z]+_/, '').replaceAll('_', ' ').replace(/^./, (s: string) => s.toUpperCase()) : name;
        return { id, title: stored.social ? 'Publish a public post' : label,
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
        !hasToolScopes(connection.scopes, tool.apiSpec.oauthScopes, connection.disabledScopes)) {
      throw new ForbiddenException('The connected account or its permissions changed.');
    }
    const plan = calendar && tool.apiSpec.oauthProviderKey === 'google_workspace' && (select || meeting !== undefined)
      ? await this.calendarInvite(ownerId, assignment.agentId, args.startDateTime) : undefined;
    if (select) {
      return {
        ...(plan && { meeting: plan.meeting, calendarInvite: { actionId: plan.actionId, joinAt: plan.joinAt } }),
        id, title: tool.displayName || name, account: connection.providerUserEmail || connection.providerUserName,
        args, expiresAt: row.expires_at,
      };
    }
    let invite: Record<string, unknown> | undefined;
    if (meeting !== undefined) {
      if (!plan || !meeting || typeof meeting !== 'object') throw new BadRequestException('Review the meeting again.');
      const { actionId, ...details } = meeting as Record<string, unknown>;
      if (actionId !== plan.actionId || details.joinAt !== plan.joinAt || details.botName !== plan.meeting.botName) {
        throw new BadRequestException('The invitation or meeting time changed.');
      }
      validateInvitation(plan.meeting, details);
      invite = details;
    }
    const result = await this.invocation.invokeDynamicTool(tool.apiSpec, args, {
      sessionInitiator: ownerId, expectedConnectionId: row.connection_id, approved: true, privateReview: true,
    });
    if (invite && plan) {
      // The event is committed. Never retry either operation if admission is uncertain.
      try {
        const receipt = await this.mcp.invokeTool({
          serverId: plan.serverId, actionId: plan.actionId, toolName: 'agc_recall_join', args: {},
          mode: 'request', ownerId, meeting: invite,
        });
        return { status: 'completed', calendarInvite: 'scheduled', result: receipt };
      } catch {
        return { status: 'completed', calendarInvite: 'unconfirmed' };
      }
    }
    return { status: 'completed', result: needsReview(tool.apiSpec) ? undefined : result };
  }
}
