import { API, SITE } from './site';

/**
 * The endpoints a project key can call, for tools that build clients or let an
 * assistant call an API. The guides explain them. This has the exact shapes.
 */
type Schema = Record<string, unknown>;
const string = (description?: string, more: Schema = {}): Schema => ({ type: 'string', ...(description ? { description } : {}), ...more });
const number = (description?: string, more: Schema = {}): Schema => ({ type: 'number', ...(description ? { description } : {}), ...more });
const integer = (description?: string, more: Schema = {}): Schema => ({ type: 'integer', ...(description ? { description } : {}), ...more });
const boolean = (description?: string): Schema => ({ type: 'boolean', ...(description ? { description } : {}) });
const choice = (values: string[], description?: string): Schema => ({ type: 'string', enum: values, ...(description ? { description } : {}) });
const list = (items: Schema, description?: string, more: Schema = {}): Schema => ({ type: 'array', items, ...(description ? { description } : {}), ...more });
const object = (properties: Record<string, Schema>, required: string[] = [], description?: string): Schema => ({ type: 'object', properties, ...(required.length ? { required } : {}), ...(description ? { description } : {}) });
const any = (description: string): Schema => ({ type: 'object', description, additionalProperties: true });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const data = (schema: Schema): Schema => object({ data: schema }, ['data']);
const uuid = (description: string) => string(description, { format: 'uuid' });

const json = (schema: Schema, example?: unknown) => ({ 'application/json': { schema, ...(example === undefined ? {} : { example }) } });
const path = (name: string, description: string) => ({ name, in: 'path', required: true, description, schema: { type: 'string' } });
const query = (name: string, description: string, schema: Schema = { type: 'string' }, required = false) => ({ name, in: 'query', required, description, schema });

type Operation = {
  id: string; summary: string; tag: string; scope?: string; open?: boolean; text?: string;
  parameters?: object[]; body?: object; form?: Schema; answer?: object | null; status?: number; describe?: string;
};
const operation = ({ id, summary, tag, scope, open, text, parameters, body, form, answer, status = 200, describe = 'Success' }: Operation) => ({
  operationId: id, summary, tags: [tag],
  ...(text || scope ? { description: [text, scope && `The key needs the \`${scope}\` scope.`].filter(Boolean).join(' ') } : {}),
  ...(open ? { security: [] } : {}),
  ...(parameters ? { parameters } : {}),
  ...(body ? { requestBody: { required: true, content: body } } : form ? { requestBody: { required: true, content: { 'multipart/form-data': { schema: form } } } } : {}),
  responses: {
    [status]: { description: describe, ...(answer ? { content: answer } : {}) },
    ...(open ? {} : { default: { $ref: '#/components/responses/Error' } }),
  },
});
const agentId = path('agentId', 'Agent ID');
const callId = path('id', 'Call ID');
const fileId = path('id', 'The UUID you chose for the file');
const personId = path('id', 'Your own random ID for the person');

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Agent Commons API',
    version: '1',
    summary: 'Models, agents, agent computers, live voice and file storage behind one API key.',
    description: `Create a key with \`npx -y @agent-commons/cli init\` or in the developer console. Guides: ${SITE}/llms.txt`,
  },
  externalDocs: { url: `${SITE}/docs` },
  servers: [{ url: 'https://api.agentcommons.io' }],
  security: [{ projectKey: [] }],
  tags: [
    { name: 'Models', description: 'Language, image, video, voice and music models, and checks' },
    { name: 'Live voice', description: 'Calls between a person and an agent' },
    { name: 'Agents', description: 'Create agents and run them' },
    { name: 'Computers', description: 'A Linux computer for each agent' },
    { name: 'Storage', description: 'Private files of a project' },
    { name: 'Account', description: 'The key, its usage and its spending' },
  ],
  paths: {
    '/v1/catalog': { get: operation({ id: 'getCatalog', tag: 'Models', open: true, summary: 'List every model with prices and settings', answer: json(data(object({ currency: string(), defaultModel: string(), models: list(ref('CatalogModel')), computers: list(any('A computer size and its hourly price')), storage: any('Storage prices') }, ['models']))) }) },
    '/v1/models': { get: operation({ id: 'listModels', tag: 'Models', open: true, summary: 'List language models in the OpenAI format', answer: json(object({ object: string(), data: list(object({ id: string(), object: string(), owned_by: string() }, ['id'])) }, ['data'])) }) },
    '/v1/chat/completions': { post: operation({ id: 'createChatCompletion', tag: 'Models', scope: 'runtime:chat', summary: 'Chat with a language model', text: 'Compatible with OpenAI clients. With stream set to true the answer is a stream of server-sent events that ends with data: [DONE].', body: json(ref('ChatRequest'), { model: 'gpt-5.4-mini', messages: [{ role: 'user', content: 'Say hello' }] }), answer: { ...json(ref('ChatCompletion')), 'text/event-stream': { schema: ref('ChatCompletionChunk') } } }) },
    '/v1/runtime/media': { post: operation({ id: 'createMedia', tag: 'Models', scope: 'runtime:media', status: 201, summary: 'Start an image, video or music job', text: 'Ask for the job by its ID until the status is ready, then download the file by its outputId.', body: json(ref('MediaRequest'), { model: 'gpt-image-2.6-flare', prompt: 'A lighthouse at dawn, painted in soft watercolor', maxCostUsd: 0.5 }), answer: json(data(ref('MediaJob'))) }) },
    '/v1/runtime/media/{id}': { get: operation({ id: 'getMedia', tag: 'Models', scope: 'runtime:media', summary: 'Check a media job', parameters: [path('id', 'Job ID')], answer: json(data(ref('MediaJob'))) }) },
    '/v1/runtime/speech': { post: operation({ id: 'createSpeech', tag: 'Models', scope: 'runtime:speech', status: 201, summary: 'Read text aloud', body: json(object({ voice: string('Such as fast-marin, studio-cedar or premium-coral'), text: string('Up to 1,200 characters. Up to 600 for studio voices, and for premium voices without a format', { maxLength: 1200 }), style: string('How to say it. Fast voices only.', { maxLength: 400 }), format: choice(['mp3', 'pcm', 'wav'], 'Fast voices, where it defaults to mp3, and premium voices, which then play as they speak.') }, ['voice', 'text']), { voice: 'fast-marin', text: 'Welcome back.' }), answer: { 'audio/mpeg': {}, 'audio/wav': {}, 'audio/pcm': {} }, describe: 'The audio' }) },
    '/v1/audio/transcriptions': { post: operation({ id: 'createTranscription', tag: 'Models', scope: 'runtime:transcribe', status: 201, summary: 'Turn a recording into text', form: object({ file: string('Audio file up to 25 MB', { format: 'binary' }), model: choice(['gpt-transcribe', 'speaker-turns']), durationMs: integer('Length of the recording') }, ['file']), answer: json(data(object({ text: string() }))) }) },
    '/v1/runtime/decisions': { post: operation({ id: 'createDecisions', tag: 'Models', scope: 'runtime:decisions', status: 201, summary: 'Ask yes or no questions about a text', body: json(object({ input: string('The text to look at'), questions: list(object({ name: string('A short name for the answer'), instructions: string('The question') }, ['name', 'instructions']), undefined, { minItems: 1, maxItems: 8 }) }, ['input', 'questions']), { input: 'My card was charged twice.', questions: [{ name: 'billing', instructions: 'Is this about a payment?' }] }), answer: json(data(object({ model: string(), probabilities: { type: 'object', additionalProperties: { type: 'number', minimum: 0, maximum: 1 } }, usage: any('Tokens used') }, ['probabilities']))) }) },
    '/v1/realtime/calls': { post: operation({ id: 'startCall', tag: 'Live voice', scope: 'runtime:realtime', status: 201, summary: 'Start a live voice call', text: 'Send the offer that startLiveCall made in the browser and pass the answer back to it.', body: json(ref('CallRequest')), answer: json(data(any('The ticket the browser needs to connect'))) }) },
    '/v1/realtime/calls/{id}': {
      get: operation({ id: 'getCall', tag: 'Live voice', scope: 'runtime:realtime', summary: 'Read the status and transcript of a call', parameters: [callId], answer: json(data(ref('Call'))) }),
      delete: operation({ id: 'endCall', tag: 'Live voice', scope: 'runtime:realtime', summary: 'End a call', parameters: [callId], answer: json(data(any('The call that ended'))) }),
    },
    '/v1/realtime/calls/{id}/messages': { post: operation({ id: 'tellCall', tag: 'Live voice', scope: 'runtime:realtime', status: 202, summary: 'Tell the voice something during a call', parameters: [callId], body: json(object({ type: choice(['say', 'note', 'instruct'], 'say is spoken, note informs, instruct changes behaviour'), text: string(), task: string('The task this answers') }, ['type', 'text'])), answer: json(data(object({ id: string(), accepted: boolean() }))) }) },
    '/v1/agents/tts/voices': { get: operation({ id: 'listVoices', tag: 'Live voice', scope: 'agents:read', summary: 'List available voices', parameters: [query('provider', 'Voice provider', choice(['openai', 'elevenlabs'])), query('q', 'Filter by name')], answer: json(data(list(object({ id: string(), name: string(), provider: string() })))) }) },
    '/v1/realtime/calls/{id}/speech': { post: operation({ id: 'streamCallSpeech', tag: 'Live voice', scope: 'runtime:speech', text: 'Requires runtime:realtime and an active call with an ElevenLabs voice. Speech is charged separately.', summary: 'Speak a phrase in the selected voice', parameters: [callId], body: json(object({ text: string('New caption text', { minLength: 1, maxLength: 600 }) }, ['text'])), answer: { 'audio/pcm': {} }, describe: 'Mono signed 16-bit little-endian PCM at 24 kHz' }) },
    '/v1/agents': {
      get: operation({ id: 'listAgents', tag: 'Agents', scope: 'agents:read', summary: 'List agents', answer: json(data(list(ref('Agent')))) }),
      post: operation({ id: 'createAgent', tag: 'Agents', scope: 'agents:create', status: 201, summary: 'Create an agent', body: json(ref('AgentInput'), { name: 'Support helper', instructions: 'You answer questions about orders. Keep replies short.', modelProvider: 'openai', modelId: 'gpt-5.4-mini' }), answer: json(data(ref('Agent'))) }),
    },
    '/v1/agents/{agentId}': {
      get: operation({ id: 'getAgent', tag: 'Agents', scope: 'agents:read', summary: 'Read an agent', parameters: [agentId], answer: json(data(ref('Agent'))) }),
      put: operation({ id: 'updateAgent', tag: 'Agents', scope: 'agents:write', summary: 'Change an agent', parameters: [agentId], body: json(ref('AgentInput')), answer: json(data(ref('Agent'))) }),
    },
    '/v1/agents/run': { post: operation({ id: 'runAgent', tag: 'Agents', scope: 'agents:run', status: 201, summary: 'Run an agent and wait for the answer', body: json(ref('RunRequest')), answer: json(ref('RunAnswer')) }) },
    '/v1/agents/run/stream': { post: operation({ id: 'streamAgent', tag: 'Agents', scope: 'agents:run', summary: 'Run an agent and stream the answer', text: 'Server-sent events. token carries text, toolStart and toolEnd show tools, final has the whole answer.', body: json(ref('RunRequest')), answer: { 'text/event-stream': { schema: ref('RunEvent') } } }) },
    '/v1/agents/{agentId}/computer': { get: operation({ id: 'getComputer', tag: 'Computers', scope: 'compute:read', summary: 'See an agent\'s computer', parameters: [agentId], answer: json(data(ref('Computer'))) }) },
    '/v1/agents/{agentId}/computer/config': { put: operation({ id: 'configureComputer', tag: 'Computers', scope: 'compute:write', summary: 'Turn the computer on or off and choose its size', parameters: [agentId], body: json(object({ enabled: boolean(), resourceProfile: choice(['starter', 'standard', 'performance', 'gpu']) })), answer: json(data(any('The settings'))) }) },
    '/v1/agents/{agentId}/computer/wake': { post: operation({ id: 'wakeComputer', tag: 'Computers', scope: 'compute:write', status: 201, summary: 'Wake the computer', parameters: [agentId], answer: json(data(ref('Computer'))) }) },
    '/v1/agents/{agentId}/computer/sleep': { post: operation({ id: 'sleepComputer', tag: 'Computers', scope: 'compute:write', status: 201, summary: 'Put the computer to sleep and stop paying for time', parameters: [agentId], answer: json(data(ref('Computer'))) }) },
    '/v1/agents/{agentId}/computer/exec': { post: operation({ id: 'execComputer', tag: 'Computers', scope: 'compute:write', status: 201, summary: 'Run a command and wait for the result', parameters: [agentId], body: json(object({ command: string(), cwd: string('Folder to run in'), timeoutSeconds: integer() }, ['command']), { command: 'python3 --version' }), answer: json(data(any('Output and exit code'))) }) },
    '/v1/agents/{agentId}/computer/files/read': { get: operation({ id: 'readComputerFile', tag: 'Computers', scope: 'compute:read', summary: 'Read a file', parameters: [agentId, query('path', 'Path on the computer', { type: 'string' }, true)], answer: json(data(ref('ComputerFile'))) }) },
    '/v1/agents/{agentId}/computer/files/write': { post: operation({ id: 'writeComputerFile', tag: 'Computers', scope: 'compute:write', status: 201, summary: 'Write a file', parameters: [agentId], body: json(ref('ComputerFile')), answer: json(data(ref('ComputerFile'))) }) },
    '/v1/storage/objects': { get: operation({ id: 'listFiles', tag: 'Storage', scope: 'storage:read', summary: 'List files', parameters: [query('after', 'The next value of the page before')], answer: json(data(object({ items: list(object({ id: uuid('File ID'), bytes: integer(), modified: string(undefined, { format: 'date-time' }) }, ['id', 'bytes'])), bytes: integer('Space in use'), objects: integer(), next: string('Pass as after for the next page'), limits: object({ objects: integer(), bytes: integer(), objectBytes: integer() }) }, ['items', 'bytes']))) }) },
    '/v1/storage/objects/{id}': {
      post: operation({ id: 'uploadFile', tag: 'Storage', scope: 'storage:write', status: 201, summary: 'Upload a file', text: 'You choose the ID, a UUID v4. Sending the same file again with the same ID is safe.', parameters: [fileId], form: object({ file: string('PNG, JPEG, WebP, MP4, WebM, MP3 or WAV up to 20 MB', { format: 'binary' }) }, ['file']), answer: json(data(object({ id: uuid('File ID'), bytes: integer(), mimeType: string(), sha256: string() }))) }),
      get: operation({ id: 'downloadFile', tag: 'Storage', scope: 'storage:read', summary: 'Download a file', parameters: [fileId], answer: { 'application/octet-stream': {} }, describe: 'The file' }),
      delete: operation({ id: 'deleteFile', tag: 'Storage', scope: 'storage:delete', status: 204, summary: 'Delete a file for good', parameters: [fileId], answer: null, describe: 'Deleted' }),
    },
    '/v1/identity': { get: operation({ id: 'getIdentity', tag: 'Account', summary: 'See who a key belongs to and what it may do', answer: json(object({ actorId: string(), actorType: string(), scopes: list(string()), credentialType: string() }, ['actorId', 'scopes'])) }) },
    '/v1/project-usage': { get: operation({ id: 'getUsage', tag: 'Account', scope: 'billing:read', summary: 'Usage, spending and limits of the project', parameters: [query('from', 'Start, as an ISO date', { type: 'string', format: 'date-time' }), query('to', 'End, as an ISO date', { type: 'string', format: 'date-time' })], answer: json(data(any('Totals, a series over time, people, refused calls and capacity'))) }) },
    '/v1/project-people': { get: operation({ id: 'listPeople', tag: 'Account', scope: 'people:credits', summary: 'Everyone in your app and the credits they have left', parameters: [query('search', 'The start of an ID'), query('after', 'The next value of the page before')], answer: json(data(object({ plan: any('Your rules for credits, or null'), people: list(ref('Person')), next: { type: ['string', 'null'] } }))) }) },
    '/v1/project-people/{id}': {
      get: operation({ id: 'getPerson', tag: 'Account', scope: 'people:credits', summary: 'One person, with what was added and what they used', parameters: [personId], answer: json(data(ref('Person'))) }),
      delete: operation({ id: 'forgetPerson', tag: 'Account', scope: 'people:credits', status: 204, summary: 'Delete a person\'s balance and its history', parameters: [personId], answer: null, describe: 'Deleted' }),
    },
    '/v1/project-people/{id}/credits': { post: operation({ id: 'giveCredits', tag: 'Account', scope: 'people:credits', summary: 'Give a person credits, or take some back with a minus', parameters: [personId], body: json(object({ amount: number('Up to two decimals. A balance never goes below zero.'), note: string(undefined, { maxLength: 200 }), key: string('Your own reference, such as a payment ID. The same key never counts twice.', { maxLength: 128 }) }, ['amount'])), answer: json(data(ref('Person'))) }) },
  },
  components: {
    securitySchemes: { projectKey: { type: 'http', scheme: 'bearer', description: 'A project key, such as csk_live_… or csk_test_…. Keep it on a server.' } },
    responses: { Error: { description: 'The call was refused or failed', content: json(ref('Error')) } },
    schemas: {
      Error: object({ error: object({ type: string('authentication_error, permission_error, invalid_request_error, rate_limit_error and so on'), code: { type: ['string', 'null'], description: 'What to act on, such as insufficient_balance' }, message: string('What went wrong, in plain words'), param: { type: ['string', 'null'] }, requestId: string('Look this up in the logs') }, ['message']) }),
      Person: object({ id: string(), balance: number('What is left'), refill: number('Left of the current refill, used first'), kept: number('Given or bought, never expires'), used: number(), refillAt: { type: ['string', 'null'], format: 'date-time' }, unit: string('What your app calls its credits'), changed: number('After giving or taking: how many'), repeated: boolean('This key was already used'), history: list(any('What was added or taken')), days: list(any('What was used each day')) }, ['id', 'balance']),
      CatalogModel: object({ id: string('Use exactly as given'), name: string(), kind: choice(['text', 'image', 'video', 'speech', 'transcription', 'live', 'music', 'decisions']), makerName: string(), description: string(), access: choice(['ready', 'own_key', 'self_hosted'], 'ready works with a project key alone'), contextWindow: integer(), features: list(string()), prices: list(object({ label: string(), usd: number(), unit: string() })), settings: list(any('A setting for media models')), endpoint: object({ method: string(), path: string(), scope: string() }) }, ['id', 'name', 'kind', 'access', 'prices', 'endpoint']),
      ChatMessage: object({ role: choice(['system', 'developer', 'user', 'assistant', 'tool']), content: { oneOf: [{ type: 'string' }, list(object({ type: choice(['text', 'image_url']), text: string(), image_url: object({ url: string('An https address or a base64 data URL') }, ['url']) }, ['type'])), { type: 'null' }] }, tool_calls: list(ref('ToolCall')), tool_call_id: string('For the tool role') }, ['role']),
      ToolCall: object({ id: string(), type: choice(['function']), function: object({ name: string(), arguments: string('JSON text') }, ['name', 'arguments']) }, ['id', 'function']),
      ChatRequest: object({
        model: string('An ID from the catalogue'), messages: list(ref('ChatMessage'), undefined, { minItems: 1, maxItems: 500 }), stream: boolean(),
        max_completion_tokens: integer('Defaults to 4096', { minimum: 1, maximum: 64000 }), temperature: number(undefined, { minimum: 0, maximum: 2 }), top_p: number(undefined, { minimum: 0, maximum: 1 }),
        stop: { oneOf: [{ type: 'string' }, list({ type: 'string' }, undefined, { maxItems: 4 })] },
        reasoning_effort: choice(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']), verbosity: choice(['low', 'medium', 'high']),
        tools: list(object({ type: choice(['function']), function: object({ name: string(), description: string(), parameters: any('JSON Schema'), strict: boolean() }, ['name']) }, ['type', 'function'])),
        tool_choice: { oneOf: [choice(['auto', 'none', 'required']), object({ type: choice(['function']), function: object({ name: string() }, ['name']) }, ['type', 'function'])] },
        response_format: object({ type: choice(['text', 'json_object', 'json_schema']), json_schema: object({ name: string(), schema: any('JSON Schema'), strict: boolean() }, ['name', 'schema']) }, ['type']),
        stream_options: object({ include_usage: boolean() }),
      }, ['model', 'messages']),
      Usage: object({ prompt_tokens: integer(), completion_tokens: integer(), total_tokens: integer(), prompt_tokens_details: object({ cached_tokens: integer() }) }),
      ChatCompletion: object({ id: string(), object: string(), created: integer(), model: string(), choices: list(object({ index: integer(), message: object({ role: string(), content: { type: ['string', 'null'] }, tool_calls: list(ref('ToolCall')) }, ['role']), finish_reason: choice(['stop', 'length', 'tool_calls', 'content_filter']) }, ['message', 'finish_reason'])), usage: ref('Usage') }, ['id', 'model', 'choices']),
      ChatCompletionChunk: object({ id: string(), object: string(), model: string(), choices: list(object({ index: integer(), delta: object({ role: string(), content: string(), tool_calls: list(any('Part of a tool call')) }), finish_reason: { type: ['string', 'null'] } }, ['delta'])), usage: ref('Usage') }, ['choices']),
      MediaRequest: object({ model: string('An image, video or music model ID'), prompt: string(undefined, { maxLength: 6000 }), maxCostUsd: number('The job is refused if it could cost more', { exclusiveMinimum: 0, maximum: 20 }), id: uuid('Your own ID for the job. Sending it again never runs the job twice.'), input: uuid('A stored image to start from'), inputs: list(uuid('A stored image'), 'Up to 8 images, in the order the prompt mentions them', { maxItems: 8 }), mask: uuid('A stored PNG whose transparent area is repainted'), settings: any('Settings of the model, listed in the catalogue') }, ['model', 'prompt', 'maxCostUsd']),
      MediaJob: object({ id: uuid('Job ID'), status: choice(['working', 'ready', 'failed']), model: string(), outputId: uuid('Download this from storage when the job is ready'), estimatedCostUsd: number(), actualCostUsd: number(), mimeType: string(), bytes: integer(), progress: any('How far along it probably is'), error: object({ code: choice(['declined', 'provider_error', 'storage']), message: string() }) }, ['id', 'status', 'outputId']),
      CallRequest: object({ sdp: string('The browser\'s offer'), channel: integer(), subject: string('Your own random ID for the person'), agentId: string('Use this agent\'s instructions'), instructions: string(), model: choice(['live-fast', 'live']), voice: string('Built-in name or elevenlabs:<voice_id>. Defaults to marin.'), pace: choice(['quick', 'balanced', 'patient']), opening: string('What the agent says first'), history: list(object({ role: choice(['user', 'assistant']), text: string() }, ['role', 'text']), undefined, { maxItems: 40 }), seconds: integer('Longest call', { minimum: 30, maximum: 3600 }), watch: any('Questions answered while people speak'), guard: any('Limits that stop unsuitable speech'), handoff: object({ to: choice(['agent', 'app']), when: string() }, ['to', 'when']) }, ['sdp']),
      Call: object({ id: string(), status: choice(['live', 'ended']), model: string(), seconds: number(), endReason: { type: ['string', 'null'] }, startedAt: string(), endsAt: string(), turns: list(object({ who: choice(['user', 'agent']), text: string(), from: number(), to: number() })) }, ['id', 'status']),
      AgentInput: object({ name: string(), ttsProvider: choice(['openai', 'elevenlabs']), ttsVoice: string('Voice name or ElevenLabs ID'), instructions: string('Who it is, what it does and how it answers'), persona: string(), modelProvider: string('Such as openai or google'), modelId: string('A language model ID'), temperature: number(), commonTools: list(string(), 'Platform tools it may use') }),
      Agent: { allOf: [ref('AgentInput'), object({ agentId: string(), createdAt: string() }, ['agentId'])] },
      RunRequest: object({ agentId: string(), messages: list(object({ role: choice(['user', 'assistant']), content: string() }, ['role', 'content']), undefined, { minItems: 1 }), sessionId: string('Continue this conversation') }, ['agentId', 'messages']),
      RunAnswer: object({ content: string('The answer'), sessionId: string('Send it back to continue'), title: string(), traceId: string(), durationMs: integer(), usage: object({ inputTokens: integer(), outputTokens: integer(), cachedTokens: integer(), totalTokens: integer(), costUsd: number() }), metadata: any('Tools and agents it used, and the model') }, ['content', 'sessionId']),
      RunEvent: object({ type: choice(['run_started', 'status', 'token', 'toolStart', 'toolEnd', 'keepalive', 'final', 'error']), content: string('Text, for token'), sessionId: string(), toolName: string(), payload: any('The whole answer, for final'), message: string(), runId: string(), seq: integer() }, ['type']),
      Computer: object({ computerId: string(), status: choice(['disabled', 'provisioning', 'starting', 'running', 'idle', 'sleeping', 'resizing', 'restarting', 'stopping', 'error']), resourceProfile: string(), startedAt: { type: ['string', 'null'] } }),
      ComputerFile: object({ path: string(), content: string(), encoding: choice(['utf8', 'base64'], 'Defaults to utf8') }, ['path', 'content']),
    },
  },
};
if (API !== openapi.servers[0].url) openapi.servers[0].url = API;
