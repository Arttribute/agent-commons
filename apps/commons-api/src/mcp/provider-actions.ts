import { BadRequestException } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { isDeepStrictEqual } from 'node:util';
import { safeFetch } from '~/utils/safe-fetch';
import { connectorAgent, signedProviders, type PrivateGrant, type SignedProvider } from './provider-sign-in';

const unavailable = () => new BadRequestException('Check the connected account and action permissions.');
export const signedAction = (s: string) => /^ac_private_/i.test(s);

// Only named reads. Never accept a paid generation, a write or a proxy tool on
// the strength of a provider's readOnlyHint. Prefix names to avoid collisions.
const meetings = /^(?:fetch|search|(?:get|list|find|fetch|read|search|retrieve)_(?:(?:my|recent|all|meeting|conversation|note|call|full)_)?(?:meetings?|conversations?|notes?|transcripts?|summaries|summary|calls?|highlights?|folders?|details|chapters|segments|utterances|action_items)(?:_by_id|_transcript|_summary|_details)?)$/;
const media = /^(?:(?:get|list|search|check|view|fetch|retrieve)_(?:(?:my|available|generation|current|user|job|media|task|credit|account)_)?(?:models?|capabilities|history|balance|credits|status|assets?|generations?|tasks?|jobs?|results?|videos?|images?|pricing|presets?|styles?|effects?|projects?|plans?|subscriptions?|limits|usage|templates?|model_schema|model_info|model_details|model_list)|(?:job|task|generation)_status)$/;
const linear = /^(?:get|list|search)_(?:issue[s]?|issue_status(?:es)?|issue_labels?|comments?|projects?|project_labels?|initiatives?|cycles?|documents?|teams?|users?|milestones?|customers?|attachments?)$/;
export function allowedRead(key: SignedProvider, name: string) {
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(name)) return false;
  const plain = name.replace(/([a-z])([A-Z])/g, '$1_$2').replaceAll('-', '_').toLowerCase().replace(new RegExp('^' + key + '_'), '');
  return (key === 'higgsfield' ? media : key === 'linear' ? linear : meetings).test(plain);
}

async function withClient<T>(grant: PrivateGrant, run: (client: Client) => Promise<T>) {
  const target = signedProviders[grant.provider];
  const url = target.resource.endsWith('/') ? target.resource + 'mcp' : target.resource;
  const client = new Client({ name: 'Agent Commons', version: '1.0.0' });
  const deadline = AbortSignal.timeout(24_000);
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url), {
      fetch: async (input, init) => {
        if (String(input) !== url || !['GET', 'POST', 'DELETE'].includes(init?.method ?? 'GET')) throw unavailable();
        const headers = new Headers(init?.headers);
        headers.set('User-Agent', connectorAgent);
        headers.set('Authorization', 'Bearer ' + grant.access);
        const response = await safeFetch(url, {
          ...init, headers, redirect: 'error', signal: init?.signal ? AbortSignal.any([deadline, init.signal]) : deadline,
        });
        if (!response.ok || Number(response.headers.get('content-length')) > 2_000_000) {
          await response.body?.cancel();
          throw unavailable();
        }
        if (!response.body) return response;
        let size = 0;
        const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > 2_000_000) throw unavailable();
            controller.enqueue(chunk);
          },
        }));
        return new Response(body, { headers: response.headers, status: response.status });
      },
    }), { timeout: 12_000 });
    return await run(client);
  } catch { throw unavailable(); }
  finally { await client.close().catch(() => undefined); }
}

async function available(client: Client, provider: SignedProvider) {
  const response = await client.listTools({}, { timeout: 12_000 });
  return response.tools.filter(t => allowedRead(provider, t.name) && t.annotations?.destructiveHint !== true &&
    t.annotations?.readOnlyHint !== false && JSON.stringify(t.inputSchema).length < 24000).map(t => ({
      name: 'ac_private_' + provider + '_' + t.name,
      description: signedProviders[provider].name + ' · ' + t.name.replaceAll('_', ' ') + '. Request private review. Only the owner sees the result.',
      inputSchema: t.inputSchema,
    }));
}

export const listPrivateActions = (grant: PrivateGrant) =>
  withClient(grant, client => available(client, grant.provider));

export function callPrivateAction(grant: PrivateGrant, name: string, schema: unknown, args: Record<string, unknown>) {
  if (!args || Array.isArray(args) || typeof args !== 'object' || JSON.stringify(args).length > 16_384) throw unavailable();
  return withClient(grant, async client => {
    const current = (await available(client, grant.provider)).find(t => t.name === name);
    if (!current || !isDeepStrictEqual(schema, current.inputSchema) ||
        Object.keys(args).some(key => !Object.hasOwn(current.inputSchema.properties ?? {}, key))) throw unavailable();
    const result = await client.callTool({ name: name.slice(('ac_private_' + grant.provider + '_').length),
      arguments: args }, undefined, { timeout: 15_000 });
    if (result.isError) throw unavailable();
    // Keep only text for the one-time private result. No provider links, UI
    // resources, embedded binary attachments or response metadata are executed.
    const content = Array.isArray(result.content) ? result.content : [];
    const text = content.filter(r => r?.type === 'text' && typeof r.text === 'string').map(r => r.text).join('\n') ||
      (result.structuredContent ? JSON.stringify(result.structuredContent) : '');
    if (!text || text.includes(grant.access) || (grant.refresh && text.includes(grant.refresh))) throw unavailable();
    return { content: [{ type: 'text', text: text.slice(0, 80_000) }], ...(text.length > 80_000 && { truncated: true }) };
  });
}
