import { AsyncLocalStorage } from 'node:async_hooks';
import type { Response } from 'express';
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';

type Origin = { projectId: string; workspaceId: string; principalId: string };
type Request = Origin & { endUser?: string; requestId?: string };
const origin = new AsyncLocalStorage<Request>();

/** The app this request came from, for metering. */
export function billedApp() {
  return origin.getStore();
}

/** Apps can pay from a dollar balance held beside the owner's plan credits. */
export const balancePrefix = 'dev:';
export const balanceOf = (principalId: string) => balancePrefix + principalId;
export const sameOwner = (account: string) =>
  account.slice(balancePrefix.length);
export const isBalance = (principalId: string) =>
  principalId.startsWith(balancePrefix);

/**
 * A team workspace owns things under its own ID. It has no plan, so its balance
 * also pays for what its agents do by themselves, such as scheduled tasks.
 */
export const isTeam = (principalId?: string | null) =>
  Boolean(principalId?.startsWith('wsp_'));

/** Whether this owner's developer balance pays for the work at hand. */
export const paysByUse = (principalId: string) =>
  isTeam(principalId) || origin.getStore()?.principalId === principalId;

export function sendRetryAfter(
  res: { headersSent?: boolean; setHeader?: (n: string, v: string) => unknown } | undefined,
  error: unknown,
) {
  const body = (error as { getResponse?: () => unknown })?.getResponse?.();
  const wait = (body as { retryAfter?: unknown } | undefined)?.retryAfter;
  if (typeof wait === 'number' && res?.setHeader && !res.headersSent)
    res.setHeader('Retry-After', String(wait));
}

function attributionOf(p?: ApiKeyPrincipal): Request | undefined {
  if (p?.authMethod !== 'gateway' || !p.projectId || !p.workspaceId)
    return undefined;
  return {
    principalId: p.principalId,
    workspaceId: p.workspaceId,
    projectId: p.projectId,
    ...(p.endUser ? { endUser: p.endUser } : {}),
    ...(p.requestId ? { requestId: p.requestId } : {}),
  };
}

/** For work a guard starts, before the interceptor below is in place. */
export function chargedTo<T>(principal: ApiKeyPrincipal, work: () => T): T {
  const attribution = attributionOf(principal);
  return attribution ? origin.run(attribution, work) : work();
}

// The auth guard has verified the gateway signature. A Nest interceptor
// scopes the context to this subscription, including asynchronous model calls.
export class ProjectBillingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();
    const attribution = attributionOf(
      context.switchToHttp().getRequest<{ principal?: ApiKeyPrincipal }>()
        .principal,
    );
    if (!attribution) return next.handle();
    const res = context.switchToHttp().getResponse<Response>();
    return new Observable((subscriber) =>
      origin.run(attribution, () =>
        next
          .handle()
          .pipe(tap({ error: (error) => sendRetryAfter(res, error) }))
          .subscribe(subscriber),
      ),
    );
  }
}

// Stamp new reservations and direct debits. Captures inherit only the
// reservation's trusted attribution, even when a different worker settles it.
export function attributed(
  principalId: string,
  fields?: Record<string, unknown> | null,
  reservation?: { metadata?: unknown },
) {
  const metadata = { ...fields };
  delete metadata.commonsBilling;
  const source = reservation
    ? (reservation.metadata as { commonsBilling?: Origin } | null)
        ?.commonsBilling
    : origin.getStore();
  if (
    source?.projectId &&
    source.workspaceId &&
    (source.principalId === principalId ||
      balanceOf(source.principalId) === principalId)
  ) {
    const { projectId, workspaceId, principalId: owner } = source;
    metadata.commonsBilling = { projectId, workspaceId, principalId: owner };
    const user = reservation
      ? (reservation.metadata as { endUser?: string }).endUser
      : origin.getStore()?.endUser;
    if (user) metadata.endUser = user;
    const request = reservation
      ? (reservation.metadata as { requestId?: string }).requestId
      : origin.getStore()?.requestId;
    if (request) metadata.requestId = request;
  }
  return metadata;
}

// An agent computer outlives its wake request. Stamp the private instance
// metadata only at the start of a new paid window, never on an attachment.
// A personal wake clears the previous payer even on the same persistent disk.
export function computerWindow(
  owner: string | null | undefined,
  workspace: string | null | undefined,
  previous: unknown,
): Record<string, unknown> {
  const metadata: Record<string, unknown> =
    previous && typeof previous === 'object' && !Array.isArray(previous)
      ? { ...previous }
      : {};
  delete metadata.commonsBilling;
  const payer = origin.getStore();
  if (payer && payer.principalId === owner && payer.workspaceId === workspace)
    metadata.commonsBilling = {
      principalId: payer.principalId,
      workspaceId: payer.workspaceId,
      projectId: payer.projectId,
    };
  return metadata;
}

// Only the saved window can identify the project. Resource changes can be
// settled from a different API request while ordinary ticks have no request.
export function meteredProject(instance: {
  ownerUserId: string;
  workspaceId?: string | null;
  metadata?: unknown;
}): Record<string, unknown> {
  const source = (instance.metadata as { commonsBilling?: Origin } | null)
    ?.commonsBilling;
  if (
    !source ||
    typeof source.projectId !== 'string' ||
    !source.projectId ||
    !instance.workspaceId ||
    source.workspaceId !== instance.workspaceId ||
    source.principalId !== instance.ownerUserId
  )
    return {};
  const { projectId, workspaceId, principalId } = source;
  return { commonsBilling: { projectId, workspaceId, principalId } };
}
