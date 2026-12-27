import { createInterface } from 'node:readline';
import type { DeveloperProjectEnvironment, StatsRange } from '@agent-commons/sdk';
import { access } from './access.js';
import { ensureAccessToken, loadConfig, makeClient } from './config.js';
import { beginSignIn, checkSignIn, finishSignIn, signInTarget } from './device-login.js';
import { ChoiceError, consoleUrl, currentKey, DOCS, expired, findProject, newProject, saveKey, tryKey, withKey } from './setup.js';
import { openBrowser } from './ui.js';

type Args = Record<string, any>;
type Tool = {
  name: string;
  title: string;
  description: string;
  input: Record<string, { type: string; description: string; enum?: readonly string[] }>;
  required?: string[];
  /** Read only calls can be allowed without asking the person each time. */
  reads?: boolean;
  run: (args: Args) => Promise<unknown>;
};

class SignInNeeded extends Error {}
const project = { type: 'string', description: 'Project ID, such as prj_123. Defaults to the project of this folder.' };
const text = (description: string, values?: readonly string[]) => ({ type: 'string', description, ...(values ? { enum: values } : {}) });

/** Anything that acts as the person goes through here, so a missing sign-in is explained once. */
async function account() {
  if (!loadConfig().sessionToken) throw new SignInNeeded();
  await ensureAccessToken();
  return makeClient().developer;
}
async function projectOf(dir: string, id?: string) {
  await account();
  const found = await findProject(dir, id);
  if (!found) throw new Error('There is no project yet. Create one with create_project.');
  return found;
}
function keyed(dir: string) {
  const key = currentKey(dir);
  if (!key) throw new Error('This folder has no API key yet. Call create_api_key first.');
  return withKey(key);
}
async function fetchText(url: string) {
  const response = await fetch(url, { headers: { Accept: 'text/markdown, application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(response.status === 404 ? 'That page does not exist. Call search_docs to find the right one.' : `The docs could not be reached (${response.status}).`);
  return response.text();
}

export function tools(dir: string): Tool[] {
  return [
    {
      name: 'search_docs', title: 'Search the docs', reads: true,
      description: 'Search the Agent Commons documentation. Start here before writing code. Returns matching sections with a path for read_doc.',
      input: { query: text('What you want to know, such as "stream an agent run"') }, required: ['query'],
      run: async ({ query }) => JSON.parse(await fetchText(`${DOCS}/api/docs/search?q=${encodeURIComponent(String(query).slice(0, 200))}`)),
    },
    {
      name: 'read_doc', title: 'Read a docs page', reads: true,
      description: 'Read one documentation page as Markdown, with working code. Pass "index" for the list of every page.',
      input: { path: text('Path from search_docs, such as quickstart or guides/realtime') }, required: ['path'],
      run: ({ path }) => {
        const page = String(path).replace(/^https?:\/\/[^/]+/, '').replace(/^\/?(docs\/)?/, '').replace(/\.mdx?$/, '').replace(/\/$/, '');
        if (!/^[a-z0-9/-]*$/i.test(page)) throw new Error('A path looks like quickstart or guides/realtime.');
        return fetchText(page === 'index' || !page ? `${DOCS}/llms.txt` : `${DOCS}/docs/${page}.md`);
      },
    },
    {
      name: 'list_models', title: 'List models', reads: true,
      description: 'Models with their IDs, prices in US dollars, settings and endpoint. Use an ID exactly as given.',
      input: { kind: text('Only this kind', ['text', 'image', 'video', 'speech', 'transcription', 'live', 'music', 'decisions']), id: text('Only this model, with every setting') },
      run: async ({ kind, id }) => {
        const { data } = await makeClient().models.catalog();
        if (id) return data.models.find((model) => model.id === id) ?? { error: `No model has the ID ${id}.` };
        return data.models.filter((model) => !kind || model.kind === kind).map(({ id: model, name, kind: of, makerName, description, access: ready, contextWindow, prices, endpoint, recommended }) =>
          ({ id: model, name, kind: of, maker: makerName, description, access: ready, contextWindow, prices, endpoint: `${endpoint.method} ${endpoint.path}`, recommended }));
      },
    },
    {
      name: 'sign_in', title: 'Sign in',
      description: 'Sign in to Agent Commons. The person approves in their browser. If this returns a link, show it with the code, wait for them to say they approved, then call this again.',
      input: {},
      run: async () => {
        try {
          const who = (await (await account()).listWorkspaces()).data;
          const cfg = loadConfig();
          return { signedIn: true, as: cfg.userEmail ?? cfg.userName ?? cfg.userId, workspaces: who.map(({ id, name, kind, role }) => ({ id, name, kind, role })) };
        } catch (error) {
          if (!(error instanceof SignInNeeded) && !expired(error) && !/expired/i.test(String(error))) throw error;
        }
        const target = signInTarget();
        const known = loadConfig().pendingSignIn;
        const pending = await beginSignIn(target);
        // Give someone who is already looking at the page a moment to finish.
        for (let look = 0; known && look < 4; look++) {
          const token = await checkSignIn(pending);
          if (token) {
            const cfg = await finishSignIn(target, token);
            return { signedIn: true, as: cfg.userEmail ?? cfg.userName ?? cfg.userId };
          }
          await new Promise((resolve) => setTimeout(resolve, pending.intervalMs));
        }
        if (!known) openBrowser(pending.url);
        return { signedIn: false, open: pending.url, code: pending.userCode, minutesLeft: Math.round((pending.expiresAt - Date.now()) / 60_000), next: 'Ask the person to open the link, check that the code matches and approve. Then call sign_in again.' };
      },
    },
    {
      name: 'list_projects', title: 'List projects', reads: true,
      description: 'Projects the person can use, with their workspace and role.', input: {},
      run: async () => (await (await account()).listProjects()).data.map(({ id, name, environment, status, workspaceId, workspaceName, role }) => ({ id, name, environment, status, workspaceId, workspaceName, role })),
    },
    {
      name: 'create_project', title: 'Create a project',
      description: 'Create a project. It keeps the keys, logs, limits and spending of one app apart from others.',
      input: { name: text('Short name, such as Support bot'), environment: text('Defaults to development', ['development', 'staging', 'production']), workspaceId: text('Team workspace ID. Defaults to the personal workspace.') }, required: ['name'],
      run: async ({ name, environment, workspaceId }) => { await account(); return newProject(String(name), { workspaceId, environment: environment as DeveloperProjectEnvironment }); },
    },
    {
      name: 'create_api_key', title: 'Create an API key',
      description: 'Create a key for a project and save it to an env file in this folder as AGENT_COMMONS_API_KEY. The key is never returned: read it from the environment in code, and never print it. Adds the file to .gitignore. A saved key that still works is kept.',
      input: { projectId: project, access: { ...text(`What the key may do. ${Object.entries(access).map(([id, item]) => `${id}: ${item.text}`).join(' ')} Defaults to app; choose the least that works.`), enum: Object.keys(access) }, envFile: text('Defaults to .env.local or .env, whichever fits this folder') },
      run: async ({ projectId, access: level, envFile }) => {
        const found = await projectOf(dir, projectId);
        const saved = await saveKey(dir, found, { access: level, envFile });
        return { ...saved, project: { id: found.id, name: found.name }, test: await tryKey(dir, found, level, envFile) };
      },
    },
    {
      name: 'try_model', title: 'Try a model',
      description: 'Send one message to a language model with this folder\'s key. Costs what the call uses.',
      input: { model: text('Model ID from list_models'), message: text('What to ask'), instructions: text('Optional system instructions') }, required: ['model', 'message'],
      run: async ({ model, message, instructions }) => {
        const started = Date.now();
        const answer = await keyed(dir).chat.complete({ model, messages: [...(instructions ? [{ role: 'system' as const, content: String(instructions) }] : []), { role: 'user', content: String(message) }], max_completion_tokens: 2_000 });
        return { answer: answer.choices[0]?.message.content, finish: answer.choices[0]?.finish_reason, usage: answer.usage, ms: Date.now() - started };
      },
    },
    {
      name: 'list_agents', title: 'List agents', reads: true, description: 'Agents of this folder\'s project.', input: {},
      run: async () => (await keyed(dir).agents.list()).data.map((agent: any) => ({ agentId: agent.agentId, name: agent.name, model: agent.modelId, instructions: agent.instructions?.slice(0, 300) })),
    },
    {
      name: 'create_agent', title: 'Create an agent',
      description: 'Create an agent that keeps its instructions, tools and memory between calls.',
      input: { name: text('Name people see'), instructions: text('Who it is, what it does and how it answers'), model: text('Model ID. Defaults to the platform default.') }, required: ['name', 'instructions'],
      run: async ({ name, instructions, model }) => {
        const client = keyed(dir);
        const provider = model ? (await client.models.list()).data.find((item: any) => item.modelId === model)?.provider : undefined;
        if (model && !provider) throw new Error(`${model} is not a language model an agent can use. Call list_models with kind text.`);
        const { data } = await client.agents.create({ name, instructions, ...(model ? { modelId: model, modelProvider: provider } : {}) } as any);
        return { agentId: data.agentId, name: data.name, model: (data as any).modelId };
      },
    },
    {
      name: 'run_agent', title: 'Run an agent',
      description: 'Send an agent one message and wait for the answer. Pass the sessionId back to continue the same conversation.',
      input: { agentId: text('From list_agents or create_agent'), message: text('What to say'), sessionId: text('Continue this session') }, required: ['agentId', 'message'],
      run: async ({ agentId, message, sessionId }) => {
        const result: any = await keyed(dir).run.once({ agentId, sessionId, messages: [{ role: 'user', content: String(message) }] } as any);
        return { answer: result.content, sessionId: result.sessionId, model: result.metadata?.model?.modelId, usage: result.usage, ms: result.durationMs };
      },
    },
    {
      name: 'list_requests', title: 'See requests', reads: true,
      description: 'The project\'s latest API requests with status, time and error. Use it to check that code works and to find out why a call failed.',
      input: { projectId: project, status: text('error, 4xx, 5xx or one code such as 429'), search: text('Part of a path or error'), requestId: text('Only this request'), limit: { type: 'number', description: 'Up to 100. Defaults to 20.' } },
      run: async ({ projectId, status, search, requestId, limit }) => {
        const found = await projectOf(dir, projectId);
        const developer = makeClient().developer;
        if (requestId) return (await developer.log(found.id, String(requestId))).data;
        const { requests } = (await developer.logs(found.id, { status, q: search, limit: Math.min(100, Number(limit) || 20) })).data;
        return { project: found.name, requests: requests.map(({ requestId: id, method, path, statusCode, durationMs, errorType, errorMessage, createdAt }) => ({ requestId: id, at: createdAt, request: `${method} ${path}`, statusCode, durationMs, ...(errorMessage ? { errorType, errorMessage } : {}) })), console: consoleUrl('/logs', found.id) };
      },
    },
    {
      name: 'get_stats', title: 'See statistics', reads: true,
      description: 'Request counts, failures, response times and the busiest endpoints of a project.',
      input: { projectId: project, range: text('Defaults to 24h', ['1h', '24h', '7d', '30d', '90d']) },
      run: async ({ projectId, range }) => {
        const found = await projectOf(dir, projectId);
        const { series: _series, ...stats } = (await makeClient().developer.stats(found.id, (range ?? '24h') as StatsRange)).data;
        return { project: found.name, ...stats, console: consoleUrl('/usage', found.id) };
      },
    },
  ];
}

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const instructions = `Agent Commons gives apps models, agents, agent computers, live voice and file storage behind one API key.
To set a project up: sign_in, then list_projects or create_project, then create_api_key. Read the matching page with search_docs and read_doc before writing code.
Keys stay on the server and in the env file. Never print a key or ask the person to paste one. After running code, call list_requests to confirm that it worked.`;

const flat = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 1));
function explain(error: unknown): string {
  if (error instanceof SignInNeeded || expired(error)) return 'The person is not signed in. Call sign_in.';
  if (error instanceof ChoiceError) return `There is more than one project. Ask the person which to use, then pass projectId.\n${flat(error.choices)}`;
  return error instanceof Error ? error.message : String(error);
}

export type Message = { jsonrpc: '2.0'; id?: string | number | null; method?: string; params?: any };
/** Answers one message. Notifications have no ID and get no answer. */
export async function handle(message: Message, list: Tool[], version: string): Promise<object | undefined> {
  const { id, method, params } = message;
  if (id === undefined || id === null || !method) return undefined;
  const reply = (result: object) => ({ jsonrpc: '2.0', id, result });
  const refuse = (code: number, text: string) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  if (method === 'initialize')
    return reply({
      protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'agent-commons', title: 'Agent Commons', version }, instructions,
    });
  if (method === 'ping') return reply({});
  if (method === 'tools/list')
    return reply({
      tools: list.map((tool) => ({
        name: tool.name, title: tool.title, description: tool.description,
        inputSchema: { type: 'object', properties: tool.input, ...(tool.required ? { required: tool.required } : {}), additionalProperties: false },
        annotations: { title: tool.title, readOnlyHint: Boolean(tool.reads), destructiveHint: false, openWorldHint: true },
      })),
    });
  if (method === 'tools/call') {
    const tool = list.find((item) => item.name === params?.name);
    if (!tool) return refuse(-32602, `Unknown tool: ${params?.name}`);
    const args: Args = params.arguments ?? {};
    const missing = tool.required?.find((name) => args[name] === undefined || args[name] === '');
    try {
      if (missing) throw new Error(`${missing} is required.`);
      return reply({ content: [{ type: 'text', text: flat(await tool.run(args)) }] });
    } catch (error) {
      return reply({ content: [{ type: 'text', text: explain(error) }], isError: true });
    }
  }
  return refuse(-32601, `Unknown method: ${method}`);
}

/** Speaks MCP over standard input and output. Nothing else may write to stdout. */
export async function serve(version: string, dir = process.cwd()): Promise<void> {
  console.log = console.info = (...parts: unknown[]) => console.error(...parts);
  const list = tools(dir);
  const send = (value: object) => process.stdout.write(JSON.stringify(value) + '\n');
  const working = new Set<Promise<void>>();
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let message: Message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      continue;
    }
    // Calls run side by side, so a slow one never holds up a ping.
    const job: Promise<void> = handle(message, list, version).then((answer) => { if (answer) send(answer); }).finally(() => working.delete(job));
    working.add(job);
  }
  await Promise.all(working);
}
