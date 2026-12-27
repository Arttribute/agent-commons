import { ensureAccessToken, loadConfig, saveConfig, type AgcConfig, type PendingSignIn } from './config.js';

const CLI_SCOPES = [
  'openid', 'profile', 'email', 'offline_access', 'activity:read',
  'agents:create', 'agents:read', 'agents:write', 'agents:run',
  'compute:read', 'compute:write', 'usage:read',
].join(' ');

export type SignInTarget = { apiUrl: string; identityUrl: string; clientId: string };

/** The addresses in use, from flags, the environment or the last sign-in. */
export function signInTarget(cfg: AgcConfig = loadConfig()): SignInTarget {
  return { apiUrl: cfg.apiUrl, identityUrl: cfg.identityUrl!.replace(/\/$/, ''), clientId: cfg.identityClientId! };
}

const read = <T>(response: Response) => response.json().catch(() => ({})) as Promise<T>;

/**
 * Ask Commons Identity for a one-time code. A request that is still open is
 * used again, so a command that was cut short can be run again and the link the
 * person already has keeps working.
 */
export async function beginSignIn(target: SignInTarget): Promise<PendingSignIn> {
  const open = loadConfig().pendingSignIn;
  if (open && open.identityUrl === target.identityUrl && open.clientId === target.clientId && open.expiresAt > Date.now() + 60_000)
    return open;
  const response = await fetch(`${target.identityUrl}/api/auth/device/code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: target.clientId, scope: CLI_SCOPES }),
  });
  const device = await read<{
    device_code?: string; user_code?: string; verification_uri?: string; verification_uri_complete?: string;
    expires_in?: number; interval?: number; error?: string; error_description?: string;
  }>(response);
  if (!response.ok || !device.device_code || !device.user_code)
    throw new Error(device.error_description ?? device.error ?? `Could not start Commons sign-in (${response.status}).`);
  const pending: PendingSignIn = {
    identityUrl: target.identityUrl,
    clientId: target.clientId,
    deviceCode: device.device_code,
    userCode: device.user_code,
    url: device.verification_uri_complete ??
      `${device.verification_uri ?? `${target.identityUrl}/device`}?user_code=${encodeURIComponent(device.user_code)}`,
    expiresAt: Date.now() + (device.expires_in ?? 600) * 1000,
    intervalMs: Math.max(device.interval ?? 5, 1) * 1000,
  };
  saveConfig({ pendingSignIn: pending });
  return pending;
}

/** Look once. Returns the session when the person has approved, or null while they have not. */
export async function checkSignIn(pending: PendingSignIn): Promise<string | null> {
  const response = await fetch(`${pending.identityUrl}/api/auth/device/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: pending.deviceCode,
      client_id: pending.clientId,
    }),
  });
  const token = await read<{ access_token?: string; error?: string; error_description?: string }>(response);
  if (response.ok && token.access_token) return token.access_token;
  if (token.error === 'authorization_pending') return null;
  if (token.error === 'slow_down') {
    pending.intervalMs += 1_000;
    return null;
  }
  saveConfig({ pendingSignIn: undefined });
  throw new Error(
    token.error === 'access_denied' ? 'The request was declined in the browser.'
      : token.error === 'expired_token' ? 'The sign-in request expired. Run the command again for a new link.'
        : token.error_description ?? token.error ?? 'Commons sign-in failed.',
  );
}

export async function waitForSignIn(pending: PendingSignIn): Promise<string> {
  while (Date.now() < pending.expiresAt) {
    await new Promise((resolve) => setTimeout(resolve, pending.intervalMs));
    const token = await checkSignIn(pending);
    if (token) return token;
  }
  saveConfig({ pendingSignIn: undefined });
  throw new Error('The sign-in request expired before it was approved.');
}

export async function finishSignIn(target: SignInTarget, sessionToken: string): Promise<AgcConfig> {
  saveConfig({
    apiUrl: target.apiUrl,
    identityUrl: target.identityUrl,
    identityClientId: target.clientId,
    sessionToken,
    accessToken: undefined,
    accessTokenExpiresAt: undefined,
    apiKey: undefined,
    pendingSignIn: undefined,
  });
  return ensureAccessToken();
}
