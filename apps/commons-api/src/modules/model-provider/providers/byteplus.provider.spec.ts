import { buildBytePlusModel } from './byteplus.provider';

jest.mock('@langchain/openai', () => {
  const { createRequire } = process.getBuiltinModule('module');
  return jest.requireActual(createRequire(__filename).resolve('@langchain/openai'));
});

describe('ModelArk chat transport', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      BYTEPLUS_ARK_API_KEY: ' private-fixture-key ',
      BYTEPLUS_ARK_API_BASE_URL: 'https://modelark.invalid/api/v3/',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('streams Flash output and reads the usage on its finish chunk', async () => {
    const modelId = 'deepseek-v4-1-flash-261017';
    const chunks = [
      { choices: [{ index: 0, delta: { role: 'assistant', content: 'Ready' }, finish_reason: null }] },
      {
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 18, completion_tokens: 1, total_tokens: 19, prompt_tokens_details: { cached_tokens: 4 } },
      },
    ];
    const stream = chunks.map((chunk) => `data: ${JSON.stringify({
      id: 'fixture-id', object: 'chat.completion.chunk', model: modelId, created: 1_760_000_000, ...chunk,
    })}\n\n`).join('') + 'data: [DONE]\n\n';
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      stream,
      { headers: { 'Content-Type': 'text/event-stream' } },
    ));
    const model = buildBytePlusModel({
      provider: 'byteplus',
      modelId,
      apiKey: 'ignored-key',
      baseUrl: 'https://ignored.invalid',
    });

    const messages = [];
    for await (const message of await model.stream('Reply with Ready.')) {
      messages.push(message);
    }

    expect(messages.map((message) => message.content).join('')).toBe('Ready');
    expect(messages.at(-1)?.usage_metadata).toMatchObject({
      input_tokens: 18, output_tokens: 1, total_tokens: 19, input_token_details: { cache_read: 4 },
    });
    const [url, request] = fetch.mock.calls[0];
    expect(String(url)).toBe('https://modelark.invalid/api/v3/chat/completions');
    expect(new Headers(request?.headers).get('authorization')).toBe('Bearer private-fixture-key');
    const body = JSON.parse(String(request?.body));
    expect(body).toMatchObject({
      model: modelId,
      stream: true,
      thinking: { type: 'disabled' },
      max_tokens: 2_000,
    });
    expect(body).not.toHaveProperty('stream_options');
  });

  it('rejects a model outside the platform catalog', () => {
    expect(() => buildBytePlusModel({ provider: 'byteplus', modelId: 'unlisted' }))
      .toThrow('Choose a BytePlus model from the Commons model catalog.');
  });
});
