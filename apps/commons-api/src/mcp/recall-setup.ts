import { BadRequestException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { EncryptionService } from '~/modules/encryption';
import { safeFetch } from '~/utils/safe-fetch';
import { providerBytes } from './provider-json';
import { recallClients } from './recall-clients';
import { meetingConfig, workspaceSecret } from './meeting-tools';

const scope = 'mcp.dev.api_keys.create mcp.dev.credentials.read';
const badSetup = () => new BadRequestException('Check your Recall workspace and region, then reconnect.');
type Setup = { owner: string; agent: string; region: string; verifier: string; state: string; until: number; callback: string };

function endpoints(region: string) {
  const env = process.env.APP_ENV;
  if ((env !== 'production' && env !== 'staging') || typeof region !== 'string' ||
      !Object.hasOwn(recallClients[env], region)) throw badSetup();
  return {
    client: recallClients[env][region as keyof typeof recallClients.staging],
    callback: 'https://' + (env === 'production' ? 'www' : 'staging') + '.agentcommons.io/api/meetings/recall',
    origin: 'https://' + region + '.recall.ai',
  };
}

// The opaque ticket travels only in a short-lived HttpOnly browser cookie.
// Recall consumes the code once. No OAuth access or refresh token is saved.
export function beginRecall(encryption: EncryptionService, owner: string, agent: string, region: string) {
  const { client, callback, origin } = endpoints(region);
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const session: Setup = { owner, agent, region, verifier, state, until: Date.now() + 600_000, callback };
  const ticket = Buffer.from(JSON.stringify(encryption.encrypt(JSON.stringify(session)))).toString('base64url');
  const query = new URLSearchParams({
    client_id: client, redirect_uri: callback, response_type: 'code', resource: origin + '/mcp',
    scope, state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  return { ticket, authorizationUrl: origin + '/oauth/authorize?' + query.toString() };
}

export function readSetup(encryption: EncryptionService, owner: string, agent: string, body: Record<string, unknown>) {
  try {
    const { ticket, state, code } = body;
    if (typeof ticket !== 'string' || ticket.length > 3500 || typeof code !== 'string' || !code || code.length > 2048 ||
        typeof state !== 'string' || state.length !== 43) throw badSetup();
    const sealed = JSON.parse(Buffer.from(ticket, 'base64url').toString('utf8'));
    const data: Setup = JSON.parse(encryption.decrypt(sealed.encryptedValue, sealed.iv, sealed.tag));
    if (owner !== data.owner || agent !== data.agent || data.state !== state || !(data.until > Date.now()) ||
        data.callback !== endpoints(data.region).callback || !data.verifier) throw badSetup();
    return { ...data, code };
  } catch { throw badSetup(); }
}

export async function downloadRecallValue(origin: string, url: unknown, token: string) {
  if (typeof url !== 'string' || url.length > 8192) throw badSetup();
  const file = new URL(url);
  if (file.origin !== origin || file.username || file.password || file.hash) throw badSetup();
  const download = (auth: boolean) => safeFetch(file.href, {
    method: 'GET', signal: AbortSignal.timeout(9000), redirect: 'error',
    headers: { ...(auth && { Authorization: 'Bearer ' + token }), Accept: 'application/json' },
  });
  let response = await download(false);
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel();
    response = await download(true);
  }
  return JSON.parse((await providerBytes(response, 16_384)).toString('utf8'));
}

export async function provisionRecall(setup: Setup & { code: string }) {
  const { origin, callback, client } = endpoints(setup.region);
  const mcp = new Client({ name: 'agent-commons', version: '1.0.0' });
  try {
    const response = await safeFetch(origin + '/oauth/token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: client, redirect_uri: callback, grant_type: 'authorization_code',
        code: setup.code, code_verifier: setup.verifier, resource: origin + '/mcp',
      }).toString(),
    });
    const { access_token: token } = JSON.parse((await providerBytes(response, 32768)).toString('utf8'));
    if (typeof token !== 'string' || !token) throw badSetup();
    await mcp.connect(new StreamableHTTPClientTransport(new URL(origin + '/mcp'), {
      requestInit: { redirect: 'error', headers: { Authorization: 'Bearer ' + token } },
    }), { timeout: 12_000 });
    const get = async (name: 'get_webhook_verification_secret' | 'create_api_key', args: Record<string, string>) => {
      const result = await mcp.callTool({ name, arguments: args }, undefined, { timeout: 12_000 });
      if (result.isError) throw badSetup();
      const first = Array.isArray(result.content) ? result.content[0] : undefined;
      const fields = result.structuredContent ?? (first?.type === 'text' ? JSON.parse(first.text) : null);
      return downloadRecallValue(origin, fields?.download_url, token);
    };
    // Provision in the authorized workspace only. Never enumerate other keys,
    // billing accounts, recordings or workspaces. Never retry a write.
    const { webhook_verification_secret: verificationSecret } = await get('get_webhook_verification_secret', {});
    if (!workspaceSecret(verificationSecret)) throw badSetup();
    const label = process.env.APP_ENV === 'production' ? 'Agent Commons' : 'Agent Commons Staging';
    const { api_key: apiKey } = await get('create_api_key', {
      name: label + ' ' + setup.state.slice(0, 8), access_type: 'api',
    });
    const config = { provider: 'recall', apiKey, region: setup.region, verificationSecret };
    meetingConfig(config, setup.owner);
    return config;
  } catch {
    // MCP response bodies and signed download URLs must never reach logs or clients.
    throw new BadRequestException('Recall setup was not confirmed. Check your workspace for an unused Agent Commons key before trying again.');
  } finally { await mcp.close().catch(() => undefined); }
}
