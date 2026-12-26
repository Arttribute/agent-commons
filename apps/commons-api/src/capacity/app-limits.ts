import { HttpException, HttpStatus } from '@nestjs/common';
import type { PlanKey } from '~/billing/plan-catalog';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';

/** Someone's product built on Agent Commons: a project credential. */
export type App = {
  projectId: string;
  principalId: string;
  workspaceId?: string | null;
  /** Opaque ID the app sent for the person it is serving. */
  endUser?: string;
  requestId?: string;
};

export type AppLimits = {
  /** Answers being written at the same time, across every API instance. */
  answersAtOnce: number;
  requestsPerMinute: number;
  /** The same two limits for one person using the app. */
  userAnswersAtOnce: number;
  userRequestsPerMinute: number;
};

// One person needs the same headroom whatever the size of the app. Credits,
// not these limits, decide how much an app can spend.
const person = { userAnswersAtOnce: 4, userRequestsPerMinute: 120 };
export const planLimits: Record<PlanKey, AppLimits> = {
  free: { answersAtOnce: 20, requestsPerMinute: 600, ...person },
  plus: { answersAtOnce: 60, requestsPerMinute: 2_400, ...person },
  pro: { answersAtOnce: 150, requestsPerMinute: 6_000, ...person },
  max: { answersAtOnce: 500, requestsPerMinute: 20_000, ...person },
};

export const limitNames = [
  'answersAtOnce',
  'requestsPerMinute',
  'userAnswersAtOnce',
  'userRequestsPerMinute',
] as const;

export function appOf(principal?: ApiKeyPrincipal): App | undefined {
  if (
    principal?.authMethod !== 'gateway' ||
    !principal.projectId ||
    !principal.principalId
  )
    return undefined;
  return {
    projectId: principal.projectId,
    principalId: principal.principalId,
    workspaceId: principal.workspaceId,
    ...(principal.endUser ? { endUser: principal.endUser } : {}),
  };
}

/** A header an app sets on its server. An email or a name does not fit. */
export const endUserHeader = 'commons-end-user';
export function readEndUser(value: unknown): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value))
    throw new HttpException(
      {
        code: 'invalid_end_user',
        message:
          'commons-end-user takes 1 to 64 letters, digits, dashes or underscores. Send an opaque ID, never a name or an email address.',
      },
      HttpStatus.BAD_REQUEST,
    );
  return value;
}

/** Turned away for now. retryAfter is in seconds. */
export function refused(
  code: string,
  message: string,
  retryAfter: number,
  details: Record<string, unknown> = {},
  status = HttpStatus.TOO_MANY_REQUESTS,
) {
  return new HttpException(
    { statusCode: status, code, message, retryAfter, ...details },
    status,
  );
}

export function setting(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
