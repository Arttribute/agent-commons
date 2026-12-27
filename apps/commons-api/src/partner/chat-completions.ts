import { HttpException } from '@nestjs/common';
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type AIMessageChunk,
  type BaseMessage,
} from '@langchain/core/messages';
import { z } from 'zod';
import {
  currentModelId,
  MODEL_REGISTRY,
  type ModelRegistryEntry,
} from '~/modules/model-provider/model-registry';
import { safeFetch } from '~/utils/safe-fetch';

/**
 * The widely used chat completions format, for every text model we host. An
 * app that already speaks it changes its base URL, key and model name.
 */
const text = z.object({ type: z.literal('text'), text: z.string().max(1_000_000) });
const image = z.object({
  type: z.literal('image_url'),
  image_url: z.object({ url: z.string().min(1).max(12_000_000), detail: z.string().optional() }),
});
const words = z.union([z.string().max(1_000_000), z.array(text).min(1).max(100)]);
const call = z.object({
  id: z.string().min(1).max(200),
  type: z.literal('function').default('function'),
  function: z.object({ name: z.string().min(1).max(64), arguments: z.string().max(200_000) }),
});
const message = z.discriminatedUnion('role', [
  z.object({ role: z.literal('system'), content: words }),
  z.object({ role: z.literal('developer'), content: words }),
  z.object({
    role: z.literal('user'),
    content: z.union([z.string().max(1_000_000), z.array(z.union([text, image])).min(1).max(100)]),
  }),
  z.object({
    role: z.literal('assistant'),
    content: words.nullish(),
    tool_calls: z.array(call).max(64).optional(),
  }),
  z.object({ role: z.literal('tool'), content: words, tool_call_id: z.string().min(1).max(200) }),
]);
const name = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const schema = z
  .object({
    model: z.string().min(1).max(200),
    messages: z.array(message).min(1).max(500),
    stream: z.boolean().nullish(),
    stream_options: z.object({ include_usage: z.boolean().optional() }).nullish(),
    max_tokens: z.number().int().min(1).max(64_000).nullish(),
    max_completion_tokens: z.number().int().min(1).max(64_000).nullish(),
    temperature: z.number().min(0).max(2).nullish(),
    top_p: z.number().min(0).max(1).nullish(),
    presence_penalty: z.number().min(-2).max(2).nullish(),
    frequency_penalty: z.number().min(-2).max(2).nullish(),
    stop: z.union([z.string().min(1), z.array(z.string().min(1)).max(4)]).nullish(),
    reasoning_effort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']).nullish(),
    verbosity: z.enum(['low', 'medium', 'high']).nullish(),
    n: z.literal(1, { errorMap: () => ({ message: 'Only one choice per request is supported' }) }).nullish(),
    tools: z
      .array(
        z.object({
          type: z.literal('function'),
          function: z.object({
            name,
            description: z.string().max(4_000).optional(),
            parameters: z.record(z.unknown()).optional(),
            strict: z.boolean().nullish(),
          }),
        }),
      )
      .max(128)
      .nullish(),
    tool_choice: z
      .union([
        z.enum(['auto', 'none', 'required']),
        z.object({ type: z.literal('function'), function: z.object({ name }) }),
      ])
      .nullish(),
    response_format: z
      .discriminatedUnion('type', [
        z.object({ type: z.literal('text') }),
        z.object({ type: z.literal('json_object') }),
        z.object({
          type: z.literal('json_schema'),
          json_schema: z.object({
            name,
            description: z.string().max(4_000).optional(),
            schema: z.record(z.unknown()),
            strict: z.boolean().nullish(),
          }),
        }),
      ])
      .nullish(),
  });
export type ChatRequest = z.infer<typeof schema>;

/** An error in the shape client libraries for this format read. */
export class ChatError extends HttpException {
  constructor(status: number, code: string, message: string, param: string | null = null) {
    super({ code, message, param }, status);
  }
}

export function parseChatRequest(body: unknown): ChatRequest {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  let issue = parsed.error.issues[0]!;
  // Where several shapes are allowed, explain the one that came closest.
  while (issue.code === 'invalid_union') {
    const near = (error: z.ZodError) =>
      (error.issues.some((item) => item.code === 'invalid_literal') ? -100 : 0) +
      Math.max(...error.issues.map((item) => item.path.length));
    const [best] = [...issue.unionErrors].sort((a, b) => near(b) - near(a));
    if (!best?.issues[0]) break;
    issue = best.issues[0];
  }
  const param = issue.path.reduce<string>(
    (path, part) => (typeof part === 'number' ? `${path}[${part}]` : path ? `${path}.${part}` : part),
    '',
  );
  throw new ChatError(
    400,
    'invalid_request',
    param ? `${param}: ${issue.message}` : 'Send a JSON body with model and messages.',
    param || null,
  );
}

/** Takes gpt-5.5 or openai/gpt-5.5. */
export function findTextModel(id: string): ModelRegistryEntry {
  const model = MODEL_REGISTRY.find(({ provider, modelId }) => {
    const name = currentModelId(provider, id.replace(`${provider}/`, ''));
    return modelId === name;
  });
  if (!model)
    throw new ChatError(
      404,
      'model_not_found',
      `There is no model called ${id.slice(0, 80)}. See https://www.agentcommons.io/models for the full list.`,
      'model',
    );
  return model;
}

const inline = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const maxImages = 10;
const maxImageBytes = 8 * 1024 * 1024;

/** Providers differ in which addresses they will fetch, so we always inline. */
async function inlined(url: string, signal: AbortSignal) {
  if (inline.test(url)) return url;
  if (!url.startsWith('https://'))
    throw new ChatError(400, 'invalid_image', 'Send images as an https URL or a base64 data URL (PNG, JPEG, WebP or GIF).', 'messages');
  try {
    const response = await safeFetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
    const type = response.headers.get('content-type')?.split(';')[0] ?? '';
    if (!response.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) throw new Error();
    if (Number(response.headers.get('content-length') ?? 0) > maxImageBytes) throw new Error();
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.byteLength;
      if (size > maxImageBytes) throw new Error();
      parts.push(part);
    }
    return `data:${type};base64,${Buffer.concat(parts).toString('base64')}`;
  } catch {
    throw new ChatError(400, 'invalid_image', 'An image URL could not be read. Use a public PNG, JPEG, WebP or GIF up to 8 MB.', 'messages');
  }
}

const plain = (content: z.infer<typeof words> | null | undefined) =>
  typeof content === 'string' ? content : (content ?? []).map((part) => part.text).join('');

export async function toMessages(request: ChatRequest, model: ModelRegistryEntry, signal: AbortSignal) {
  let images = 0;
  const names = new Map<string, string>();
  // Some providers accept one system message, and only at the start.
  const system: string[] = [];
  const messages: BaseMessage[] = [];
  for (const [index, item] of request.messages.entries()) {
    if (item.role === 'system' || item.role === 'developer') {
      system.push(plain(item.content));
      continue;
    }
    if (item.role === 'tool') {
      const tool = names.get(item.tool_call_id);
      if (!tool)
        throw new ChatError(400, 'invalid_request', `messages[${index}].tool_call_id does not match an earlier tool call.`, `messages[${index}].tool_call_id`);
      messages.push(new ToolMessage({ content: plain(item.content), tool_call_id: item.tool_call_id, name: tool }));
      continue;
    }
    if (item.role === 'assistant') {
      const calls = (item.tool_calls ?? []).map((made) => {
        names.set(made.id, made.function.name);
        let args: Record<string, unknown>;
        try {
          args = JSON.parse(made.function.arguments || '{}');
        } catch {
          throw new ChatError(400, 'invalid_request', `messages[${index}].tool_calls: arguments must be JSON.`, `messages[${index}].tool_calls`);
        }
        return { id: made.id, name: made.function.name, args, type: 'tool_call' as const };
      });
      messages.push(new AIMessage({ content: plain(item.content), ...(calls.length ? { tool_calls: calls } : {}) }));
      continue;
    }
    if (typeof item.content === 'string') {
      messages.push(new HumanMessage(item.content));
      continue;
    }
    const parts = [];
    for (const part of item.content) {
      if (part.type === 'text') {
        parts.push(part);
        continue;
      }
      if (!model.supportsVision)
        throw new ChatError(400, 'unsupported_input', `${model.displayName} reads text only. Choose a model that accepts images.`, `messages[${index}].content`);
      if (++images > maxImages)
        throw new ChatError(400, 'too_many_images', `Send up to ${maxImages} images in one request.`, 'messages');
      parts.push({ type: 'image_url' as const, image_url: { url: await inlined(part.image_url.url, signal) } });
    }
    messages.push(new HumanMessage({ content: parts }));
  }
  if (!messages.length)
    throw new ChatError(400, 'invalid_request', 'Add at least one user message.', 'messages');
  return {
    images,
    messages: system.length ? [new SystemMessage(system.join('\n\n')), ...messages] : messages,
    /** For the worst-case price. Pictures are counted separately. */
    prompts: [
      ...system,
      ...messages.map((item) =>
        (typeof item.content === 'string'
          ? item.content
          : item.content.map((part) => ('text' in part ? String(part.text) : '')).join('')) +
        (item instanceof AIMessage && item.tool_calls?.length ? JSON.stringify(item.tool_calls) : ''),
      ),
      ...(request.tools?.length ? [JSON.stringify(request.tools)] : []),
      ...(request.response_format?.type === 'json_schema' ? [JSON.stringify(request.response_format)] : []),
    ],
  };
}

/** Options that a model would reject, refused here with a clear reason. */
export function checkOptions(request: ChatRequest, model: ModelRegistryEntry) {
  const reasoning = model.provider === 'openai' && /^gpt-[5-9]/.test(model.modelId);
  if (request.stop && reasoning)
    throw new ChatError(400, 'unsupported_parameter', `${model.displayName} does not support stop.`, 'stop');
  const format = request.response_format?.type;
  if (format && format !== 'text' && !supportsJson(model))
    throw new ChatError(400, 'unsupported_parameter', `${model.displayName} does not support response_format. Ask for JSON in your instructions, or use a tool.`, 'response_format');
  if (request.tool_choice && request.tool_choice !== 'none' && !request.tools?.length)
    throw new ChatError(400, 'invalid_request', 'tool_choice needs tools.', 'tool_choice');
}

/** Providers whose own API takes a JSON schema in this format. */
export const supportsJson = (model: Pick<ModelRegistryEntry, 'provider'>) =>
  model.provider === 'openai' || model.provider === 'byteplus';

/** Reasoning and provider-specific parts never leave the API. */
export function textOf(content: AIMessageChunk['content']) {
  return typeof content === 'string'
    ? content
    : content
        .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
        .join('');
}

export function finishReason(whole: AIMessageChunk | undefined) {
  if (whole?.tool_calls?.length || whole?.invalid_tool_calls?.length) return 'tool_calls';
  const data = (whole?.response_metadata ?? {}) as Record<string, any>;
  const reason = String(
    data.incomplete_details?.reason ?? data.finish_reason ?? data.finishReason ?? data.stop_reason ?? '',
  ).toLowerCase();
  if (/length|max/.test(reason)) return 'length';
  if (/filter|safety|refusal|recitation|blocklist|prohibited/.test(reason)) return 'content_filter';
  return 'stop';
}

export function toolCalls(whole: AIMessageChunk | undefined) {
  return [
    ...(whole?.tool_calls ?? []).map((made) => ({
      id: made.id ?? '',
      name: made.name,
      args: JSON.stringify(made.args ?? {}),
    })),
    ...(whole?.invalid_tool_calls ?? []).map((made) => ({
      id: made.id ?? '',
      name: made.name ?? '',
      args: made.args ?? '',
    })),
  ].map(({ id, name: tool, args }, index) => ({
    id: id || `call_${index}`,
    type: 'function' as const,
    function: { name: tool, arguments: args },
  }));
}

/**
 * What went wrong at the provider, without passing on its account details.
 * Only a rejected request explains itself, because the caller can fix it.
 */
export function providerError(error: unknown, model: ModelRegistryEntry): ChatError {
  if (error instanceof ChatError) return error;
  const problem = error as { status?: number; statusCode?: number; message?: string; name?: string };
  const status = Number(problem?.status ?? problem?.statusCode ?? /\[(\d{3})\b/.exec(problem?.message ?? '')?.[1]);
  if (problem?.name === 'TimeoutError')
    return new ChatError(504, 'model_timeout', `${model.displayName} took too long to answer. Try again.`);
  if (status === 400 || status === 413 || status === 422) {
    const detail = String(problem.message ?? '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\b(org|proj|req|key|sk)[-_][\w-]{6,}/gi, '')
      .replace(/^\s*\d{3}\s*/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
    return new ChatError(400, 'model_rejected_request', detail || `${model.displayName} could not accept this request.`);
  }
  if (status === 404)
    return new ChatError(404, 'model_retired', `${model.displayName} is no longer offered by its provider. Choose another model.`, 'model');
  if (status === 429)
    return new ChatError(429, 'model_busy', `${model.displayName} is busy right now. Try again shortly.`);
  return new ChatError(503, 'model_unavailable', `${model.displayName} is unavailable right now. Try again shortly.`);
}

