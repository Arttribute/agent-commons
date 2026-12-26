import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { EMPTY, Observable, map } from 'rxjs';
import { chargedTo, sendRetryAfter } from '~/credit/project-billing';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';
import { AgentService } from './agent.service';
import { restrictedPartner, type PartnerStreamEvent } from './partner-turn';

type StreamRequest = Request & {
  principal?: ApiKeyPrincipal;
  partnerStream?: Observable<PartnerStreamEvent>;
};

/**
 * Checks, waits for a place and sets money aside before Nest opens the event
 * stream. Nest sends a 201 as soon as a handler takes longer than a moment, so
 * from inside the handler a busy or unpaid app could not get its 429 or 402.
 */
@Injectable()
export class PartnerStreamGuard implements CanActivate {
  constructor(private readonly agent: AgentService) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<StreamRequest>();
    const { principal } = req;
    if (!principal || !restrictedPartner(principal)) return true;
    try {
      req.partnerStream = await chargedTo(principal, () =>
        this.agent.streamPartnerTurn(principal, req.body),
      );
    } catch (error) {
      sendRetryAfter(context.switchToHttp().getResponse<Response>(), error);
      throw error;
    }
    return true;
  }
}

/** The opened answer. If the caller has left, it is stopped and settled. */
export function openedStream(req: StreamRequest) {
  const stream = req.partnerStream;
  if (!stream) return undefined;
  if (req.socket?.destroyed) {
    stream.subscribe({ error: () => undefined }).unsubscribe();
    return EMPTY;
  }
  return stream.pipe(map((data) => ({ data })));
}
