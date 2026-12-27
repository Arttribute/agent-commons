import { AIMessageChunk } from '@langchain/core/messages';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import OpenAI from 'openai';
import { AppMeter } from '~/capacity/app-meter.service';
import { ModelProviderFactory } from '~/modules/model-provider/model-provider.factory';
import { checkOptions, findTextModel, parseChatRequest, providerError, toMessages } from './chat-completions';
import { ChatController } from './chat.controller';

const user = (content: unknown) => ({ role: 'user', content });
const pixel = 'data:image/png;base64,iVBORw0KGgo=';
const signal = new AbortController().signal;

describe('chat request', () => {
  it.each([
    [{ messages: [user('hi')] }, 'model'],
    [{ model: 'gpt-5.5', messages: [] }, 'messages'],
    [{ model: 'gpt-5.5', messages: [user([{ type: 'text' }])] }, 'messages[0].content[0].text'],
    [{ model: 'gpt-5.5', messages: [user('hi')], n: 2 }, 'n'],
    [{ model: 'gpt-5.5', messages: [user('hi')], temperature: 3 }, 'temperature'],
    [undefined, null],
  ])('names what is wrong', (body, param) => {
    let error: any;
    try {
      parseChatRequest(body);
    } catch (e) {
      error = e;
    }
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toMatchObject({ code: 'invalid_request', param });
  });

  it('takes a model with or without its provider', () => {
    expect(findTextModel('openai/gpt-5.5')).toBe(findTextModel('gpt-5.5'));
    expect(() => findTextModel('gpt-99')).toThrow('no model called gpt-99');
  });

  it('joins system messages first and names tool results', async () => {
    const request = parseChatRequest({
      model: 'gpt-5.5',
      messages: [
        { role: 'system', content: 'One.' },
        user('Weather?'),
        { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'weather', arguments: '{"city":"Kampala"}' } }] },
        { role: 'tool', tool_call_id: 'c1', content: '26C' },
        { role: 'developer', content: [{ type: 'text', text: 'Two.' }] },
      ],
    });
    const { messages } = await toMessages(request, findTextModel('gpt-5.5'), signal);
    expect(messages.map((item) => item.getType())).toEqual(['system', 'human', 'ai', 'tool']);
    expect(messages[0]!.content).toBe('One.\n\nTwo.');
    expect(messages[2]).toMatchObject({ tool_calls: [{ id: 'c1', name: 'weather', args: { city: 'Kampala' } }] });
    expect(messages[3]).toMatchObject({ name: 'weather', tool_call_id: 'c1' });
  });

  it('refuses images, addresses and options a model cannot use', async () => {
    const see = (url: string, model = 'gpt-5.5') =>
      toMessages(
        parseChatRequest({ model, messages: [user([{ type: 'text', text: 'What is this?' }, { type: 'image_url', image_url: { url } }])] }),
        findTextModel(model),
        signal,
      );
    expect((await see(pixel)).images).toBe(1);
    await expect(see(pixel, 'llama-3.3-70b-versatile')).rejects.toThrow('reads text only');
    for (const url of ['http://example.com/a.png', 'https://127.0.0.1/a.png', 'file:///etc/passwd'])
      await expect(see(url)).rejects.toMatchObject({ status: 400 });
    const stop = parseChatRequest({ model: 'gpt-5.5', messages: [user('hi')], stop: 'x' });
    expect(() => checkOptions(stop, findTextModel('gpt-5.5'))).toThrow('does not support stop');
  });

  it('keeps provider account details out of errors', () => {
    const model = findTextModel('gpt-5.5');
    const told = providerError({ status: 401, message: 'Incorrect API key sk-abc123456789' }, model);
    expect(told.getStatus()).toBe(503);
    expect(JSON.stringify(told.getResponse())).not.toContain('sk-');
    expect(providerError({ status: 429, message: 'org-abcdefgh over quota' }, model).getResponse()).toMatchObject({ code: 'model_busy' });
  });
});

/** The published OpenAI client is the reader these answers are written for. */
describe('chat completions through a client library', () => {
  let app: INestApplication;
  let client: OpenAI;
  let answers: (AIMessageChunk | Error)[] = [];
  const bound = jest.fn();
  const meter = {
    authorizeAgentRun: jest.fn().mockResolvedValue({ reservationId: 'hold' }),
    authorizeModelCall: jest.fn(),
    record: jest.fn(),
    finalizeAgentRun: jest.fn().mockResolvedValue(null),
  };
  const llm: any = {
    stream: async () =>
      (async function* () {
        for (const part of answers) {
          if (part instanceof Error) throw part;
          yield part;
        }
      })(),
    bindTools: (...args: unknown[]) => (bound(...args), llm),
    withConfig: (...args: unknown[]) => (bound(...args), llm),
  };
  const build = jest.fn(() => llm);
  let scopes = ['runtime:chat'];
  const key = process.env.OPENAI_API_KEY;

  beforeAll(async () => {
    process.env.OPENAI_API_KEY = 'test';
    delete process.env.ANTHROPIC_API_KEY;
    const module = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: ModelProviderFactory, useValue: { build } },
        { provide: AppMeter, useValue: meter },
      ],
    }).compile();
    app = module.createNestApplication();
    app.enableVersioning();
    app.use((req: any, _res: unknown, next: () => void) => {
      req.principal = { principalId: 'owner', projectId: 'p', workspaceId: 'w', authMethod: 'gateway', scopes };
      next();
    });
    await app.listen(0, '127.0.0.1');
    client = new OpenAI({ apiKey: 'csk_test', baseURL: `${await app.getUrl()}/v1`, maxRetries: 0 });
  });
  beforeEach(() => {
    scopes = ['runtime:chat'];
    jest.clearAllMocks();
  });
  afterAll(async () => {
    await app.close();
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const usage = { input_tokens: 12, output_tokens: 5, total_tokens: 17 };
  const request = { model: 'gpt-5.5', messages: [{ role: 'user' as const, content: 'Hello' }] };

  it('answers once, metered once', async () => {
    answers = [
      new AIMessageChunk({ content: [{ type: 'reasoning', text: 'secret' }, { type: 'text', text: 'Hi' }] as any }),
      new AIMessageChunk({ content: ' there', usage_metadata: usage }),
    ];
    const answer = await client.chat.completions.create(request);
    expect(answer).toMatchObject({
      object: 'chat.completion',
      model: 'gpt-5.5',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Hi there' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 },
    });
    expect(meter.record).toHaveBeenCalledTimes(1);
    expect(meter.record.mock.calls[0][0]).toMatchObject({ inputTokens: 12, outputTokens: 5, creditReservationId: 'hold' });
    expect(meter.finalizeAgentRun).toHaveBeenCalledWith('hold');
  });

  it('streams words and tool calls a client can put back together', async () => {
    answers = [
      new AIMessageChunk({ content: 'Let me look.' }),
      new AIMessageChunk({ content: '', tool_call_chunks: [{ index: 3, id: 'c1', name: 'weather', args: '{"ci', type: 'tool_call_chunk' }] }),
      new AIMessageChunk({ content: '', tool_call_chunks: [{ index: 3, args: 'ty":"Kampala"}', type: 'tool_call_chunk' }], usage_metadata: usage }),
    ];
    const stream = client.beta.chat.completions.stream({
      ...request,
      stream_options: { include_usage: true },
      tools: [{ type: 'function', function: { name: 'weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } } }],
      tool_choice: 'required',
    });
    const answer = await stream.finalChatCompletion();
    expect(answer.choices[0]).toMatchObject({
      finish_reason: 'tool_calls',
      message: { content: 'Let me look.', tool_calls: [{ id: 'c1', function: { name: 'weather', arguments: '{"city":"Kampala"}' } }] },
    });
    expect(answer.usage).toMatchObject({ total_tokens: 17 });
    expect(bound.mock.calls[0][1]).toMatchObject({ tool_choice: 'required' });
    expect(meter.record).toHaveBeenCalledTimes(1);
  });

  it('passes a JSON format through', async () => {
    answers = [new AIMessageChunk({ content: '{"a":1}', usage_metadata: usage })];
    const response_format = { type: 'json_object' as const };
    await client.chat.completions.create({ ...request, response_format });
    expect(bound).toHaveBeenCalledWith({ response_format });
  });

  it('gives clear errors with the right status', async () => {
    answers = [];
    await expect(client.chat.completions.create({ ...request, model: 'nope' })).rejects.toMatchObject({ status: 404, code: 'model_not_found' });
    await expect(client.chat.completions.create({ ...request, model: 'claude-opus-4-6' })).rejects.toMatchObject({ status: 400, code: 'own_key_required' });
    answers = [Object.assign(new Error('rate limited for org-secret123'), { status: 429 })];
    const busy = await client.chat.completions.create(request).catch((e) => e);
    expect(busy).toMatchObject({ status: 429, code: 'model_busy' });
    expect(busy.message).not.toContain('secret');
    expect(meter.record).not.toHaveBeenCalled();
    expect(meter.finalizeAgentRun).toHaveBeenCalled();
    build.mockImplementationOnce(() => {
      throw new TypeError('secret detail');
    });
    const broken = await client.chat.completions.create(request).catch((e) => e);
    expect(broken).toMatchObject({ status: 500, code: 'internal_error' });
    expect(broken.message).not.toContain('secret');
    scopes = ['runtime:speech'];
    await expect(client.chat.completions.create(request)).rejects.toMatchObject({ status: 403 });
  });

  it('charges for what was written when the provider stops half way', async () => {
    answers = [new AIMessageChunk({ content: 'Part of an answer' }), Object.assign(new Error('gone'), { status: 500 })];
    const stream = await client.chat.completions.create({ ...request, stream: true });
    await expect(
      (async () => {
        for await (const _ of stream);
      })(),
    ).rejects.toThrow('unavailable');
    expect(meter.record.mock.calls[0][0]).toMatchObject({ outputTokens: 5 });
  });
});
