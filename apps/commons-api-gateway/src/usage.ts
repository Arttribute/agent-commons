import type { GatewayPrincipal } from "./auth.js";

export type UsageEvent = {
  requestId: string;
  principal: GatewayPrincipal;
  service: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  responseBytes: number | null;
};

const most = 20_000;
const together = 500;
let waiting: object[] = [];
let timer: NodeJS.Timeout | undefined;
let sending: Promise<void> | undefined;

/**
 * Request telemetry, sent together about once a second. One call per request
 * would double the work identity does for a busy app. It never holds up or
 * breaks an API request, and never carries what was asked.
 */
export function recordUsage({ principal, ...event }: UsageEvent) {
  if (waiting.length >= most) return;
  waiting.push({
    ...event,
    projectId: principal.projectId,
    workspaceId: principal.workspaceId,
    actorId: principal.actorId,
    actorType: principal.actorType,
  });
  if (waiting.length >= together) void flushUsage();
  else timer ??= setTimeout(() => void flushUsage(), 1_000).unref();
}

export async function flushUsage() {
  clearTimeout(timer);
  timer = undefined;
  // One at a time. Whatever arrives meanwhile goes in the next round.
  if (sending) return sending;
  sending = (async () => {
    while (waiting.length) {
      const events = waiting.slice(0, together);
      waiting = waiting.slice(together);
      await send(events);
    }
  })().finally(() => (sending = undefined));
  return sending;
}

async function send(events: object[]) {
  const url = process.env.COMMONS_IDENTITY_PLATFORM_URL;
  const secret = process.env.COMMONS_GATEWAY_INTERNAL_SECRET;
  if (!url || !secret) return;
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/internal/usage`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-commons-internal-secret": secret,
      },
      signal: AbortSignal.timeout(5_000),
      redirect: "error",
      body: JSON.stringify({ events }),
    });
    await response.body?.cancel();
  } catch {
    // Telemetry only. Charges are recorded by the API itself.
  }
}
