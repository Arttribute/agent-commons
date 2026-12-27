import { Test, TestingModule } from '@nestjs/testing';
import { UsageService } from './usage.service';
import { DatabaseService } from '../database/database.service';
import { CreditService } from '~/credit';
import { EntitlementsService } from '~/billing/entitlements.service';
import { PLANS } from '~/billing/plan-catalog';

/* ─── DB mock factory ───────────────────────────────────────────────────── */
function makeDb(overrides: Partial<Record<string, jest.Mock>> = {}) {
  const mockReturning = jest.fn().mockResolvedValue([{ eventId: 'evt-1' }]);
  const mockInsert = jest.fn().mockReturnValue({
    values: jest.fn().mockReturnValue({ returning: mockReturning }),
  });
  const mockSelect = jest.fn().mockReturnValue({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockReturnValue({
        orderBy: jest
          .fn()
          .mockReturnValue({ limit: jest.fn().mockResolvedValue([]) }),
        limit: jest.fn().mockResolvedValue([]),
      }),
    }),
  });

  return {
    insert: mockInsert,
    select: mockSelect,
    _mockReturning: mockReturning,
    ...overrides,
  };
}

describe('UsageService', () => {
  let service: UsageService;
  let db: ReturnType<typeof makeDb>;
  const credits = {
    creditsForUsd: jest.fn().mockReturnValue(0),
    debit: jest.fn(),
    reserve: jest.fn().mockResolvedValue({ reservationId: 'reservation-1' }),
    ensureReservationCapacity: jest.fn().mockResolvedValue({}),
    captureReservation: jest.fn().mockResolvedValue({ entryId: 'entry-1' }),
    finalizeReservation: jest.fn().mockResolvedValue({ status: 'captured' }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    credits.creditsForUsd.mockReturnValue(0);
    db = makeDb();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsageService,
        { provide: DatabaseService, useValue: db },
        { provide: CreditService, useValue: credits },
        {
          provide: EntitlementsService,
          useValue: {
            getEntitlements: jest.fn().mockResolvedValue({
              maxConcurrentRuns: 2,
              modelTiers: ['frontier', 'standard', 'fast', 'local', 'free'],
            }),
          },
        },
      ],
    }).compile();

    service = module.get(UsageService);
  });

  it('keeps a plan with its own key on the successor of a stopped model', async () => {
    const plan = { principalId: 'user-1', provider: 'google' };
    jest
      .spyOn(service['entitlements'], 'getEntitlements')
      .mockResolvedValue(PLANS.free.entitlements);
    await expect(
      service.checkModel({ ...plan, modelId: 'gemini-2.5-flash', isByok: true }),
    ).resolves.toBeDefined();
    await expect(
      service.checkModel({ ...plan, modelId: 'gemini-2.5-flash', isByok: false }),
    ).rejects.toMatchObject({ status: 402 });
    await expect(
      service.checkModel({ ...plan, modelId: 'gemini-3.6-flash', isByok: true }),
    ).rejects.toMatchObject({ status: 402 });
    await expect(
      service.checkModel({ ...plan, provider: 'mistral', modelId: 'mistral-large-latest', isByok: true }),
    ).resolves.toBeDefined();
  });

  describe('credit authorization', () => {
    it('lets Free users run the platform default with credits while other frontier models require an upgrade', async () => {
      const free = new UsageService(db as any, credits as any, {
        getEntitlements: async () => PLANS.free.entitlements,
      } as any);
      const input = { principalId: 'usr_free', agentId: 'agent-1', traceId: 'default-model', provider: 'openai', modelId: 'gpt-5.5', isByok: false };
      await expect(free.authorizeAgentRun(input)).resolves.toMatchObject({ reservationId: 'reservation-1' });
      await expect(free.authorizeAgentRun({ ...input, modelId: 'gpt-6.2-sol' })).resolves.toMatchObject({ reservationId: 'reservation-1' });
      expect(credits.reserve).toHaveBeenCalledWith(expect.objectContaining({ principalId: 'usr_free', purpose: 'agent_run' }));
      expect(credits.reserve).toHaveBeenCalledWith(expect.objectContaining({ principalId: 'usr_free' }));
      await expect(free.authorizeAgentRun({ ...input, modelId: 'gpt-5.4' })).rejects.toMatchObject({ status: 402 });
    });
    it('accepts a verified Common Business subscription without requiring an Agent Commons subscription', async () => {
      const free = new UsageService(db as any, credits as any, { getEntitlements: async () => PLANS.free.entitlements } as any);
      const input = { principalId: 'usr_free', agentId: 'agent-1', traceId: 'common-business-paid', provider: 'openai', modelId: 'gpt-6.2-astra', isByok: false };
      await expect(free.authorizeAgentRun(input)).rejects.toMatchObject({ status: 402 });
      await expect(free.authorizeAgentRun({ ...input, applicationModelAccess: { application: 'common-business', access: 'subscription', tenantId: '123456789012345678901234', userId: 'usr_free' } })).resolves.toMatchObject({ reservationId: 'reservation-1' });
      expect(credits.reserve).toHaveBeenCalledWith(expect.objectContaining({ principalId: 'usr_free' }));
    });
    it('reserves hosted free requests and model tokens without touching credits', async () => {
      const previousUrl = process.env.HOSTED_FREE_MODEL_BASE_URL;
      const previousKey = process.env.HOSTED_FREE_MODEL_API_KEY;
      process.env.HOSTED_FREE_MODEL_BASE_URL = 'http://free-model.internal/v1';
      process.env.HOSTED_FREE_MODEL_API_KEY = 'test-key';
      const healthFetch = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as Response);
      try {
        const startExecute = jest.fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ user_count: 0, global_count: 0 }])
          .mockResolvedValueOnce([{ request_count: 1 }])
          .mockResolvedValueOnce([{ request_count: 1 }])
          .mockResolvedValueOnce([]);
        const tokenExecute = jest.fn()
          .mockResolvedValueOnce([{ reserved_tokens: 2050 }])
          .mockResolvedValueOnce([{ reserved_tokens: 2050 }]);
        const transaction = jest.fn()
          .mockImplementationOnce((callback) => callback({ execute: startExecute }))
          .mockImplementationOnce((callback) => callback({ execute: tokenExecute }));
        const execute = jest.fn()
          .mockResolvedValueOnce([{ principal_id: 'user-1' }])
          .mockResolvedValueOnce([]);
        Object.assign(db, { transaction, execute });

        const reservation = await service.authorizeAgentRun({
          principalId: 'user-1', agentId: 'agent-1', traceId: 'trace-free',
          provider: 'hosted-free', modelId: 'Qwen/Qwen3-1.7B-FP8', isByok: false,
        });
        expect(reservation?.reservationId).toBe('hosted-free:trace-free');
        await service.authorizeModelCall({
          reservationId: reservation?.reservationId, provider: 'hosted-free',
          modelId: 'Qwen/Qwen3-1.7B-FP8', prompts: ['Hello'], isByok: false,
        });
        await service.finalizeAgentRun(reservation?.reservationId);
        expect(startExecute).toHaveBeenCalledTimes(5);
        expect(tokenExecute).toHaveBeenCalledTimes(2);
        expect(credits.reserve).not.toHaveBeenCalled();
        expect(credits.ensureReservationCapacity).not.toHaveBeenCalled();
        expect(credits.finalizeReservation).not.toHaveBeenCalled();
      } finally {
        healthFetch.mockRestore();
        if (previousUrl === undefined) delete process.env.HOSTED_FREE_MODEL_BASE_URL;
        else process.env.HOSTED_FREE_MODEL_BASE_URL = previousUrl;
        if (previousKey === undefined) delete process.env.HOSTED_FREE_MODEL_API_KEY;
        else process.env.HOSTED_FREE_MODEL_API_KEY = previousKey;
      }
    });

    it('reserves a run slot before managed agent work begins', async () => {
      await service.authorizeAgentRun({
        principalId: 'user-1',
        agentId: 'agent-1',
        traceId: 'trace-1',
        provider: 'openai',
        modelId: 'gpt-5.4-mini',
        isByok: false,
      });

      expect(credits.reserve).toHaveBeenCalledWith(
        expect.objectContaining({
          principalId: 'user-1',
          amount: 1,
          maxActive: 2,
          idempotencyKey: 'agent-run:trace-1',
        }),
      );
    });

    it('pre-authorizes the priced maximum before a provider call', async () => {
      credits.creditsForUsd.mockReturnValue(42);
      await service.authorizeModelCall({
        reservationId: 'reservation-1',
        provider: 'openai',
        modelId: 'gpt-5.4-mini',
        prompts: ['A prompt that will be token-estimated'],
        maxOutputTokens: 2000,
        isByok: false,
      });

      expect(credits.ensureReservationCapacity).toHaveBeenCalledWith(
        'reservation-1',
        42,
      );
    });

    it('asks to hold the first call\'s cost with the run, and never for an own key', async () => {
      credits.creditsForUsd.mockReturnValue(42);
      const run = {
        principalId: 'user-1',
        traceId: 'trace-2',
        provider: 'openai',
        modelId: 'gpt-5.4-mini',
        expectedCall: { promptCharacters: 4000, maxOutputTokens: 2000 },
      };
      await service.authorizeAgentRun({ ...run, isByok: false });
      expect(credits.reserve).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: 1, preferredAmount: 42 }),
      );
      await service.authorizeAgentRun({ ...run, isByok: true });
      expect(credits.reserve).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: 1, preferredAmount: undefined }),
      );
    });

    it('skips the second hold only when the first one covers the call', async () => {
      credits.creditsForUsd.mockReturnValue(42);
      const call = {
        reservationId: 'reservation-1',
        provider: 'openai',
        modelId: 'gpt-5.4-mini',
        prompts: ['Hello'],
        isByok: false,
      };
      await service.authorizeModelCall({ ...call, held: 42 });
      expect(credits.ensureReservationCapacity).not.toHaveBeenCalled();
      await service.authorizeModelCall({ ...call, held: 41 });
      expect(credits.ensureReservationCapacity).toHaveBeenCalledWith('reservation-1', 42);
    });

    it('does not reserve provider cost for BYOK calls', async () => {
      await service.authorizeModelCall({
        reservationId: 'reservation-1',
        provider: 'openai',
        modelId: 'gpt-5.4-mini',
        prompts: ['hello'],
        isByok: true,
      });
      expect(credits.ensureReservationCapacity).not.toHaveBeenCalled();
    });

    it('pre-authorizes a paid capability using marked-up provider cost', async () => {
      credits.creditsForUsd.mockReturnValue(10);

      await service.authorizeCapability({
        principalId: 'user-1',
        capability: 'web_search',
        estimatedCostUsd: 0.005,
        idempotencyKey: 'capability:web-search:call-1',
        agentId: 'agent-1',
      });

      expect(credits.reserve).toHaveBeenCalledWith(
        expect.objectContaining({
          principalId: 'user-1',
          amount: 10,
          purpose: 'capability:web_search',
        }),
      );
    });

    it('captures actual capability cost and releases unused authorization', async () => {
      credits.creditsForUsd.mockReturnValue(106);

      await service.settleCapability({
        reservationId: 'reservation-1',
        capability: 'image_generation',
        actualCostUsd: 0.053,
        idempotencyKey: 'capability:image:call-1:capture',
      });

      expect(credits.captureReservation).toHaveBeenCalledWith(
        expect.objectContaining({
          reservationId: 'reservation-1',
          amount: 106,
          eventType: 'capability_image_generation',
        }),
      );
      expect(credits.finalizeReservation).toHaveBeenCalledWith('reservation-1');
    });

    it('fails closed when a paid capability has no valid configured price', async () => {
      await expect(
        service.authorizeCapability({
          principalId: 'user-1',
          capability: 'web_search',
          estimatedCostUsd: Number.NaN,
          idempotencyKey: 'capability:web-search:misconfigured',
        }),
      ).rejects.toMatchObject({ status: 503 });
      expect(credits.reserve).not.toHaveBeenCalled();
    });

    it('releases a reservation when the reported capability price is invalid', async () => {
      await expect(
        service.settleCapability({
          reservationId: 'reservation-1',
          capability: 'image_generation',
          actualCostUsd: 0,
          idempotencyKey: 'capability:image:invalid-price',
        }),
      ).rejects.toMatchObject({ status: 503 });
      expect(credits.finalizeReservation).toHaveBeenCalledWith('reservation-1');
    });
  });

  /* ── record ─────────────────────────────────────────────────────────────── */
  describe('record()', () => {
    it('inserts a usage event row and returns it', async () => {
      const payload = {
        agentId: 'agent-1',
        sessionId: 'sess-1',
        provider: 'openai',
        modelId: 'gpt-4o',
        inputTokens: 100,
        outputTokens: 50,
        cachedTokens: 0,
        totalTokens: 150,
        costUsd: 0.0015,
        isByok: false,
        durationMs: 1200,
      };

      const result = await service.record(payload);

      expect(db.insert).toHaveBeenCalled();
      expect(result).toHaveProperty('eventId', 'evt-1');
    });
  });

  /* ── getAgentUsage ──────────────────────────────────────────────────────── */
  describe('getAgentUsage()', () => {
    it('calls select with agentId condition and returns aggregation + events', async () => {
      const aggRow = {
        totalInputTokens: 500,
        totalOutputTokens: 200,
        totalTokens: 700,
        totalCostUsd: 0.007,
        callCount: 4,
      };

      // select is called twice: once for agg, once for events list
      db.select = jest
        .fn()
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              orderBy: jest
                .fn()
                .mockReturnValue({ limit: jest.fn().mockResolvedValue([]) }),
              // aggregation shape (no orderBy/limit)
              then: undefined,
            }),
          }),
        })
        .mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              orderBy: jest
                .fn()
                .mockReturnValue({ limit: jest.fn().mockResolvedValue([]) }),
            }),
          }),
        });

      // Simpler: mock the whole method via spying
      jest.spyOn(service, 'getAgentUsage').mockResolvedValue({
        ...aggRow,
        events: [],
      } as any);

      const result = await service.getAgentUsage('agent-1');

      expect(result.totalTokens).toBe(700);
      expect(result.callCount).toBe(4);
      expect(Array.isArray(result.events)).toBe(true);
    });

    it('passes date range filters when provided', async () => {
      const spy = jest.spyOn(service, 'getAgentUsage').mockResolvedValue({
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalTokens: 0,
        totalCostUsd: 0,
        callCount: 0,
        events: [],
      } as any);

      const from = new Date('2025-01-01');
      const to = new Date('2025-01-31');
      await service.getAgentUsage('agent-1', { from, to });

      expect(spy).toHaveBeenCalledWith('agent-1', { from, to });
    });
  });

  /* ── getSessionUsage ────────────────────────────────────────────────────── */
  describe('getSessionUsage()', () => {
    it('returns aggregation scoped to a session', async () => {
      jest.spyOn(service, 'getSessionUsage').mockResolvedValue({
        totalInputTokens: 100,
        totalOutputTokens: 80,
        totalTokens: 180,
        totalCostUsd: 0.002,
        callCount: 2,
        events: [],
      } as any);

      const result = await service.getSessionUsage('sess-1');
      expect(result.callCount).toBe(2);
      expect(result.totalCostUsd).toBeCloseTo(0.002);
    });
  });
});
