import { applicationAllowsModel, type ApplicationModelAccess } from '~/modules/model-provider/application-model-access';
import { HttpException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { getTableColumns, InferInsertModel } from 'drizzle-orm';
import { chargedCredits } from './charged-credits';
import { and, desc, eq, gte, lte, sql, sum } from 'drizzle-orm';
import * as schema from '#/models/schema';
import { DatabaseService } from '~/modules/database/database.service';
import { CreditService } from '~/credit';
import { PeopleCredits } from '~/credit/people-credits.service';
import { isBalance, paysByUse, sameOwner } from '~/credit/project-billing';
import { DeveloperBillingService } from '~/billing/developer-billing.service';
import { EntitlementsService } from '~/billing/entitlements.service';
import { CREDIT_FUNDED_DEFAULT_MODELS, getModelInfo, HOSTED_FREE_MAX_ESTIMATED_TOKENS } from '~/modules/model-provider/model-registry';

type InsertUsageEvent = InferInsertModel<typeof schema.usageEvent>;
type Balance = { account: string; margin: number };
/** Runs at once for an account that pays by use, when no app limit applies. */
const TEAM_RUNS = 20;

@Injectable()
export class UsageService {
  /** Who pays for each run in progress here. Undefined means plan credits. */
  private readonly runs = new Map<string, Balance | undefined>();

  constructor(
    private db: DatabaseService,
    private credits: CreditService,
    private entitlements: EntitlementsService,
    @Optional() private developer?: DeveloperBillingService,
    @Optional() private people?: PeopleCredits,
  ) {}

  /**
   * Work an app asks for, and everything a team does, is paid from the owner's
   * developer balance once they have one. The rest uses plan credits.
   */
  private async balanceFor(principalId: string): Promise<Balance | undefined> {
    return paysByUse(principalId) ? this.developer?.payer(principalId) : undefined;
  }

  /** The same for a run that has started, on whichever worker it is settled. */
  private async balanceOfHold(reservationId: string): Promise<Balance | undefined> {
    if (this.runs.has(reservationId)) return this.runs.get(reservationId);
    const holder = this.developer && (await this.credits.holderOf(reservationId));
    return holder && isBalance(holder) ? this.developer!.payer(sameOwner(holder)) : undefined;
  }

  /** In the account's own units: credits, or ten-thousandths of a dollar. */
  private amount(costUsd: number, balance?: Balance) {
    return balance ? this.developer!.units(costUsd, balance.margin) : this.credits.creditsForUsd(costUsd);
  }

  /** Tells an empty balance apart from used-up credits, and tops it up if asked to. */
  private async from<T>(balance: Balance | undefined, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const code = error instanceof HttpException ? (error.getResponse() as { code?: string })?.code : undefined;
      if (!balance || code !== 'insufficient_credits') throw error;
      this.toppedUp(balance);
      throw new HttpException(
        { code: 'insufficient_balance', message: 'Your developer balance is empty. Add money at agentcommons.io/developers.' },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
  }

  /** Quick unless automatic top-up is on, and then it reads the balance itself. */
  private toppedUp(balance: Balance) {
    void this.developer?.spent(sameOwner(balance.account), 0).catch(() => undefined);
  }

  /** Record a single LLM-call usage event. */
  async record(
    event: Omit<InsertUsageEvent, 'eventId' | 'createdAt'> & {
      creditReservationId?: string;
    },
  ) {
    const { creditReservationId, ...usageEvent } = event;
    const [row] = await this.db
      .insert(schema.usageEvent)
      .values(usageEvent)
      .returning();
    await this.debitCreditsForUsage(row, creditReservationId);
    return row;
  }

  async authorizeAgentRun(input: {
    principalId: string;
    applicationModelAccess?: ApplicationModelAccess;
    workspaceId?: string | null;
    agentId?: string;
    sessionId?: string;
    traceId: string;
    provider: string;
    modelId: string;
    isByok: boolean;
    /** Size of the first model call, so its cost can be held straight away. */
    expectedCall?: { promptCharacters: number; maxOutputTokens?: number };
    /** Runs at once for an app that pays by use. Plans have their own limit. */
    atOnce?: number;
  }) {
    if (process.env.CREDIT_DEBITS_ENABLED === 'false' && input.provider !== 'hosted-free') return null;
    const balance = input.provider === 'hosted-free' ? undefined : await this.balanceFor(input.principalId);
    // Plans only decide which models plan credits can buy.
    const entitlements = await this.checkModel({ ...input, anyTier: Boolean(balance) });
    if (input.provider === 'hosted-free') {
      if (!process.env.HOSTED_FREE_MODEL_BASE_URL || !process.env.HOSTED_FREE_MODEL_API_KEY) {
        throw new HttpException({ code: 'free_model_unavailable', message: 'The Commons Free model is unavailable.' }, HttpStatus.SERVICE_UNAVAILABLE);
      }
      try {
        const health = new URL(process.env.HOSTED_FREE_MODEL_BASE_URL);
        health.pathname = '/health';
        health.search = '';
        if (!(await fetch(health, { signal: AbortSignal.timeout(2_000) })).ok) throw new Error('Unhealthy model service');
      } catch {
        throw new HttpException({ code: 'free_model_unavailable', message: 'The Commons Free model is temporarily unavailable. Try again shortly.' }, HttpStatus.SERVICE_UNAVAILABLE);
      }
      return this.startHostedFreeRun(input.principalId, input.traceId);
    }
    await this.people?.check('answers');
    const hold = await this.from(balance, () => this.credits.reserve({
      principalId: balance?.account ?? input.principalId,
      amount: Number(process.env.AGENT_RUN_RESERVATION_CREDITS || 1),
      preferredAmount:
        input.expectedCall && !input.isByok
          ? this.amount(this.worstCase({ ...input, ...input.expectedCall }), balance)
          : undefined,
      purpose: 'agent_run',
      idempotencyKey: `agent-run:${input.traceId}`,
      agentId: input.agentId,
      sessionId: input.sessionId,
      ttlSeconds: Number(process.env.AGENT_RUN_RESERVATION_TTL_SECONDS || 3600),
      maxActive: balance ? Math.max(input.atOnce ?? 0, entitlements.maxConcurrentRuns, TEAM_RUNS) : entitlements.maxConcurrentRuns,
      metadata: { traceId: input.traceId, workspaceId: input.workspaceId },
    }));
    this.runs.set(hold.reservationId, balance);
    return hold;
  }

  /** Whether this plan may use this model at all. */
  async checkModel(input: {
    principalId: string;
    applicationModelAccess?: ApplicationModelAccess;
    provider: string;
    modelId: string;
    isByok: boolean;
    /** Set for an account that pays by use instead of by plan. */
    anyTier?: boolean;
  }) {
    const entitlements = await this.entitlements.getEntitlements(
      input.principalId,
    );
    const model = getModelInfo(input.provider as any, input.modelId);
    if (!model && !input.isByok) {
      throw new HttpException(
        {
          code: 'unpriced_model',
          message:
            'This managed model is not available until its usage price is configured.',
          modelId: input.modelId,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    // Every plan may use a supported app default, subject to normal credit checks.
    const isPlatformDefault = input.provider === 'openai' && CREDIT_FUNDED_DEFAULT_MODELS.includes(input.modelId);
    // A person paying with their own key keeps the model their agent named,
    // even if its successor belongs to another plan.
    const ownReplaced =
      input.isByok && model?.modelId !== input.modelId;
    if (model && !input.anyTier && !ownReplaced && !isPlatformDefault && !applicationAllowsModel(input.applicationModelAccess, input.provider, input.modelId) && !entitlements.modelTiers.includes(model.tier)) {
      throw new HttpException(
        {
          code: 'upgrade_required',
          feature: 'model_tier',
          message: `The ${model.displayName} model is not included in your plan.`,
          tier: model.tier,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return entitlements;
  }

  /** The most the next call can cost, from its prompt and output limit. */
  worstCase(input: {
    provider: string;
    modelId: string;
    prompts?: string[];
    promptCharacters?: number;
    maxOutputTokens?: number;
  }) {
    const model = getModelInfo(input.provider as any, input.modelId);
    if (!model) {
      throw new HttpException(
        { code: 'unpriced_model', message: 'This model has no usage price.' },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    const promptCharacters =
      input.promptCharacters ??
      (input.prompts ?? []).reduce(
        (sum, prompt) => sum + String(prompt).length,
        0,
      );
    const inputTokens = Math.max(1, Math.ceil(promptCharacters / 4));
    const outputTokens = Math.max(
      1,
      Math.min(input.maxOutputTokens ?? 2000, model.contextWindow),
    );
    return (
      (inputTokens / 1000) * model.inputPricePer1kTokens +
      (outputTokens / 1000) * model.outputPricePer1kTokens
    );
  }

  /**
   * Pre-authorize the worst-case cost of the next managed model call. LangChain
   * invokes this from handleLLMStart before the provider request is sent.
   */
  async authorizeModelCall(input: {
    reservationId?: string | null;
    provider: string;
    modelId: string;
    prompts: string[];
    maxOutputTokens?: number;
    isByok: boolean;
    /** Credits the reservation already holds and has not spent. */
    held?: number;
  }) {
    if (input.reservationId?.startsWith('hosted-free:')) {
      return this.reserveHostedFreeTokens(input.reservationId.slice('hosted-free:'.length), input.prompts, input.maxOutputTokens);
    }
    if (!input.reservationId || input.isByok) return null;
    const { reservationId } = input;
    const balance = await this.balanceOfHold(reservationId);
    const required = Math.max(1, this.amount(this.worstCase(input), balance));
    if (input.held && input.held >= required) return null;
    return this.from(balance, () => this.credits.ensureReservationCapacity(reservationId, required));
  }

  async finalizeAgentRun(reservationId?: string | null) {
    if (!reservationId) return null;
    if (reservationId.startsWith('hosted-free:')) {
      await this.db.execute(sql`UPDATE hosted_free_run SET finished_at = now() WHERE trace_id = ${reservationId.slice('hosted-free:'.length)} AND finished_at IS NULL`);
      return null;
    }
    const balance = this.runs.get(reservationId);
    this.runs.delete(reservationId);
    const closed = await this.credits.finalizeReservation(
      reservationId,
      Number(process.env.AGENT_RUN_MINIMUM_CREDITS || 1),
    );
    if (balance) this.toppedUp(balance);
    return closed;
  }

  private quotaError(code: string, message: string) {
    const reset = new Date();
    reset.setUTCHours(24, 0, 0, 0);
    return new HttpException({ code, message, retryAt: reset.toISOString() }, HttpStatus.TOO_MANY_REQUESTS);
  }

  private async startHostedFreeRun(principalId: string, traceId: string) {
    const day = new Date().toISOString().slice(0, 10);
    const userRequests = Math.max(1, Number(process.env.HOSTED_FREE_DAILY_REQUESTS || 20));
    const globalRequests = Math.max(1, Number(process.env.HOSTED_FREE_GLOBAL_DAILY_REQUESTS || 1000));
    await this.db.transaction(async (tx) => {
      // A short transaction lock makes the concurrency check and both daily
      // counters one atomic decision across all API replicas.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(64821, 1)`);
      const active = (await tx.execute(sql`
        SELECT count(*) FILTER (WHERE principal_id = ${principalId})::integer AS user_count,
               count(*)::integer AS global_count
        FROM hosted_free_run
        WHERE finished_at IS NULL AND started_at > now() - interval '6 hours'
      `)) as any;
      if (Number(active[0]?.user_count || 0) >= 2 || Number(active[0]?.global_count || 0) >= 8) {
        throw new HttpException({ code: 'free_model_busy', message: 'The Commons Free model has reached its concurrent run limit. Try again shortly.' }, HttpStatus.TOO_MANY_REQUESTS);
      }
      for (const [scope, scopeId, limit] of [['global', '*', globalRequests], ['user', principalId, userRequests]] as const) {
        const updated = (await tx.execute(sql`
          INSERT INTO hosted_free_daily_quota (scope, scope_id, quota_day, request_count)
          VALUES (${scope}, ${scopeId}, ${day}::date, 1)
          ON CONFLICT (scope, scope_id, quota_day) DO UPDATE
          SET request_count = hosted_free_daily_quota.request_count + 1
          WHERE hosted_free_daily_quota.request_count < ${limit}
          RETURNING request_count
        `)) as any;
        if (!updated[0]) throw this.quotaError('free_model_daily_limit', 'The Commons Free model daily request allowance is exhausted.');
      }
      await tx.execute(sql`INSERT INTO hosted_free_run (trace_id, principal_id) VALUES (${traceId}, ${principalId})`);
    });
    return { reservationId: `hosted-free:${traceId}` };
  }

  private async reserveHostedFreeTokens(traceId: string, prompts: string[], maxOutputTokens?: number) {
    const inputTokens = Math.max(1, Math.ceil(prompts.reduce((total, prompt) => total + String(prompt).length, 0) / 4));
    const outputTokens = Math.min(Math.max(maxOutputTokens ?? 2048, 1), 2048);
    const tokens = inputTokens + outputTokens;
    if (tokens > HOSTED_FREE_MAX_ESTIMATED_TOKENS) {
      throw new HttpException({ code: 'free_model_context_limit', message: 'This request is too large for the Commons Free model. Shorten the context or choose another model.' }, HttpStatus.PAYLOAD_TOO_LARGE);
    }
    const day = new Date().toISOString().slice(0, 10);
    const principalRows = (await this.db.execute(sql`SELECT principal_id FROM hosted_free_run WHERE trace_id = ${traceId} AND finished_at IS NULL`)) as any;
    const principalId = principalRows[0]?.principal_id as string | undefined;
    if (!principalId) throw new HttpException({ code: 'free_model_run_expired', message: 'The Commons Free model run has ended.' }, HttpStatus.CONFLICT);
    const userLimit = Math.max(24_000, Number(process.env.HOSTED_FREE_DAILY_TOKENS || 120_000));
    const globalLimit = Math.max(24_000, Number(process.env.HOSTED_FREE_GLOBAL_DAILY_TOKENS || 2_000_000));
    await this.db.transaction(async (tx) => {
      for (const [scope, scopeId, limit] of [['global', '*', globalLimit], ['user', principalId, userLimit]] as const) {
        const updated = (await tx.execute(sql`
          INSERT INTO hosted_free_daily_quota (scope, scope_id, quota_day, reserved_tokens)
          VALUES (${scope}, ${scopeId}, ${day}::date, ${tokens})
          ON CONFLICT (scope, scope_id, quota_day) DO UPDATE
          SET reserved_tokens = hosted_free_daily_quota.reserved_tokens + ${tokens}
          WHERE hosted_free_daily_quota.reserved_tokens + ${tokens} <= ${limit}
          RETURNING reserved_tokens
        `)) as any;
        if (!updated[0]) throw this.quotaError('free_model_token_limit', 'The Commons Free model daily token allowance is exhausted.');
      }
    });
    return null;
  }

  /**
   * Pre-authorize a paid platform capability before contacting its provider.
   * Provider-specific callers calculate the smallest defensible cost estimate
   * from the requested units (images, characters, minutes, or calls).
   */
  async authorizeCapability(input: {
    principalId: string;
    capability: string;
    estimatedCostUsd: number;
    idempotencyKey: string;
    agentId?: string;
    sessionId?: string;
    metadata?: Record<string, unknown>;
  }) {
    if (process.env.CREDIT_DEBITS_ENABLED === 'false') return null;
    const balance = await this.balanceFor(input.principalId);
    const credits = this.capabilityCredits(
      input.capability,
      input.estimatedCostUsd,
    );
    await this.people?.check(input.capability);
    const amount = balance
      ? this.developer!.units(input.estimatedCostUsd, balance.margin)
      : credits;
    return this.from(balance, () => this.credits.reserve({
      principalId: balance?.account ?? input.principalId,
      amount,
      purpose: `capability:${input.capability}`,
      idempotencyKey: input.idempotencyKey,
      agentId: input.agentId,
      sessionId: input.sessionId,
      // Media providers commonly queue long-running video jobs. Keep the
      // authorization alive through polling and settle it exactly once.
      ttlSeconds: Number(process.env.MEDIA_RESERVATION_TTL_SECONDS || 7200),
      metadata: {
        capability: input.capability,
        estimatedCostUsd: input.estimatedCostUsd,
        ...input.metadata,
      },
    }));
  }

  /** Public-safe quote used by creative controls before a reservation is made. */
  quoteCapability(capability: string, estimatedCostUsd: number) {
    return {
      capability,
      estimatedCostUsd: roundMoney(estimatedCostUsd),
      estimatedCredits: this.capabilityCredits(capability, estimatedCostUsd),
      currency: 'credits' as const,
    };
  }

  async settleCapability(input: {
    reservationId?: string | null;
    capability: string;
    actualCostUsd: number;
    idempotencyKey: string;
    agentId?: string;
    sessionId?: string;
    metadata?: Record<string, unknown>;
  }) {
    if (!input.reservationId) return null;
    try {
      const balance = await this.balanceOfHold(input.reservationId);
      const credits = this.capabilityCredits(
        input.capability,
        input.actualCostUsd,
      );
      const amount = balance
        ? this.developer!.units(input.actualCostUsd, balance.margin)
        : credits;
      const entry = await this.credits.captureReservation({
        reservationId: input.reservationId,
        amount,
        eventType: `capability_${input.capability}`,
        sourcePlatform: 'agent_commons',
        idempotencyKey: input.idempotencyKey,
        description: `${input.capability.replaceAll('_', ' ')} usage`,
        agentId: input.agentId,
        sessionId: input.sessionId,
        metadata: {
          capability: input.capability,
          actualCostUsd: input.actualCostUsd,
          ...input.metadata,
        },
      });
      if (balance) this.toppedUp(balance);
      return entry;
    } finally {
      await this.credits.finalizeReservation(input.reservationId);
    }
  }

  async releaseCapability(reservationId?: string | null) {
    if (!reservationId) return null;
    return this.credits.finalizeReservation(reservationId);
  }

  capabilityCredits(capability: string, costUsd: number) {
    const amount = this.credits.creditsForUsd(costUsd);
    if (
      !Number.isFinite(costUsd) ||
      costUsd <= 0 ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      throw new HttpException(
        {
          code: 'capability_price_unavailable',
          capability,
          message: 'This capability is temporarily unavailable.',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return amount;
  }

  private async debitCreditsForUsage(
    event: typeof schema.usageEvent.$inferSelect,
    reservationId?: string,
  ) {
    if (process.env.CREDIT_DEBITS_ENABLED === 'false') return;
    if (event.provider === 'hosted-free') return;
    if (event.isByok) return;

    const costUsd = Number(event.costUsd || 0);
    if (this.credits.creditsForUsd(costUsd) <= 0) return;

    const usageAgent = await this.db.query.agent.findFirst({
      where: eq(schema.agent.agentId, event.agentId),
    });
    const ownerId = usageAgent?.ownerUserId || usageAgent?.owner;
    if (!ownerId) return;
    const balance = reservationId ? await this.balanceOfHold(reservationId) : await this.balanceFor(ownerId);
    const creditAmount = this.amount(costUsd, balance);

    const debit = {
      principalId: balance?.account ?? ownerId,
      principalType: 'user',
      workspaceId: usageAgent?.workspaceId ?? null,
      amount: creditAmount,
      eventType: 'agent_run_usage',
      sourcePlatform: 'agent_commons',
      idempotencyKey: `usage:${event.eventId}`,
      description: `Agent usage for ${event.modelId}`,
      agentId: event.agentId,
      sessionId: event.sessionId ?? undefined,
      taskId: event.taskId ?? undefined,
      workflowId: event.workflowExecutionId ?? undefined,
      usageEventId: event.eventId,
      metadata: {
        provider: event.provider,
        modelId: event.modelId,
        inputTokens: event.inputTokens,
        outputTokens: event.outputTokens,
        cachedTokens: event.cachedTokens,
        totalTokens: event.totalTokens,
        costUsd: event.costUsd,
        traceId: event.traceId,
      },
      createdBy: 'usage_service',
      createdByType: 'service',
    } as const;
    if (reservationId) {
      await this.credits.captureReservation({
        reservationId,
        amount: creditAmount,
        eventType: debit.eventType,
        sourcePlatform: debit.sourcePlatform,
        idempotencyKey: debit.idempotencyKey,
        description: debit.description,
        agentId: debit.agentId,
        sessionId: debit.sessionId,
        usageEventId: debit.usageEventId,
        metadata: debit.metadata,
      });
    } else {
      await this.credits.debit(debit);
    }
  }

  /** Per-agent aggregation: total tokens, total cost, call count. */
  async getAgentUsage(agentId: string, opts?: { from?: Date; to?: Date }) {
    const conditions = [eq(schema.usageEvent.agentId, agentId)];
    if (opts?.from)
      conditions.push(gte(schema.usageEvent.createdAt, opts.from));
    if (opts?.to) conditions.push(lte(schema.usageEvent.createdAt, opts.to));

    const [agg] = await this.db
      .select({
        totalInputTokens: sql<number>`coalesce(sum(${schema.usageEvent.inputTokens}), 0)`,
        totalOutputTokens: sql<number>`coalesce(sum(${schema.usageEvent.outputTokens}), 0)`,
        totalTokens: sql<number>`coalesce(sum(${schema.usageEvent.totalTokens}), 0)`,
        totalCostUsd: sql<number>`coalesce(sum(${schema.usageEvent.costUsd}), 0)`,
        totalCredits: sql<number>`coalesce(sum(${chargedCredits(schema.usageEvent.eventId)}), 0)`.mapWith(Number),
        callCount: sql<number>`count(*)`,
      })
      .from(schema.usageEvent)
      .where(and(...conditions));

    const events = await this.db
      .select({ ...getTableColumns(schema.usageEvent), credits: chargedCredits(schema.usageEvent.eventId) })
      .from(schema.usageEvent)
      .where(and(...conditions))
      .orderBy(desc(schema.usageEvent.createdAt))
      .limit(100);

    return { ...agg, events };
  }

  /** Per-session aggregation. */
  async getSessionUsage(sessionId: string) {
    const [agg] = await this.db
      .select({
        totalInputTokens: sql<number>`coalesce(sum(${schema.usageEvent.inputTokens}), 0)`,
        totalOutputTokens: sql<number>`coalesce(sum(${schema.usageEvent.outputTokens}), 0)`,
        totalTokens: sql<number>`coalesce(sum(${schema.usageEvent.totalTokens}), 0)`,
        totalCostUsd: sql<number>`coalesce(sum(${schema.usageEvent.costUsd}), 0)`,
        totalCredits: sql<number>`coalesce(sum(${chargedCredits(schema.usageEvent.eventId)}), 0)`.mapWith(Number),
        callCount: sql<number>`count(*)`,
      })
      .from(schema.usageEvent)
      .where(eq(schema.usageEvent.sessionId, sessionId));

    const events = await this.db
      .select({ ...getTableColumns(schema.usageEvent), credits: chargedCredits(schema.usageEvent.eventId) })
      .from(schema.usageEvent)
      .where(eq(schema.usageEvent.sessionId, sessionId))
      .orderBy(desc(schema.usageEvent.createdAt));

    return { ...agg, events };
  }
}

function roundMoney(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000;
}
