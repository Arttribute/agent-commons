import { createHash, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { ApiKeyPrincipal } from './api-key.service';

type Actor = Omit<ApiKeyPrincipal, 'authMethod'> & {
  authMethod?: ApiKeyPrincipal['authMethod'] | 'management_key';
};

const sensitiveRead =
  /^(Auth|OAuth|Operations|ToolKey|ToolPermission|ConnectedApps|WorkspaceLogs|Log|Wallet|AgentTools)Controller$/;
const methods = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

// Stable, purpose-specific pseudonyms allow operators to correlate activity
// without copying account addresses, project IDs or caller-supplied IDs to logs.
function reference(value?: string | null) {
  return value
    ? createHash('sha256')
        .update('commons-audit-v1:')
        .update(value)
        .digest('hex')
        .slice(0, 32)
    : undefined;
}

/** Called before authentication so denied requests are observable too.
 * Controller and handler come from Nest's execution context, never the URL.
 * No request body, headers, response data or stream frames are inspected. */
export function monitorAccess(
  req: Request & { principal?: Actor },
  res: Response,
  controller: string,
  handler: string,
  isPublic: boolean,
  write: (line: string) => void = (line) => console.info(line),
) {
  if (controller === 'AppController' && handler === 'getHealth') return;
  if (!isPublic) res.setHeader('Cache-Control', 'private, no-store');
  const method = methods.has(req.method) ? req.method : 'OTHER';
  const read = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
  const started = performance.now();
  // Node emits close on both completion and disconnect, even for SSE. Never
  // buffer the response or record a successful mutation for an aborted stream.
  res.once('close', () => {
    try {
      const actor = req.principal;
      const status = res.writableFinished ? res.statusCode : null;
      let event: string | undefined;
      if (status === 401 || status === 403) event = 'access_denied';
      else if (status === 429) event = 'rate_limited';
      else if (status !== null && status >= 500) event = 'service_error';
      else if (actor?.authMethod === 'management_key') event = 'management_access';
      else if (sensitiveRead.test(controller)) event = 'sensitive_access';
      else if (!read && !isPublic) event = 'write_request';
      if (!event) return;
      write(
        JSON.stringify({
          securityEvent: event,
          service: 'api',
          at: new Date().toISOString(),
          eventId: randomUUID(),
          requestRef: reference(actor?.requestId),
          operation: controller + '.' + handler,
          method,
          status,
          durationMs: Math.round(performance.now() - started),
          outcome:
            status === null
              ? 'disconnected'
              : status >= 400
                ? 'failed'
                : 'completed',
          actorType: actor?.principalType,
          authMethod: actor?.authMethod,
          actorRef: reference(actor?.principalId),
          workspaceRef: reference(actor?.workspaceId),
          projectRef: reference(actor?.projectId),
        }),
      );
    } catch {
      // A failed log sink must not crash the API or expose the original data.
      process.emitWarning('Security event delivery failed', 'AuditWarning');
    }
  });
}
