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

/**
 * An app that pays from a balance grows past its plan by itself: its limits rise
 * with everything its owner has paid in. Steps above APP_MOST_ANSWERS wait until
 * there are servers for them (docs/billing/app-capacity.md).
 */
const steps = [
  { paidUsd: 0, answersAtOnce: 60, requestsPerMinute: 2_400 },
  { paidUsd: 100, answersAtOnce: 150, requestsPerMinute: 6_000 },
  { paidUsd: 500, answersAtOnce: 500, requestsPerMinute: 20_000 },
  { paidUsd: 2_500, answersAtOnce: 1_000, requestsPerMinute: 40_000 },
  { paidUsd: 10_000, answersAtOnce: 2_500, requestsPerMinute: 100_000 },
];
export type GrowthStep = (typeof steps)[number];
/** What an app with these limits has grown to, and the next step past that. */
export function growth(limits: AppLimits, paidUsd: number) {
  const open = steps.filter((step) => step.answersAtOnce <= setting('APP_MOST_ANSWERS', 500));
  const reached = open.filter((step) => step.paidUsd <= paidUsd).at(-1);
  const now = {
    ...limits,
    answersAtOnce: Math.max(limits.answersAtOnce, reached?.answersAtOnce ?? 0),
    requestsPerMinute: Math.max(limits.requestsPerMinute, reached?.requestsPerMinute ?? 0),
  };
  const next = open.find(
    (step) => step.paidUsd > paidUsd && step.answersAtOnce > now.answersAtOnce,
  );
  return { now, next: next ?? null };
}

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
