import { BadRequestException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { EncryptionService } from '~/modules/encryption';
import { safeFetch } from '~/utils/safe-fetch';
import { providerBytes } from './provider-json';
import { otterClients, tldvClients } from './registered-clients';

export const connectorAgent = 'Agent Commons OAuth Client/1.0 (+https://www.agentcommons.io)';

const realm = 'https://keycloak.tldv.io/realms/mcp.tldv.io/protocol/openid-connect';
const clerk = 'https://higgsfield.ai/_clerk/oauth';
const granola = 'https://mcp-auth.granola.ai/oauth2';
export const signedProviders = {
  linear: { name: 'Linear', preset: 'mcp:linear', scope: 'read', resource: 'https://mcp.linear.app/mcp',
    authorize: 'https://mcp.linear.app/authorize', token: 'https://mcp.linear.app/token', revoke: 'https://mcp.linear.app/token' },
  granola: { name: 'Granola', preset: 'meeting:granola', scope: 'mcp offline_access', resource: 'https://mcp.granola.ai/mcp',
    authorize: granola + '/authorize', token: granola + '/token', revoke: granola + '/revoke' },
  fireflies: { name: 'Fireflies', preset: 'meeting:fireflies', scope: 'profile', resource: 'https://api.fireflies.ai/mcp',
    authorize: 'https://api.fireflies.ai/authorize', token: 'https://api.fireflies.ai/token', revoke: 'https://api.fireflies.ai/revoke' },
  otter: { name: 'Otter', preset: 'meeting:otter', scope: 'conversations:read', resource: 'https://mcp.otter.ai/',
    authorize: 'https://otter.ai/oauth2/authorize', token: 'https://otter.ai/oauth/token', revoke: 'https://otter.ai/oauth/revoke' },
  tldv: { name: 'tl;dv', preset: 'meeting:tldv', scope: 'mcp:tools', resource: 'https://mcp.tldv.io/',
    authorize: realm + '/auth', token: realm + '/token', revoke: realm + '/revoke' },
  higgsfield: { name: 'Higgsfield', preset: 'media:higgsfield', scope: 'openid offline_access', resource: 'https://mcp.higgsfield.ai/mcp',
    authorize: clerk + '/authorize', token: clerk + '/token', revoke: clerk + '/token/revoke' },
} as const;
export type SignedProvider = keyof typeof signedProviders;
export const isSignedProvider = (key: unknown): key is SignedProvider => typeof key === 'string' && Object.hasOwn(signedProviders, key);
const reject = () => new BadRequestException('Check the selected account and reconnect in Studio.');
const validToken = (s: unknown): s is string => typeof s === 'string' && /^[\x21-\x7e]{1,16384}$/.test(s);
type Pending = { owner: string; agent: string; provider: SignedProvider; callback: string; state: string; verifier: string; until: number };
export type PrivateGrant = {
  provider: SignedProvider; linkedBy: string; agent: string; access: string; refresh?: string; expires: number;
};

function client(provider: SignedProvider) {
  const site = process.env.APP_ORIGIN?.replace(/\/$/, '');
  if (site !== 'https://www.agentcommons.io' && site !== 'https://staging.agentcommons.io') throw reject();
  const path = site + '/api/connections/' + provider;
  const registered = provider === 'otter' ? otterClients : provider === 'tldv' ? tldvClients : undefined;
  const siteKey = site.startsWith('https://www.') ? 'www' : 'staging';
  return { callback: path + '/callback', id: registered?.[siteKey] ?? path + '/client' };
}

export function startSignIn(encryption: EncryptionService, owner: string, agent: string, provider: SignedProvider) {
  const { callback, id } = client(provider);
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const session: Pending = { owner, agent, provider, callback, state, verifier, until: Date.now() + 600_000 };
  const ticket = Buffer.from(JSON.stringify(encryption.encrypt(JSON.stringify(session)))).toString('base64url');
  const target = signedProviders[provider];
  const query = new URLSearchParams({
    client_id: id, redirect_uri: callback, response_type: 'code', resource: target.resource,
    scope: target.scope, state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  return { ticket, authorizationUrl: target.authorize + '?' + query };
}

export function verifySignIn(encryption: EncryptionService, owner: string, agent: string, provider: SignedProvider, input: Record<string, unknown>) {
  try {
    const { code, ticket, state } = input;
    if (!validToken(code) || code.length > 4096 || typeof ticket !== 'string' || ticket.length > 3500 ||
        typeof state !== 'string' || state.length !== 43) throw reject();
    const sealed = JSON.parse(Buffer.from(ticket, 'base64url').toString('utf8'));
    const session: Pending = JSON.parse(encryption.decrypt(sealed.encryptedValue, sealed.iv, sealed.tag));
    if (session.owner !== owner || session.agent !== agent || session.provider !== provider || session.state !== state ||
        !(session.until > Date.now()) || session.callback !== client(provider).callback || !session.verifier) throw reject();
    return { code, code_verifier: session.verifier, redirect_uri: session.callback, grant_type: 'authorization_code' };
  } catch { throw reject(); }
}

export async function exchangeGrant(provider: SignedProvider, linkedBy: string, agent: string, form: Record<string, string>): Promise<PrivateGrant> {
  const target = signedProviders[provider];
  try {
    const res = await safeFetch(target.token, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': connectorAgent, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ ...form, client_id: client(provider).id, resource: target.resource }).toString(),
    });
    const payload = JSON.parse((await providerBytes(res, 65_536)).toString('utf8'));
    if (!validToken(payload.access_token) || (payload.token_type && String(payload.token_type).toLowerCase() !== 'bearer')) throw reject();
    if (payload.scope !== undefined) {
      const granted = String(payload.scope).split(/[,\s]+/);
      if (provider === 'linear' && (!granted.includes('read') || granted.includes('write'))) throw reject();
      if (provider === 'otter' && !granted.includes('conversations:read')) throw reject();
    }
    const ttl = Number(payload.expires_in ?? 3600);
    if (!Number.isFinite(ttl) || ttl < 1 || ttl > 31_536_000) throw reject();
    return { provider, linkedBy, agent, access: payload.access_token,
      refresh: validToken(payload.refresh_token) ? payload.refresh_token : form.refresh_token,
      expires: Date.now() + ttl * 1000 };
  } catch { throw reject(); }
}

// Local deletion always takes priority. A provider outage must not strand a grant.
export async function revokeGrant(grant: PrivateGrant) {
  if (!isSignedProvider(grant?.provider)) return;
  const target = signedProviders[grant.provider];
  try {
    const res = await safeFetch(target.revoke, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': connectorAgent, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: grant.refresh || grant.access, client_id: client(grant.provider).id,
        token_type_hint: grant.refresh ? 'refresh_token' : 'access_token' }).toString(),
    });
    await res.body?.cancel();
  } catch { /* No tokens or raw provider responses in logs. */ }
}
