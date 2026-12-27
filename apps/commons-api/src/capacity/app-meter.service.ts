import { randomUUID } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DeveloperBillingService } from '~/billing/developer-billing.service';
import { UNITS_PER_USD, transferCostPerGb } from '~/billing/rate-card';
import { CreditService, type AppCall } from '~/credit/credit.service';
import { PeopleCredits, type Claim } from '~/credit/people-credits.service';
import { billedApp } from '~/credit/project-billing';
import { DatabaseService } from '~/modules/database/database.service';
import { UsageService } from '~/modules/usage/usage.service';
import { AppCapacityService } from './app-capacity.service';
import { setting, type App } from './app-limits';

type Payer = { account: string; margin?: number };
type Call = AppCall & { claim?: Claim };
type Book = {
  app: App;
  account: string;
  /** A block of money set aside for this app on this instance. */
  hold?: { id: string; born: number };
  /** What is left of that block, as the ledger knows it. */
  remaining: number;
  /** Promised to calls in progress. */
  held: number;
  /** Used by finished calls that are not in the ledger yet. */
  spent: number;
  calls: Call[];
  /** Kept with its original contents so a repeat is recognised. */
  sending?: Call[];
  carry: number;
  used: number;
  recent: { at: number; amount: number }[];
  work: Promise<unknown>;
  spentMonth?: { usd: number; credits: number; read: number };
};
type Open = {
  book: Book;
  payer: Payer;
  held: number;
  leave?: () => void;
  /** The person's own credits, in an app that uses them. */
  claim?: Claim;
  counted?: boolean;
  call: Pick<AppCall, 'service'> & Partial<AppCall>;
  started: number;
};

const mark = 'app:';
const off = () => process.env.CREDIT_DEBITS_ENABLED === 'false';

/**
 * Meters the calls apps make many times a second: answers, checks and speech.
 *
 * It has the same methods as UsageService, which locks the paying account
 * several times per call. Here an instance sets a block of money aside, spends
 * from it in memory, and writes finished calls, analytics and one ledger line
 * per service together every few seconds. No call starts without money held for
 * its worst case. A crash loses at most the last few seconds of charges.
 *
 * Calls that do not come from an app go straight to UsageService.
 */
@Injectable()
export class AppMeter implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AppMeter.name);
  private readonly books = new Map<string, Book>();
  private readonly open = new Map<string, Open>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: DatabaseService,
    private readonly credits: CreditService,
    private readonly usage: UsageService,
    private readonly capacity: AppCapacityService,
    private readonly developer: DeveloperBillingService,
    private readonly people: PeopleCredits,
  ) {}

  onModuleInit() {
    this.timer = setInterval(
      () => void this.flush(),
      setting('APP_SETTLE_MS', 5_000),
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  // ── The UsageService methods an app call needs ────────────────────────────

  async authorizeAgentRun(
    input: Parameters<UsageService['authorizeAgentRun']>[0],
  ) {
    const app = this.app(input.principalId);
    if (!app || input.provider === 'hosted-free')
      return this.usage.authorizeAgentRun(input);
    // Someone who pays as they go pays for the model they use. Plans only
    // decide which models plan credits can buy.
    const pays = await this.developer.payer(app.principalId);
    await this.usage.checkModel({ ...input, anyTier: Boolean(pays) });
    // The place first, so a call that waits is not holding money.
    const leave = await this.capacity.place(app);
    try {
      return await this.begin(
        app,
        {
          service: 'answers',
          provider: input.provider,
          model: input.modelId,
          agentId: input.agentId,
          traceId: input.traceId,
        },
        0,
        leave,
      );
    } catch (error) {
      leave();
      throw error;
    }
  }

  /**
   * A whole agent run. It can take minutes and use many tools, so its money is
   * held by itself and UsageService keeps its record. The app's monthly budget
   * and its limit on answers at once apply to it as well.
   */
  async authorizeRun(input: Parameters<UsageService['authorizeAgentRun']>[0]) {
    const app = this.app(input.principalId);
    if (!app || input.provider === 'hosted-free')
      return this.usage.authorizeAgentRun(input);
    const payer: Payer = (await this.developer.payer(app.principalId)) ?? {
      account: app.principalId,
    };
    await this.checkBudget(app, this.book(app, payer));
    const { limits } = await this.capacity.capacity(app);
    try {
      return await this.usage.authorizeAgentRun({
        ...input,
        atOnce: limits.answersAtOnce,
      });
    } catch (error) {
      const code = error instanceof HttpException && (error.getResponse() as { code?: string }).code;
      if (code === 'insufficient_credits' || code === 'insufficient_balance')
        this.capacity.countRefusal(app, 'insufficient_credits');
      if (code === 'person_out_of_credits') this.capacity.countRefusal(app, code);
      throw error;
    }
  }

  async authorizeModelCall(
    input: Parameters<UsageService['authorizeModelCall']>[0],
  ) {
    const open = this.find(input.reservationId);
    if (!open) return this.usage.authorizeModelCall(input);
    await this.hold(open, this.price(open.payer, this.usage.worstCase(input)));
    return null;
  }

  /** A direct model call has no agent. Everything else names one. */
  async record(
    event: Omit<Parameters<UsageService['record']>[0], 'agentId'> & {
      agentId?: string;
    },
  ) {
    const open = this.find(event.creditReservationId);
    if (!open) {
      const { agentId } = event;
      return agentId ? this.usage.record({ ...event, agentId }) : undefined;
    }
    this.finish(open, {
      provider: event.provider,
      model: event.modelId,
      inputTokens: event.inputTokens ?? 0,
      outputTokens: event.outputTokens ?? 0,
      cachedTokens: event.cachedTokens ?? 0,
      durationMs: event.durationMs ?? 0,
      costUsd: Number(event.costUsd ?? 0),
    });
  }

  async finalizeAgentRun(id?: string | null) {
    const open = this.find(id);
    if (!open) return this.usage.finalizeAgentRun(id);
    return this.release(id!, open);
  }

  async authorizeCapability(
    input: Parameters<UsageService['authorizeCapability']>[0],
  ) {
    const app = this.app(input.principalId);
    if (!app) return this.usage.authorizeCapability(input);
    // Refuses a capability that has no price.
    this.usage.capabilityCredits(input.capability, input.estimatedCostUsd);
    return this.begin(
      app,
      { service: input.capability, model: String(input.metadata?.model ?? '') },
      input.estimatedCostUsd,
    );
  }

  async settleCapability(
    input: Parameters<UsageService['settleCapability']>[0],
  ) {
    const open = this.find(input.reservationId);
    if (!open) return this.usage.settleCapability(input);
    const data = input.metadata ?? {};
    const count = (name: string) => Number(data[name]) || 0;
    this.finish(open, {
      model: String(data.model ?? open.call.model ?? ''),
      inputTokens: count('inputTokens'),
      outputTokens: count('outputTokens'),
      cachedTokens: count('cachedTokens'),
      units: count('units'),
      durationMs: Math.round(performance.now() - open.started),
      costUsd: input.actualCostUsd,
    });
    this.release(input.reservationId!, open);
    return null;
  }

  async releaseCapability(id?: string | null) {
    const open = this.find(id);
    if (!open) return this.usage.releaseCapability(id);
    return this.release(id!, open);
  }

  /** Bytes sent out of private storage, for an app that pays for its storage. */
  async transferred(bytes: number) {
    const app = billedApp();
    const payer = app && (await this.developer.payer(app.principalId));
    if (!app || !payer || !(bytes > 0)) return;
    this.finish(
      {
        book: this.book(app, payer),
        payer,
        held: 0,
        call: {
          service: 'transfer',
          endUser: app.endUser,
          requestId: app.requestId,
        },
        started: performance.now(),
      },
      { units: bytes, costUsd: (bytes / 1e9) * transferCostPerGb },
    );
  }

  // ── One call ──────────────────────────────────────────────────────────────

  private app(principalId: string): App | undefined {
    const app = billedApp();
    return app?.principalId === principalId ? app : undefined;
  }

  private find(id?: string | null) {
    if (!id?.startsWith(mark)) return undefined;
    const open = this.open.get(id);
    if (!open)
      throw new HttpException(
        'This call has already been settled.',
        HttpStatus.CONFLICT,
      );
    return open;
  }

  private async begin(
    app: App,
    call: Open['call'],
    estimateUsd: number,
    leave?: () => void,
  ) {
    const payer: Payer = (await this.developer.payer(app.principalId)) ?? {
      account: app.principalId,
    };
    const book = this.book(app, payer);
    if (book.calls.length + (book.sending?.length ?? 0) > 20_000)
      throw new HttpException(
        {
          code: 'metering_unavailable',
          message: 'Usage cannot be recorded right now. Try again shortly.',
          retryAfter: 10,
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    await this.checkBudget(app, book);
    const claim = await this.people.claim(call.service).catch((error) => {
      if (error instanceof HttpException) this.capacity.countRefusal(app, 'person_out_of_credits');
      throw error;
    });
    const open: Open = {
      book,
      payer,
      held: 0,
      leave,
      claim,
      call: { ...call, endUser: app.endUser, requestId: app.requestId },
      started: performance.now(),
    };
    try {
      await this.hold(open, Math.max(1, this.price(payer, estimateUsd)));
    } catch (error) {
      claim?.release();
      throw error;
    }
    const id = mark + randomUUID();
    this.open.set(id, open);
    return { reservationId: id };
  }

  /** In the account's own units: credits, or ten-thousandths of a dollar. */
  private price(payer: Payer, costUsd: number) {
    if (off() || costUsd <= 0) return 0;
    return payer.margin === undefined
      ? this.credits.creditsForUsd(costUsd)
      : this.developer.units(costUsd, payer.margin);
  }

  private finish(open: Open, result: Partial<AppCall> & { costUsd: number }) {
    const { book, payer } = open;
    const free = off() || result.costUsd <= 0;
    const credits =
      free || payer.margin !== undefined
        ? 0
        : this.credits.creditsForUsd(result.costUsd);
    const priceUsd =
      free || payer.margin === undefined
        ? 0
        : result.costUsd * (1 + payer.margin);
    const personCredits =
      open.claim?.price({ ...result, credits, priceUsd, first: !open.counted }) ?? 0;
    open.counted = true;
    open.claim?.spend(personCredits);
    book.calls.push({
      id: randomUUID(),
      at: new Date().toISOString(),
      model: '',
      ...open.call,
      ...result,
      credits,
      priceUsd,
      personCredits,
      claim: open.claim,
    });
    const amount = credits + priceUsd * UNITS_PER_USD;
    book.spent += amount;
    book.recent.push({ at: Date.now(), amount });
    if (book.spentMonth) {
      book.spentMonth.credits += credits;
      book.spentMonth.usd += priceUsd;
    }
    if (book.calls.length >= 2_000) void this.settle(book);
  }

  private release(id: string, open: Open) {
    this.open.delete(id);
    open.book.held -= open.held;
    open.held = 0;
    open.leave?.();
    open.claim?.release();
    return null;
  }

  // ── Money set aside ───────────────────────────────────────────────────────

  private book(app: App, payer: Payer) {
    const key = [app.projectId, app.principalId, payer.account].join('\n');
    let book = this.books.get(key);
    if (!book) {
      book = {
        app: { ...app, endUser: undefined, requestId: undefined },
        account: payer.account,
        remaining: 0,
        held: 0,
        spent: 0,
        calls: [],
        carry: 0,
        used: 0,
        recent: [],
        work: Promise.resolve(),
      };
      this.books.set(key, book);
    }
    book.used = Date.now();
    return book;
  }

  private free(book: Book) {
    return book.remaining - book.held - book.spent;
  }

  /** Raise what this call holds to `need`, setting more aside if required. */
  private async hold(open: Open, need: number) {
    const { book } = open;
    const more = off() ? 0 : Math.max(0, need - open.held);
    if (!more) return;
    for (let attempt = 0; this.free(book) < more; attempt += 1) {
      if (attempt > 4) throw this.broke(book);
      await this.one(book, async () => {
        // Someone ahead of us in the queue may have set enough aside.
        if (this.free(book) < more) await this.setAside(book, more);
      });
    }
    book.held += more;
    open.held += more;
  }

  /** Ledger work for one book happens one step at a time. */
  private one<T>(book: Book, step: () => Promise<T>): Promise<T> {
    const next = book.work.then(step, step);
    book.work = next.catch(() => undefined);
    return next;
  }

  private async setAside(book: Book, need: number) {
    // Enough for the next minute at the current pace, so a busy app comes back
    // to the ledger about once a minute, and a quiet one locks up very little.
    const since = Date.now() - 60_000;
    book.recent = book.recent.filter((item) => item.at > since);
    const minute = book.recent.reduce((sum, item) => sum + item.amount, 0);
    const spare = Math.min(50_000, Math.max(20, Math.ceil(minute)));
    const committed = Math.ceil(book.held + book.spent);
    try {
      await this.reserve(book, committed + need + spare);
    } catch (error) {
      if (!isUnpaid(error)) throw error;
      try {
        await this.reserve(book, committed + need);
      } catch (last) {
        if (!isUnpaid(last)) throw last;
        throw this.broke(book);
      }
    }
  }

  private broke(book: Book) {
    this.capacity.countRefusal(book.app, 'insufficient_credits');
    // Nothing left is exactly when an automatic top-up is due.
    if (book.account !== book.app.principalId)
      void this.developer
        .spent(book.app.principalId, 0)
        .catch((error) => this.logger.warn(`Top-up failed: ${error.message}`));
    return new HttpException(
      book.account === book.app.principalId
        ? { code: 'insufficient_credits', message: 'Insufficient credits.' }
        : {
            code: 'insufficient_balance',
            message:
              'Your developer balance is empty. Add money at agentcommons.io/developers.',
          },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  private async reserve(book: Book, total: number) {
    const age = book.hold ? Date.now() - book.hold.born : 0;
    if (book.hold && age < 900_000) {
      const hold = await this.credits.ensureReservationCapacity(
        book.hold.id,
        total,
      );
      book.remaining = hold.amount - hold.capturedAmount;
      return;
    }
    // A fresh hold now and then, so a crashed instance never locks money for long.
    const old = book.hold;
    if (old) await this.send(book);
    const born = Date.now();
    const hold = await this.credits.reserve({
      principalId: book.account,
      amount: Math.max(1, total),
      purpose: 'app_usage',
      idempotencyKey: `app-hold:${randomUUID()}`,
      ttlSeconds: 1_800,
      metadata: { projectId: book.app.projectId },
    });
    book.hold = { id: hold.reservationId, born };
    book.remaining = hold.amount;
    if (old) await this.credits.finalizeReservation(old.id);
  }

  // ── Into the ledger ───────────────────────────────────────────────────────

  private settle(book: Book) {
    return this.one(book, () => this.send(book)).catch((error) =>
      this.logger.error(
        `Usage for ${book.app.projectId} is waiting: ${error.message}`,
      ),
    );
  }

  private async send(book: Book) {
    if (!book.sending) {
      if (!book.calls.length) return;
      book.sending = book.calls.splice(0, 5_000);
    }
    const batch = book.sending;
    const result = await this.credits.settleApp({
      app: book.app,
      account: book.account,
      reservationId: book.hold?.id,
      calls: batch,
      carry: book.carry,
    });
    for (const call of batch) call.claim?.spend(-(call.personCredits ?? 0));
    book.sending = undefined;
    book.carry = result.carry;
    book.remaining = book.hold ? result.remaining : 0;
    book.spent = book.calls.reduce(
      (sum, call) => sum + call.credits + call.priceUsd * UNITS_PER_USD,
      0,
    );
    if (book.account !== book.app.principalId)
      void this.developer
        .spent(book.app.principalId, result.available + this.free(book))
        .catch((error) => this.logger.warn(`Top-up failed: ${error.message}`));
  }

  /** Every few seconds, and once more before the instance stops. */
  async flush(closing = false) {
    await Promise.all(
      [...this.books].map(async ([key, book]) => {
        if (book.calls.length || book.sending) await this.settle(book);
        // Holds last half an hour. Swap a long-lived one well before that.
        if (book.hold && Date.now() - book.hold.born > 900_000 && !closing)
          await this.one(book, () => this.setAside(book, 1)).catch((error) =>
            this.logger.warn(`Hold not renewed: ${error.message}`),
          );
        const idle = !book.held && !book.calls.length && !book.sending;
        if (!idle || (!closing && Date.now() - book.used < 60_000)) return;
        // Give back what a quiet app is not using.
        await this.one(book, async () => {
          if (book.held || book.calls.length || book.sending) return;
          const { hold } = book;
          book.hold = undefined;
          book.remaining = 0;
          if (hold) await this.credits.finalizeReservation(hold.id);
          if (Date.now() - book.used > 600_000) this.books.delete(key);
        }).catch((error) =>
          this.logger.warn(`Hold not returned: ${error.message}`),
        );
      }),
    );
  }

  // ── The owner's monthly budget ────────────────────────────────────────────

  private async checkBudget(app: App, book: Book) {
    const { monthlyBudget } = await this.capacity.capacity(app);
    if (monthlyBudget === null) return;
    if (!book.spentMonth || Date.now() - book.spentMonth.read > 30_000)
      book.spentMonth = await this.month(app, book);
    const used =
      book.account === app.principalId
        ? book.spentMonth.credits
        : book.spentMonth.usd;
    if (used < monthlyBudget) return;
    this.capacity.countRefusal(app, 'app_budget_reached');
    throw new HttpException(
      {
        code: 'app_budget_reached',
        message: 'This app has reached the monthly budget its owner set.',
      },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  private async month(app: App, book: Book) {
    const [row] = await this.db.execute(sql`
      select coalesce(sum(price_usd), 0) as usd, coalesce(sum(credits), 0) as credits from app_usage_hourly
      where project_id = ${app.projectId} and principal_id = ${app.principalId}
        and hour >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'`);
    const waiting = [...(book.sending ?? []), ...book.calls];
    return {
      usd: Number(row?.usd ?? 0) + waiting.reduce((sum, call) => sum + call.priceUsd, 0),
      credits: Number(row?.credits ?? 0) + waiting.reduce((sum, call) => sum + call.credits, 0),
      read: Date.now(),
    };
  }
}

function isUnpaid(error: unknown) {
  return (
    error instanceof HttpException &&
    error.getStatus() === HttpStatus.PAYMENT_REQUIRED
  );
}
