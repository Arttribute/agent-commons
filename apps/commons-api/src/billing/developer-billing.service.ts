import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import { CreditService } from '~/credit/credit.service';
import { balanceOf } from '~/credit/project-billing';
import { DatabaseService } from '~/modules/database/database.service';
import { BillingService } from './billing.service';
import { UNITS_PER_USD, marginFor } from './rate-card';
import { StripeProvider } from './stripe.provider';

export const topupLimits = { minUsd: 10, maxUsd: 5_000 };
export type AutoTopup = {
  enabled: boolean;
  /** Top up when the balance falls below this. */
  belowUsd: number;
  amountUsd: number;
  /** The most automatic top-ups may charge in a calendar month (UTC). */
  monthlyUsd: number;
};
type Owner = {
  principalId: string;
  workspaceId?: string | null;
  email?: string | null;
};
type Account = {
  active: boolean;
  paymentMethodId?: string;
  auto: AutoTopup;
  autoStopped?: string;
  /** Spent this month, for the volume price. */
  monthUsd: number;
};

/**
 * Prepaid, pay-as-you-go money for apps. The owner adds dollars, apps spend
 * them at the published rates, and the card is only charged again without the
 * owner present if they switched that on and within the monthly limit they set.
 */
@Injectable()
export class DeveloperBillingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeveloperBillingService.name);
  private readonly accounts = new Map<
    string,
    { value: Promise<Account>; expires: number }
  >();
  private readonly charging = new Set<string>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: DatabaseService,
    private readonly credits: CreditService,
    private readonly billing: BillingService,
    private readonly stripe: StripeProvider,
  ) {}

  onModuleInit() {
    if (!this.stripe.configured || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(
      () =>
        void this.reconcile().catch((error) =>
          this.logger.warn(`Top-up check failed: ${error.message}`),
        ),
      120_000,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  // ── The account ───────────────────────────────────────────────────────────

  account(principalId: string): Promise<Account> {
    const known = this.accounts.get(principalId);
    if (known && known.expires > Date.now()) return known.value;
    const value = this.read(principalId);
    this.accounts.set(principalId, { value, expires: Date.now() + 30_000 });
    value.catch(() => this.accounts.delete(principalId));
    if (this.accounts.size > 5_000)
      for (const [key, item] of this.accounts)
        if (item.expires < Date.now()) this.accounts.delete(key);
    return value;
  }

  /** As it is now. Nothing is remembered, so asking never delays a change. */
  async read(principalId: string): Promise<Account> {
    const [row] = await this.db.execute(sql`
      select active, payment_method_id, auto_enabled, auto_below_usd, auto_amount_usd, auto_monthly_usd, auto_stopped,
        (select coalesce(sum(price_usd), 0) from app_usage_hourly
         where principal_id = ${principalId} and price_usd > 0
           and hour >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') as month_usd
      from developer_account where principal_id = ${principalId}`);
    return {
      active: row?.active === true,
      paymentMethodId: (row?.payment_method_id as string | null) ?? undefined,
      auto: {
        enabled: row?.auto_enabled === true,
        belowUsd: Number(row?.auto_below_usd ?? 10),
        amountUsd: Number(row?.auto_amount_usd ?? 50),
        monthlyUsd: Number(row?.auto_monthly_usd ?? 200),
      },
      autoStopped: (row?.auto_stopped as string | null) ?? undefined,
      monthUsd: Number(row?.month_usd ?? 0),
    };
  }

  /**
   * Who pays for an app's calls. A developer balance, once there is one, pays
   * for everything. Until then calls use the owner's plan credits as before.
   */
  async payer(principalId: string) {
    const account = await this.account(principalId);
    return account.active
      ? {
          account: balanceOf(principalId),
          margin: marginFor(account.monthUsd),
        }
      : undefined;
  }

  /** What a dollar of provider cost comes to in balance units, rounded up. */
  units(costUsd: number, margin: number) {
    if (!Number.isFinite(costUsd) || costUsd <= 0) return 0;
    return Math.max(1, Math.ceil(costUsd * (1 + margin) * UNITS_PER_USD - 1e-6));
  }

  async overview(principalId: string) {
    const [account, balance, charges, cards, auto, receiptsTo] = await Promise.all([
      this.read(principalId),
      this.credits.developerBalance(principalId),
      this.db.execute(sql`
        select id, kind, amount_usd as "amountUsd", status, error, created_at as "createdAt"
        from developer_charge where principal_id = ${principalId}
          and (status <> 'pending' or created_at > now() - interval '1 day')
        order by created_at desc limit 24`),
      this.billing.listPaymentMethods(principalId).catch(() => ({
        defaultPaymentMethodId: null,
        paymentMethods: [],
      })),
      this.autoThisMonth(principalId),
      this.billing.contact(principalId),
    ]);
    return {
      active: account.active,
      receiptsTo,
      ...balance,
      monthUsd: account.monthUsd,
      autoTopup: {
        ...account.auto,
        usedThisMonthUsd: auto,
        stopped: account.autoStopped ?? null,
      },
      card:
        cards.paymentMethods.find((item) => item.id === account.paymentMethodId) ??
        null,
      limits: topupLimits,
      charges: Array.from(charges).filter((item) => item.status !== 'pending'),
    };
  }

  // ── Adding money ──────────────────────────────────────────────────────────

  private amount(value: unknown, min = topupLimits.minUsd, max = topupLimits.maxUsd) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
      throw new BadRequestException(`Choose a whole amount from $${min} to $${max.toLocaleString('en')}`);
    return value;
  }

  private settings(input: AutoTopup): AutoTopup {
    return {
      enabled: input?.enabled === true,
      belowUsd: this.amount(input?.belowUsd, 1, 10_000),
      amountUsd: this.amount(input?.amountUsd),
      monthlyUsd: this.amount(input?.monthlyUsd, input?.amountUsd ?? 10, 50_000),
    };
  }

  /** Stripe's own page takes the card. We only ever hold its reference. */
  async checkout(
    owner: Owner,
    input: { amountUsd: number; autoTopup?: AutoTopup },
  ): Promise<{ url: string }> {
    const amount = this.amount(input?.amountUsd);
    if (!this.stripe.configured)
      throw new ServiceUnavailableException('Payments are not set up here');
    const auto = input.autoTopup?.enabled ? this.settings(input.autoTopup) : undefined;
    const { balanceUsd } = await this.credits.developerBalance(owner.principalId);
    if (balanceUsd + amount > 100_000)
      throw new BadRequestException('Your balance is at its limit. Contact us for larger volumes.');
    const customer = await this.billing.getOrCreateCustomer(owner);
    const back = `${this.billing.appOrigin()}/developers?tab=billing`;
    const [charge] = await this.db.execute(sql`
      insert into developer_charge (principal_id, kind, amount_usd)
      values (${owner.principalId}, 'manual', ${amount}) returning id`);
    const session = await this.stripe.stripe.checkout.sessions.create({
      mode: 'payment',
      customer,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: amount * 100,
            product_data: {
              name: 'Agent Commons developer balance',
              description: 'Prepaid usage for your apps',
            },
          },
        },
      ],
      invoice_creation: { enabled: true },
      payment_intent_data: auto
        ? { setup_future_usage: 'off_session' }
        : undefined,
      success_url: `${back}&topup=success`,
      cancel_url: `${back}&topup=cancelled`,
      metadata: {
        kind: 'developer_topup',
        chargeId: String(charge!.id),
        principalId: owner.principalId,
        amountUsd: String(amount),
        ...(auto
          ? {
              autoBelowUsd: String(auto.belowUsd),
              autoAmountUsd: String(auto.amountUsd),
              autoMonthlyUsd: String(auto.monthlyUsd),
            }
          : {}),
        env: this.billing.appEnv(),
      },
    });
    if (!session.url) throw new BadRequestException('Failed to create checkout');
    await this.db.execute(sql`
      update developer_charge set stripe_ref = ${session.id} where id = ${String(charge!.id)}::uuid`);
    return { url: session.url };
  }

  /** Called by the verified Stripe webhook, and by reconcile if that is late. */
  async onCheckout(session: Stripe.Checkout.Session) {
    const data = session.metadata ?? {};
    if (data.kind !== 'developer_topup' || session.payment_status !== 'paid') return;
    const amount = Number(data.amountUsd);
    // Credit what Stripe says was paid, never what the metadata asks for.
    if (
      !data.principalId ||
      !data.chargeId ||
      session.currency !== 'usd' ||
      session.amount_total !== amount * 100
    )
      throw new Error(`Developer top-up ${session.id} does not match its payment`);
    let card: string | undefined;
    if (data.autoAmountUsd && session.payment_intent) {
      const id =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent.id;
      const intent = await this.stripe.stripe.paymentIntents.retrieve(id);
      card =
        typeof intent.payment_method === 'string'
          ? intent.payment_method
          : intent.payment_method?.id;
    }
    await this.paid(data.principalId, data.chargeId, amount, `stripe:${session.id}`);
    if (card)
      await this.db.execute(sql`
        update developer_account set payment_method_id = ${card}, auto_enabled = true, auto_stopped = null,
          auto_below_usd = ${Number(data.autoBelowUsd)}, auto_amount_usd = ${Number(data.autoAmountUsd)},
          auto_monthly_usd = ${Number(data.autoMonthlyUsd)}, updated_at = now()
        where principal_id = ${data.principalId}`);
    this.accounts.delete(data.principalId);
  }

  private async paid(principalId: string, chargeId: string, amountUsd: number, key: string) {
    await this.credits.grant({
      principalId: balanceOf(principalId),
      principalType: 'user',
      amount: amountUsd * UNITS_PER_USD,
      eventType: 'developer_topup',
      sourcePlatform: 'agent_commons',
      idempotencyKey: key,
      description: `Added $${amountUsd}`,
      metadata: { chargeId, amountUsd },
      createdBy: 'stripe',
    });
    await this.db.execute(sql`
      insert into developer_account (principal_id, active) values (${principalId}, true)
      on conflict (principal_id) do update set active = true, updated_at = now()`);
    await this.db.execute(sql`
      update developer_charge set status = 'paid', error = null, settled_at = coalesce(settled_at, now())
      where id = ${chargeId}::uuid`);
    this.accounts.delete(principalId);
  }

  // ── Automatic top-ups ─────────────────────────────────────────────────────

  async setAuto(owner: Owner, input: AutoTopup) {
    const auto = this.settings(input);
    const account = await this.read(owner.principalId);
    if (auto.enabled && !account.paymentMethodId)
      throw new HttpException(
        {
          code: 'card_needed',
          message: 'Add money once with automatic top-up switched on, so your card can be saved.',
        },
        HttpStatus.CONFLICT,
      );
    await this.db.execute(sql`
      insert into developer_account (principal_id, auto_enabled, auto_below_usd, auto_amount_usd, auto_monthly_usd)
      values (${owner.principalId}, ${auto.enabled}, ${auto.belowUsd}, ${auto.amountUsd}, ${auto.monthlyUsd})
      on conflict (principal_id) do update set auto_enabled = excluded.auto_enabled, auto_stopped = null,
        auto_below_usd = excluded.auto_below_usd, auto_amount_usd = excluded.auto_amount_usd,
        auto_monthly_usd = excluded.auto_monthly_usd, updated_at = now()`);
    this.accounts.delete(owner.principalId);
    return this.overview(owner.principalId);
  }

  /** Forgets the card, so nothing is charged until someone adds another. */
  async removeCard(owner: Owner) {
    const { paymentMethodId } = await this.read(owner.principalId);
    // Automatic top-ups stop first. Stripe may answer late, or not at all.
    await this.db.execute(sql`
      update developer_account set payment_method_id = null, auto_enabled = false, auto_stopped = null, updated_at = now()
      where principal_id = ${owner.principalId}`);
    this.accounts.delete(owner.principalId);
    if (paymentMethodId) await this.billing.forgetCard(owner.principalId, paymentMethodId);
    return this.overview(owner.principalId);
  }

  async setContact(owner: Owner, email: unknown) {
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email.trim()))
      throw new BadRequestException('Enter a valid email address');
    await this.billing.setContact(owner.principalId, email.trim());
    return this.overview(owner.principalId);
  }

  private async autoThisMonth(principalId: string) {
    const [row] = await this.db.execute(sql`
      select coalesce(sum(amount_usd), 0)::int as used from developer_charge
      where principal_id = ${principalId} and kind = 'auto' and status <> 'failed'
        and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'`);
    return Number(row?.used ?? 0);
  }

  /** Told after each batch of spending. Quick when there is nothing to do. */
  async spent(principalId: string, availableUnits: number) {
    const { auto, autoStopped, paymentMethodId } = await this.account(principalId);
    if (
      !auto.enabled ||
      autoStopped ||
      !paymentMethodId ||
      availableUnits >= auto.belowUsd * UNITS_PER_USD ||
      this.charging.has(principalId)
    )
      return;
    this.charging.add(principalId);
    try {
      await this.topUp(principalId);
    } finally {
      this.charging.delete(principalId);
    }
  }

  private async topUp(principalId: string) {
    // One instance wins, and the row exists before the card is touched.
    const claim = await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${'topup:' + principalId}, 0))`,
      );
      const [row] = await tx.execute(sql`
        select a.auto_amount_usd as amount, a.auto_monthly_usd as cap, a.auto_below_usd as below, a.payment_method_id as card,
          (select coalesce(c.balance - c.reserved, 0) from credit_account c where c.principal_id = ${balanceOf(principalId)}) as available,
          exists(select 1 from developer_charge d where d.principal_id = a.principal_id and d.kind = 'auto'
            and d.status = 'pending') as waiting,
          (select coalesce(sum(d.amount_usd), 0)::int from developer_charge d where d.principal_id = a.principal_id
            and d.kind = 'auto' and d.status <> 'failed'
            and d.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') as used
        from developer_account a
        where a.principal_id = ${principalId} and a.auto_enabled and a.auto_stopped is null and a.payment_method_id is not null`);
      if (!row || row.waiting || Number(row.available) >= Number(row.below) * UNITS_PER_USD)
        return undefined;
      const amount = Math.min(Number(row.amount), Number(row.cap) - Number(row.used));
      // The limit stops charges until next month without switching anything off.
      if (amount < topupLimits.minUsd) return undefined;
      const [charge] = await tx.execute(sql`
        insert into developer_charge (principal_id, kind, amount_usd) values (${principalId}, 'auto', ${amount}) returning id`);
      return { id: String(charge!.id), amount, card: String(row.card) };
    });
    if (claim) await this.charge(principalId, claim);
  }

  /** Safe to repeat: Stripe answers the same charge ID with the same payment. */
  private async charge(
    principalId: string,
    claim: { id: string; amount: number; card: string },
  ) {
    try {
      const customer = await this.billing.getOrCreateCustomer({ principalId });
      const intent = await this.stripe.stripe.paymentIntents.create(
        {
          amount: claim.amount * 100,
          currency: 'usd',
          customer,
          payment_method: claim.card,
          off_session: true,
          confirm: true,
          description: 'Agent Commons developer balance, automatic top-up',
          metadata: {
            kind: 'developer_auto_topup',
            chargeId: claim.id,
            principalId,
            env: this.billing.appEnv(),
          },
        },
        { idempotencyKey: `developer-topup:${claim.id}` },
      );
      await this.db.execute(sql`
        update developer_charge set stripe_ref = ${intent.id} where id = ${claim.id}::uuid`);
      if (intent.status === 'succeeded') {
        await this.paid(principalId, claim.id, claim.amount, `stripe:${intent.id}`);
        this.logger.log(`Automatic top-up of $${claim.amount} added`);
      } else if (intent.status !== 'processing')
        await this.stop(principalId, claim.id, 'Your bank asked for confirmation');
    } catch (error) {
      const failure = error as Stripe.errors.StripeError;
      // A refused card is final. After a lost connection we ask again later.
      if (failure.type === 'StripeCardError')
        await this.stop(principalId, claim.id, 'Your card was declined');
      else if (
        failure.type === 'StripeInvalidRequestError' ||
        failure.type === 'StripeIdempotencyError'
      )
        await this.stop(principalId, claim.id, 'The saved card could not be used');
      else this.logger.warn(`Top-up ${claim.id} is unconfirmed: ${failure.message}`);
    }
  }

  private async stop(principalId: string, chargeId: string, reason: string) {
    await this.db.execute(sql`
      update developer_charge set status = 'failed', error = ${reason}, settled_at = now() where id = ${chargeId}::uuid`);
    await this.db.execute(sql`
      update developer_account set auto_stopped = ${reason}, updated_at = now() where principal_id = ${principalId}`);
    this.accounts.delete(principalId);
    this.logger.warn(`Automatic top-up stopped: ${reason}`);
  }

  /** Finish payments whose reply or webhook never arrived. */
  async reconcile() {
    const rows = await this.db.execute(sql`
      select id, principal_id, kind, amount_usd, stripe_ref, created_at from developer_charge
      where status = 'pending' and created_at < now() - interval '2 minutes' and created_at > now() - interval '3 days'
      order by created_at limit 20`);
    for (const row of rows) {
      const id = String(row.id);
      const principalId = String(row.principal_id);
      const ref = row.stripe_ref ? String(row.stripe_ref) : undefined;
      try {
        if (row.kind === 'manual') {
          if (!ref) continue;
          const session = await this.stripe.stripe.checkout.sessions.retrieve(ref);
          if (session.payment_status === 'paid') await this.onCheckout(session);
          else if (session.status === 'expired')
            await this.db.execute(sql`delete from developer_charge where id = ${id}::uuid and status = 'pending'`);
          continue;
        }
        if (!ref) {
          // Stripe remembers a charge ID for a day.
          const { paymentMethodId } = await this.read(principalId);
          if (paymentMethodId && Date.now() - new Date(String(row.created_at)).getTime() < 82_800_000)
            await this.charge(principalId, { id, amount: Number(row.amount_usd), card: paymentMethodId });
          else await this.stop(principalId, id, 'The payment did not go through');
          continue;
        }
        const intent = await this.stripe.stripe.paymentIntents.retrieve(ref);
        if (intent.status === 'succeeded')
          await this.paid(principalId, id, Number(row.amount_usd), `stripe:${intent.id}`);
        else if (intent.status !== 'processing')
          await this.stop(principalId, id, 'The payment did not go through');
      } catch (error) {
        this.logger.warn(`Charge ${id} still open: ${(error as Error).message}`);
      }
    }
  }
}
