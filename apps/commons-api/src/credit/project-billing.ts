import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';

type Origin = { projectId: string; workspaceId: string; principalId: string };
const origin = new AsyncLocalStorage<Origin>();

// The auth guard has verified the gateway signature. A Nest interceptor
// scopes the context to this subscription, including asynchronous model calls.
export class ProjectBillingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();
    const p = context
      .switchToHttp()
      .getRequest<{ principal?: ApiKeyPrincipal }>().principal;
    if (p?.authMethod !== 'gateway' || !p.projectId || !p.workspaceId)
      return next.handle();
    const attribution = {
      principalId: p.principalId,
      workspaceId: p.workspaceId,
      projectId: p.projectId,
    };
    return new Observable((subscriber) =>
      origin.run(attribution, () => next.handle().subscribe(subscriber)),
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
    source.principalId === principalId
  )
    metadata.commonsBilling = source;
  return metadata;
}
