import { BadRequestException } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { safeFetch } from '~/utils/safe-fetch';

// Full matches on the original string exclude aliases, credentials, query
// strings, normalized paths and redirects. Never include a URL in errors.
const discord = /^https:\/\/discord\.com\/api\/webhooks\/[0-9]{16,22}\/[a-zA-Z0-9_-]{32,180}$/;
const slack = /^https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{6,24}\/B[A-Z0-9]{6,24}\/[a-zA-Z0-9_-]{16,120}$/;

export function channelDestination(config: { url?: unknown; channelLabel?: unknown }) {
  const { url, channelLabel } = config;
  if (typeof url !== 'string' || typeof channelLabel !== 'string' || !/^[\w-]{1,36}$/.test(channelLabel) ||
      Object.keys(config).some((k) => k !== 'url' && k !== 'channelLabel')) {
    throw new BadRequestException('Enter a channel label and the original incoming webhook URL.');
  }
  const provider = discord.test(url) ? 'discord' : slack.test(url) ? 'slack' : undefined;
  if (!provider) throw new BadRequestException('Use an incoming webhook from Discord or Slack.');
  const label = channelLabel.toLowerCase();
  return { provider, label, name: `${provider === 'discord' ? 'Discord' : 'Slack'} #${label}`, url };
}

type Channel = ReturnType<typeof channelDestination>;

async function send(channel: Channel, thread: boolean, args: Record<string, unknown>) {
  const { text, threadId } = args;
  const isSlack = channel.provider === 'slack';
  if (typeof text !== 'string' || !text.trim() || text.length > 2000 ||
      Object.keys(args).some(key => key !== 'text' && !(thread && key === 'threadId'))) {
    throw new BadRequestException('Use plain text up to 2,000 characters.');
  }
  const threadPattern = isSlack ? /^\d{10,12}\.\d{6}$/ : /^\d{16,22}$/;
  if (thread && (typeof threadId !== 'string' || !threadPattern.test(threadId))) {
    throw new BadRequestException('Enter a thread ID in the connected channel.');
  }

  const target = new URL(channel.url);
  if (!isSlack) {
    target.searchParams.set('wait', 'true');
    if (thread) target.searchParams.set('thread_id', String(threadId));
  }
  const body = isSlack
    ? { text: text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
        mrkdwn: false, unfurl_links: false, unfurl_media: false, ...(thread ? { thread_ts: threadId } : {}) }
    : { content: text, allowed_mentions: { parse: [] }, flags: 4 };
  try {
    const response = await safeFetch(target.href, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    // Only report delivery. Discord may return private channel and member data.
    if (!response.ok || (isSlack && (await response.text()).trim() !== 'ok')) throw new Error();
    if (!isSlack) await response.body?.cancel().catch(() => undefined);
  } catch {
    throw new BadRequestException('Could not confirm delivery. Check the channel before retrying.');
  }
}

/** Same discovery and approval pipeline as remote MCP, with a local transport.
 * Connecting, listing and syncing never call the webhook or send a test message. */
export async function channelClient(config: Record<string, unknown>) {
  const channel = channelDestination(config);
  const operations = [false, true].map((thread) => ({
    name: `${channel.provider}_${thread ? 'reply_in' : 'post_to'}_${channel.label}`,
    description: `${thread ? 'Reply in an existing thread in' : 'Post an update to'} ${channel.name}. Only use this channel when the user selects it.`,
    inputSchema: {
      type: 'object' as const, additionalProperties: false, required: thread ? ['text', 'threadId'] : ['text'],
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 2000 },
        ...(thread ? { threadId: { type: 'string', description: channel.provider === 'slack' ? 'Parent message timestamp' : 'Thread ID' } } : {}),
      },
    },
  }));
  const server = new Server({ name: 'agent-commons-channel', version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: operations }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const operation = operations.findIndex((item) => params.name === item.name);
    if (operation < 0) throw new BadRequestException('Unknown channel action.');
    await send(channel, operation === 1, params.arguments ?? {});
    return { content: [{ type: 'text', text: 'Message delivered.' }] };
  });
  const [transport, local] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'agent-commons', version: '1.0.0' }, { capabilities: {} });
  await server.connect(local);
  await client.connect(transport);
  return { client, transport };
}
