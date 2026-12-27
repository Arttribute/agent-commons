import { kinds, models, priceOf, type Kind } from '@/lib/catalog';
import { markdownOf } from '@/lib/markdown';
import { search } from '@/lib/search';
import { SITE } from '@/lib/site';
import { source } from '@/lib/source';
import { GET as map } from '../llms.txt/route';

/**
 * The docs as an MCP server over HTTP. It only reads public pages, so it needs
 * no sign-in and keeps no session. Setting up projects and keys is the job of
 * the server in the CLI, which acts for a person who has approved it.
 */
const tools = [
  {
    name: 'search_docs', title: 'Search the docs',
    description: 'Search the Agent Commons documentation. Start here before writing code. Returns matching sections with a path for read_doc.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What you want to know, such as "stream an agent run"' } }, required: ['query'], additionalProperties: false },
    run: ({ query }: Args) => search(String(query ?? '').slice(0, 200)),
  },
  {
    name: 'read_doc', title: 'Read a docs page',
    description: 'Read one documentation page as Markdown, with working code. Pass "index" for the list of every page.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Path from search_docs, such as quickstart or guides/realtime' } }, required: ['path'], additionalProperties: false },
    run: async ({ path }: Args) => {
      const slug = String(path ?? '').replace(/^https?:\/\/[^/]+/, '').replace(/[#?].*$/, '').replace(/^\/?(docs(\/|$))?/, '').replace(/\.mdx?$/, '').replace(/\/$/, '');
      if (!slug || slug === 'index') return map().text();
      const page = source.getPage(slug.split('/'));
      if (!page) throw new Error('That page does not exist. Call search_docs to find the right one.');
      return markdownOf(page);
    },
  },
  {
    name: 'list_models', title: 'List models',
    description: 'Models with their IDs, prices in US dollars and endpoint. Use an ID exactly as given.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: [...kinds], description: 'Only this kind' } }, additionalProperties: false },
    run: async ({ kind }: Args) =>
      (await models()).filter((model) => !kind || model.kind === (kind as Kind)).map((model) => ({
        id: model.id, name: model.name, kind: model.kind, maker: model.makerName, description: model.description, access: model.access,
        contextWindow: model.contextWindow, price: priceOf(model), endpoint: `${model.endpoint.method} ${model.endpoint.path}`,
      })),
  },
];
type Args = Record<string, unknown>;

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const instructions = `The Agent Commons docs. Agent Commons gives apps models, agents, agent computers, live voice and file storage behind one API key.
Search before writing code, and read the page you need. To create projects and keys, or to run agents, use the full server: npx -y @agent-commons/cli mcp serve. Docs: ${SITE}/llms.txt`;

const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id',
  'cache-control': 'no-store',
};
type Message = { jsonrpc?: string; id?: string | number | null; method?: string; params?: { name?: string; arguments?: Args; protocolVersion?: string } };

async function answer({ id, method, params }: Message) {
  if (id === undefined || id === null || !method) return undefined;
  const reply = (result: object) => ({ jsonrpc: '2.0', id, result });
  const refuse = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: versions.includes(params?.protocolVersion ?? '') ? params!.protocolVersion : versions[0],
        capabilities: { tools: {} }, serverInfo: { name: 'agent-commons-docs', title: 'Agent Commons docs', version: '1.0.0' }, instructions,
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: tools.map(({ run: _, ...tool }) => ({ ...tool, annotations: { title: tool.title, readOnlyHint: true, destructiveHint: false, openWorldHint: false } })) });
    case 'tools/call': {
      const tool = tools.find((item) => item.name === params?.name);
      if (!tool) return refuse(-32602, `Unknown tool: ${params?.name}`);
      try {
        const result = await tool.run(params?.arguments ?? {});
        return reply({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 1) }] });
      } catch (error) {
        return reply({ content: [{ type: 'text', text: error instanceof Error ? error.message : 'Something went wrong. Try again.' }], isError: true });
      }
    }
    default:
      return refuse(-32601, `Unknown method: ${method}`);
  }
}

export async function POST(request: Request) {
  let body: Message | Message[];
  try {
    body = await request.json();
  } catch {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400, headers });
  }
  const many = Array.isArray(body);
  const messages = (many ? (body as Message[]) : [body as Message]).slice(0, 20);
  if (messages.some((message) => !message || typeof message !== 'object'))
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }, { status: 400, headers });
  const answers = (await Promise.all(messages.map(answer))).filter((item) => item !== undefined);
  // Notifications get no answer, only a note that they arrived.
  if (!answers.length) return new Response(null, { status: 202, headers });
  return Response.json(many ? answers : answers[0], { headers });
}

export const OPTIONS = () => new Response(null, { status: 204, headers });

/** People who open the address in a browser land on the page about it. */
export function GET(request: Request) {
  if (request.headers.get('accept')?.includes('text/html')) return Response.redirect(new URL('/docs/ai-agents', request.url), 302);
  return Response.json({ error: 'Send JSON-RPC messages with POST. See https://docs.agentcommons.io/docs/ai-agents' }, { status: 405, headers: { ...headers, allow: 'POST, OPTIONS' } });
}
