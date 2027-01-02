import { isolatedPartner } from './partner-turn';
import { APPLICATION_MODEL_ACCESS, verifyApplicationModelAccess, type ApplicationModelAccess } from '~/modules/model-provider/application-model-access';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Sse,
  Headers,
  Header,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Inject,
  forwardRef,
  UnauthorizedException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { withBusinessAvatar } from './agent-appearance';
import { AgentService } from './agent.service';
import { HeartbeatService } from './heartbeat.service';
import { PartnerStreamGuard, openedStream } from './partner-stream.guard';
import { RunStreamRegistry } from './run-stream.registry';
import { PinataService } from '~/pinata/pinata.service';
import { TypedBody } from '@nestia/core';
import * as schema from '#/models/schema';
import { InferInsertModel } from 'drizzle-orm';
import { Except } from 'type-fest';
import { Observable } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { omit } from 'lodash';
import { OwnerGuard, OwnerOnly, resolveCallerId } from '~/modules/auth';
import { RuntimeDispatcherService } from './runtime/runtime-dispatcher.service';
import { RuntimeManagementService } from './runtime/runtime-management.service';
import { normalizeRuntimeType } from './runtime/runtime.types';
import { CopilotUiContext } from './copilot-platform-guide';
import { CommonToolService } from '~/tool/tools/common-tool.service';
import type { ProvenanceRunOptions } from '~/provenance';

interface RunBody {
  applicationModelAccess?: ApplicationModelAccess;
  model?: { provider: string; modelId: string };
  agentId: string;
  messages: any[];
  sessionId?: string;
  cliContext?: string;
  uiContext?: CopilotUiContext;
  /** Knowledge Spaces explicitly selected by the user for this turn. */
  knowledgeSpaceIds?: string[];
  knowledgeMode?: "auto" | "selected" | "off";
  /** Project for a new session; existing sessions keep their project. */
  projectId?: string;
  cliTools?: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
  attachments?: Array<{ fileId: string }>;
  computerRequest?: {
    enabled: boolean;
    /** @deprecated Ignored; each agent has one assigned computer. */
    computerIds?: string[];
    /** @deprecated Ignored; assigned computers are always persistent. */
    lifecycle?: 'persistent' | 'ephemeral';
  };
  /** User-selected thinking depth for this turn (none|minimal|low|medium|high|xhigh). */
  reasoningEffort?: string;
  /** Privacy and anchoring policy for this run. Metadata-only is the default. */
  provenance?: ProvenanceRunOptions;
}

/** An agent as its owner sees it: whether it has its own key, never the key. */
const shown = <T extends { wallet?: unknown; modelApiKey?: string | null; avatar?: string | null; instructions?: string | null }>(agent: T) => ({
  ...omit(withBusinessAvatar(agent), ['wallet', 'modelApiKey']),
  hasModelApiKey: Boolean(agent.modelApiKey),
});

@Controller({ version: '1', path: 'agents' })
export class AgentController {
  constructor(
    private readonly agent: AgentService,
    private readonly heartbeat: HeartbeatService,
    private readonly runStreams: RunStreamRegistry,
    private readonly pinata: PinataService,
    private readonly runtimeDispatcher: RuntimeDispatcherService,
    private readonly runtimes: RuntimeManagementService,
    @Inject(forwardRef(() => CommonToolService))
    private readonly commonTools: CommonToolService,
  ) {}

  @Post()
  async createAgent(
    @TypedBody()
    body: Except<
      InferInsertModel<typeof schema.agent>,
      'agentId' | 'createdAt'
    > & { commonsOwned?: boolean; metadata?: Record<string, unknown> },
    @Req() req: any,
  ) {
    const principal = req.principal as
      | {
          principalId: string;
          principalType: 'user' | 'agent';
          workspaceId?: string | null;
        }
      | undefined;
    const ownedBody =
      principal?.principalType === 'user'
        ? {
            ...body,
            ownerUserId: principal.principalId,
            workspaceId: principal.workspaceId ?? body.workspaceId,
          }
        : body;
    let agent = await this.agent.createAgent({
      value: ownedBody as InferInsertModel<typeof schema.agent>,
      commonsOwned: body.commonsOwned,
    });
    if (normalizeRuntimeType(agent.runtimeType) !== 'native') {
      await this.runtimes
        .ensureConfigured(agent.agentId, true)
        .catch(() => undefined);
      agent = await this.agent.getAgent({ agentId: agent.agentId });
    }
    return { data: shown(agent) };
  }

  @Post('run')
  async runAgentOnce(
    @Body() body: RunBody & { initiator?: string; initiatorId?: string },
    @Headers('x-initiator') initiatorHeader: string,
    @Req() req: any,
  ) {
    if (isolatedPartner(req.principal)) {
      return this.agent.runPartnerTurn(req.principal, body);
    }
    const principal = req.principal as
      | {
          principalId: string;
          principalType: 'user' | 'agent' | 'service';
          workspaceId?: string | null;
        }
      | undefined;
    const initiator =
      principal?.principalType === 'user'
        ? principal.principalId
        : initiatorHeader || body.initiator || body.initiatorId || '';
    // collect only the final message; use lastValueFrom
    const { lastValueFrom } = await import('rxjs');
    return lastValueFrom(
      this.runtimeDispatcher
        .runAgent({
          ...body,
          [APPLICATION_MODEL_ACCESS]: verifyApplicationModelAccess(req.principal, body.applicationModelAccess, initiator),
          initiator,
          ...(principal?.principalType === 'user'
            ? { workspaceId: principal.workspaceId ?? undefined }
            : {}),
        })
        .pipe(
          // The final emission from runAgent will contain the full data
          filter((chunk) => chunk.type === 'final'),
          map((chunk) => chunk.payload),
        ),
    );
  }

  @Post('run/stream')
  @Sse('run/stream')
  @UseGuards(PartnerStreamGuard)
  @Header('X-Accel-Buffering', 'no')
  @Header('Cache-Control', 'no-cache, no-transform')
  async runAgentStream(
    @Body() body: RunBody & { initiator?: string; initiatorId?: string },
    @Headers('x-initiator') initiatorHeader: string,
    @Req() req: any,
  ) {
    const opened = openedStream(req);
    if (opened) return opened;
    // Accept initiator from header (SDK / proxied web requests) or body (direct callers).
    const principal = req.principal as
      | {
          principalId: string;
          principalType: 'user' | 'agent' | 'service';
          workspaceId?: string | null;
        }
      | undefined;
    const initiator =
      principal?.principalType === 'user'
        ? principal.principalId
        : initiatorHeader || body.initiator || body.initiatorId || '';
    // Route the run through the registry so its lifetime is decoupled from
    // this SSE connection: proxies (Vercel, Cloud Run) cap connection duration
    // well below how long a run can take, and clients re-attach via
    // POST /v1/agents/runs/:runId/stream using the runId from `run_started`.
    const runId = uuidv4();
    const latestUserContent = body.messages?.findLast((message) => message.role === 'user')?.content;
    const source = this.runtimeDispatcher.runAgent({
          ...body,
          [APPLICATION_MODEL_ACCESS]: verifyApplicationModelAccess(req.principal, body.applicationModelAccess, initiator),
          stream: true,
          initiator,
          consumeSteers: () => this.runStreams.takeSteersShared(runId),
          closeSteering: () => this.runStreams.closeSteeringShared(runId),
          openSteering: () => this.runStreams.openSteeringShared(runId),
          ...(principal?.principalType === 'user'
            ? { workspaceId: principal.workspaceId ?? undefined }
            : {}),
        });
    const stream$ = initiator
      ? await this.runStreams.startPersisted(runId, source, {
          agentId: body.agentId,
          initiator,
          sessionId: body.sessionId,
          steeringReady: false,
          prompt: typeof latestUserContent === 'string'
            ? latestUserContent.slice(0, 8_000)
            : undefined,
        })
      : this.runStreams.start(runId, source);
    return stream$.pipe(map((data) => ({ data })));
  }

  /**
   * The caller's recent streamed runs, used for the working indicators on
   * agent avatars. Live work remains on its worker; replay and status are
   * available through the shared run store during the recovery window.
   */
  @Get('runs/active')
  async listActiveRuns(
    @Headers('x-initiator') initiatorHeader: string,
    @Req() req: any,
  ) {
    const principal = req.principal as
      | { principalId: string; principalType: 'user' | 'agent' | 'service' }
      | undefined;
    const initiator =
      principal?.principalType === 'user'
        ? principal.principalId
        : initiatorHeader || (req.headers['x-owner-id'] as string) || '';
    return { data: initiator ? await this.runStreams.listForInitiatorShared(initiator) : [] };
  }

  /**
   * Re-attach to an in-flight (or recently finished) streaming run. Replays
   * buffered events with seq > body.after, then continues live to completion.
   */
  @Post('runs/:runId/stream')
  @Sse('runs/:runId/stream')
  @Header('X-Accel-Buffering', 'no')
  @Header('Cache-Control', 'no-cache, no-transform')
  async resumeAgentRunStream(
    @Param('runId') runId: string,
    @Body() body: { after?: number },
    @Headers('x-initiator') initiatorHeader: string,
    @Req() req: any,
  ) {
    const initiator = req.principal?.principalType === 'user' ? req.principal.principalId : initiatorHeader;
    if (!initiator) throw new NotFoundException('Agent run not found');
    const stream$ = await this.runStreams.attachShared(runId, Number(body?.after) || 0, initiator);
    if (!stream$) {
      throw new NotFoundException(
        `Run "${runId}" is not resumable (unknown or expired).`,
      );
    }
    return stream$.pipe(map((data) => ({ data })));
  }

  @Post('runs/:runId/steer')
  async steerAgentRun(
    @Param('runId') runId: string,
    @Body() body: { prompt?: string },
    @Headers('x-initiator') initiatorHeader: string,
    @Req() req: any,
  ) {
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 8_000) throw new BadRequestException('A prompt up to 8,000 characters is required');
    const initiator = req.principal?.principalType === 'user' ? req.principal.principalId : initiatorHeader;
    if (!initiator || !(await this.runStreams.enqueueSteerShared(runId, initiator, prompt))) throw new NotFoundException('This agent run is no longer accepting prompts');
    return { data: { accepted: true } };
  }

  /**
   * CLI posts the result of a local tool execution back here so the waiting
   * LangGraph tool node can complete and the agent run can continue.
   */
  @Post('cli-tool-result')
  async submitCliToolResult(@Body() body: { requestId: string; result: string }) {
    const resolved = await this.agent.resolveCliToolRequest(
      body.requestId,
      body.result,
    );
    if (!resolved)
      throw new BadRequestException(
        `No pending CLI tool request with id "${body.requestId}"`,
      );
    return { ok: true };
  }

  @Post(':agentId/trigger')
  async triggerAgent(@Param('agentId') agentId: string) {
    this.agent.triggerAgent({ agentId });
    return {
      message:
        'Agent trigger sent. Make sure you have enabled agent autonomy for the trigger to work',
    };
  }

  // ──────────────── AUTONOMY / HEARTBEAT ────────────────

  /**
   * GET /v1/agents/:agentId/autonomy
   * Returns live heartbeat status for an agent.
   */
  @Get(':agentId/autonomy')
  async getAutonomy(@Param('agentId') agentId: string) {
    const status = await this.heartbeat.status(agentId);
    return { data: status };
  }

  /**
   * PUT /v1/agents/:agentId/autonomy
   * Enable or disable the heartbeat, and optionally update the interval.
   *
   * Body: { enabled: boolean, intervalSec?: number }
   */
  private chatOwner(req: any) {
    const caller = resolveCallerId(req);
    if (!caller || (req.principal && !['user', 'service'].includes(req.principal.principalType)))
      throw new UnauthorizedException('Sign in to manage your chat.');
    return caller;
  }

  private chatWorkspace(req: any) {
    // The first-party service proxy obtains this from the signed session.
    // Direct browser credentials can only use their own workspace claim.
    const workspace = req.principal?.principalType === 'service'
      ? req.query?.workspaceId : req.principal?.workspaceId;
    return typeof workspace === 'string' && workspace.length <= 150 ? workspace : undefined;
  }

  @Get(':agentId/chat-sources')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  getChatSources(@Param('agentId') id: string, @Req() req: any) {
    return this.agent.chatSources(id, this.chatOwner(req), undefined, this.chatWorkspace(req));
  }

  @Put(':agentId/chat-sources')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  setChatSources(@Param('agentId') id: string, @Req() req: any, @Body() body: unknown) {
    return this.agent.chatSources(id, this.chatOwner(req), body ?? null, this.chatWorkspace(req));
  }

  @Post(':agentId/screen-receipt')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  screenReceipt(@Param('agentId') id: string, @Req() req: any, @Body() body: unknown) {
    return this.agent.screenReceipt(id, this.chatOwner(req), body);
  }

  @Put(':agentId/autonomy')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  async setAutonomy(
    @Param('agentId') agentId: string,
    @Body() body: { enabled: boolean; intervalSec?: number },
  ) {
    if (body.enabled) {
      await this.heartbeat.enable(agentId, body.intervalSec ?? 300);
    } else {
      await this.heartbeat.disable(agentId);
    }
    const status = await this.heartbeat.status(agentId);
    return { data: status };
  }

  /**
   * POST /v1/agents/:agentId/autonomy/trigger
   * Fire a single heartbeat beat immediately (for testing / manual wake-up).
   */
  @Post(':agentId/autonomy/trigger')
  async triggerHeartbeat(@Param('agentId') agentId: string) {
    await this.heartbeat.triggerNow(agentId);
    return { message: 'Heartbeat triggered' };
  }

  @Get(':agentId')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  async getAgent(@Param('agentId') agentId: string) {
    const agent = await this.agent.getAgent({ agentId });
    if (!agent) {
      throw new BadRequestException('Agent not found');
    }
    return { data: shown(agent) };
  }

  @Get()
  async getAgents(@Query('owner') owner: string | undefined, @Req() req: any) {
    const principal = req.principal as
      | {
          principalId: string;
          principalType: 'user' | 'agent';
          workspaceId?: string | null;
        }
      | undefined;
    const agents =
      principal?.principalType === 'user'
        ? await this.agent.getAgentsForPrincipal(
            principal.principalId,
            principal.workspaceId,
          )
        : owner
          ? await this.agent.getAgentsByOwner(owner)
          : await this.agent.getAgents();
    return { data: agents.map((a) => omit(withBusinessAvatar(a), ['wallet', 'modelApiKey'])) };
  }

  /**
   * PUT /v1/agents/:agentId
   * Update an agent's data in the DB
   */
  @Put(':agentId')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent' })
  async updateAgent(@Param('agentId') agentId: string, @Body() body: any) {
    const updated = await this.agent.updateAgent(agentId, body);
    if (!updated) {
      throw new BadRequestException('Unable to update agent');
    }
    return { data: shown(updated) };
  }

  /**
   * Direct image generation for first-party authoring surfaces.
   *
   * This intentionally bypasses an LLM tool-selection turn: the caller has
   * already made the image-generation decision. Ownership, usage
   * authorization, billing, and durable file persistence remain centralized
   * in CommonToolService.
   */
  @Post(':agentId/assets/images')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  async generateAgentImage(
    @Param('agentId') agentId: string,
    @Body()
    body: {
      prompt: string;
      n?: number;
      size?: '1024x1024' | '1024x1536' | '1536x1024' | 'auto';
      quality?: 'low' | 'medium' | 'high' | 'auto';
      sessionId?: string;
      operationId?: string;
    },
  ) {
    const prompt = body.prompt?.trim();
    if (!prompt || prompt.length > 8000) {
      throw new BadRequestException(
        'Image prompt must be between 1 and 8,000 characters.',
      );
    }
    const data = await this.commonTools.generateImage(
      {
        prompt,
        n: body.n,
        size: body.size,
        quality: body.quality,
        agentId,
        sessionId: body.sessionId,
      },
      {
        agentId,
        sessionId: body.sessionId,
        toolCallId: body.operationId?.trim().slice(0, 200),
      },
    );
    return { data };
  }

  // Upload a new profile image for the agent (stored on IPFS via Pinata) and
  // persist the resulting public gateway URL on the agent's `avatar` field.
  @Post(':agentId/avatar')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async uploadAgentAvatar(
    @Param('agentId') agentId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('No image file was uploaded');
    }
    if (!file.mimetype?.startsWith('image/')) {
      throw new BadRequestException('Profile image must be an image file');
    }

    const result = await this.pinata.uploadFile(
      file.buffer,
      file.originalname || 'agent-avatar',
      file.mimetype,
    );
    const cid = result?.IpfsHash;
    if (!cid) {
      throw new BadRequestException('Failed to upload profile image');
    }

    const url = `https://${
      process.env.GATEWAY_URL ?? 'gateway.pinata.cloud'
    }/ipfs/${cid}`;
    const updated = await this.agent.updateAgent(agentId, { avatar: url });
    if (!updated) {
      throw new BadRequestException('Unable to update agent profile image');
    }
    return { data: shown(updated) };
  }

  //get agent session full chat by sessionId
  @Get('sessions/:sessionId/chat')
  async getAgentSessionFullChat(
    @Param('sessionId') sessionId: string,
    @Req() req: any,
  ) {
    const callerId = resolveCallerId(req);
    if (!callerId) throw new UnauthorizedException('A signed-in caller is required');
    const chat = await this.agent.getAgentChatSession(sessionId, callerId);
    if (!chat) {
      throw new BadRequestException('Unable to get chat');
    }
    return { data: chat };
  }

  // ──────────────── AGENT KNOWLEDGEBASE ────────────────
  @Get(':agentId/knowledgebase')
  async getAgentKnowledgebase(@Param('agentId') agentId: string) {
    const kb = await this.agent.getAgentKnowledgebase(agentId);
    return { data: kb };
  }
  @Put(':agentId/knowledgebase')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent' })
  async updateAgentKnowledgebase(
    @Param('agentId') agentId: string,
    @Body() body: { knowledgebase: any[] },
  ) {
    const kb = await this.agent.updateAgentKnowledgebase(
      agentId,
      body.knowledgebase,
    );
    return { data: kb };
  }

  // ──────────────── AGENT PREFERRED CONNECTIONS ────────────────
  @Get(':agentId/preferred-connections')
  async getPreferredConnections(@Param('agentId') agentId: string) {
    const connections = await this.agent.getPreferredConnections(agentId);
    return { data: connections };
  }
  @Post(':agentId/preferred-connections')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent' })
  async addPreferredConnection(
    @Param('agentId') agentId: string,
    @Body() body: { preferredAgentId: string; usageComments?: string },
  ) {
    const conn = await this.agent.addPreferredConnection(
      agentId,
      body.preferredAgentId,
      body.usageComments,
    );
    return { data: conn };
  }
  @Delete('preferred-connections/:id')
  async removePreferredConnection(@Param('id') id: string) {
    await this.agent.removePreferredConnection(id);
    return { success: true };
  }

  // ──────────────── AGENT TOOLS ────────────────
  @Get(':agentId/tools')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', personalTools: true })
  async getAgentTools(@Param('agentId') agentId: string) {
    const tools = await this.agent.getAgentTools(agentId);
    return { data: tools };
  }
  @Post(':agentId/tools')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', personalTools: true })
  async addAgentTool(
    @Param('agentId') agentId: string,
    @Body() body: { toolId: string; usageComments?: string; approvalMode?: string },
  ) {
    const tool = await this.agent.addAgentTool(
      agentId,
      body.toolId,
      body.usageComments,
      body.approvalMode,
    );
    return { data: tool };
  }
  @Patch('tools/:id')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agentTool', idParam: 'id' })
  async updateAgentTool(
    @Param('id') id: string,
    @Body()
    body: {
      usageComments?: string;
      isEnabled?: boolean;
      approvalMode?: string;
      config?: Record<string, any>;
    },
  ) {
    const tool = await this.agent.updateAgentTool(id, body);
    return { data: tool };
  }
  @Delete('tools/:id')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agentTool', idParam: 'id' })
  async removeAgentTool(@Param('id') id: string) {
    await this.agent.removeAgentTool(id);
    return { success: true };
  }

  // ──────────────── TTS VOICES ────────────────
  /**
   * GET /v1/agents/tts/voices?provider=openai|elevenlabs&q=search
   * Returns a list of voices from the selected TTS provider.
   */
  @Get('tts/voices')
  async listVoices(
    @Query('provider') provider: 'openai' | 'elevenlabs' = 'openai',
    @Query('q') q?: string,
  ) {
    const data = await this.agent.getTtsVoices({ provider, q });
    return { data };
  }
}
