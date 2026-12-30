import { sql, type SQLWrapper } from 'drizzle-orm';
import { balancePrefix } from '~/credit/project-billing';

/** The unique usage key is the same one UsageService settles. Read actual
 * debits so rounding, BYOK and previous rates are reflected in history.
 * Developer balance entries are denominated in a different unit. */
export const chargedCredits = (eventId: SQLWrapper) => sql<number>`
  coalesce((
    select -debit.amount from credit_ledger_entry debit
    where debit.idempotency_key = 'usage:' || ${eventId}::text
      and debit.direction = 'debit' and debit.voided_at is null
      and debit.currency = 'credits' and debit.principal_id not like ${balancePrefix + '%'}
  ), 0)`.mapWith(Number);

// Drizzle can emit an unqualified trace_id for a single-table query.
// Give the inner column its own name so it cannot hide the outer reference.
export const traceCredits = (traceId: SQLWrapper) => sql<number>`
  (select coalesce(sum(${chargedCredits(sql`u.event_id`)}), 0)
   from (select event_id, trace_id as usage_trace from usage_event) u
   where u.usage_trace = ${traceId})`.mapWith(Number);
