import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';
import { buildOpenAIModel } from './openai.provider';

// The suite replaces provider libraries with stand-ins. These tests read what
// the real one sends.
jest.mock('@langchain/openai', () =>
  jest.requireActual('../../../../node_modules/@langchain/openai/dist/index.cjs'),
);

const call = {
  id: 'fc_1',
  type: 'function_call',
  call_id: 'call_1',
  name: 'weather',
  arguments: '{"city":"Nairobi"}',
  status: 'completed',
};
/** An earlier turn, as LangChain keeps it: the provider's own output items. */
const history = (reasoning: Record<string, unknown>) => [
  new HumanMessage('What is the weather in Nairobi?'),
  new AIMessage({
    content: '',
    tool_calls: [{ id: 'call_1', name: 'weather', args: { city: 'Nairobi' } }],
    response_metadata: {
      output: [{ id: 'rs_1', type: 'reasoning', summary: [], ...reasoning }, call],
    },
  }),
  new ToolMessage({ tool_call_id: 'call_1', content: '24C' }),
];
const reply = () => {
  const response = {
    id: 'resp_1',
    model: 'gpt-5.4-mini',
    status: 'completed',
    output: [
      {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: 'It is 24C.', annotations: [] }],
      },
    ],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
  };
  const events = [
    { type: 'response.output_text.delta', delta: 'It is 24C.', content_index: 0 },
    { type: 'response.completed', response },
  ];
  return new Response(
    events
      .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      .join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );
};

describe('OpenAI conversations without copies at OpenAI', () => {
  const sent: any[] = [];
  let answers: Array<() => Response> = [];
  const realFetch = global.fetch;
  beforeEach(() => {
    sent.length = 0;
    answers = [];
    global.fetch = (async (_url: unknown, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return (answers.shift() ?? reply)();
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });
  const model = (modelId = 'gpt-5.4-mini') =>
    buildOpenAIModel({ provider: 'openai', modelId, apiKey: 'test' });
  const tools = [
    { type: 'function', function: { name: 'weather', parameters: { type: 'object', properties: {} } } },
  ];

  it('asks OpenAI to keep no copy, also once tools are bound', async () => {
    await model().invoke('Hello');
    const answer = await model().bindTools(tools).invoke('Hello');
    expect(answer.content).toEqual([
      expect.objectContaining({ type: 'text', text: 'It is 24C.' }),
    ]);
    for (const body of sent)
      expect(body).toMatchObject({
        store: false,
        include: ['reasoning.encrypted_content'],
      });
    expect(sent[1].tools).toHaveLength(1);
  });

  it('returns sealed reasoning to the model after a tool call', async () => {
    await model().invoke(history({ encrypted_content: 'sealed' }));
    expect(sent[0].input).toEqual([
      expect.objectContaining({ role: 'user' }),
      expect.objectContaining({ type: 'reasoning', encrypted_content: 'sealed' }),
      expect.not.objectContaining({ id: 'fc_1' }),
      expect.objectContaining({ type: 'function_call_output', call_id: 'call_1' }),
    ]);
  });

  it('continues conversations whose reasoning was only kept at OpenAI', async () => {
    await model().invoke(history({}));
    expect(sent[0].input.map((item: any) => item.type)).toEqual([
      'message',
      'function_call',
      'function_call_output',
    ]);
    expect(JSON.stringify(sent[0].input)).not.toMatch(/rs_1|fc_1/);
  });

  it('carries on without reasoning that another account made', async () => {
    answers = [
      () =>
        Response.json(
          { error: { code: 'invalid_encrypted_content', type: 'invalid_request_error', message: 'Could not be verified.' } },
          { status: 400 },
        ),
    ];
    const answer = await model().invoke(history({ encrypted_content: 'sealed' }));
    expect(answer.text).toBe('It is 24C.');
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[1].input)).not.toContain('sealed');
    expect(sent[1].input).toHaveLength(3);
  });

  it('does not hide other errors', async () => {
    answers = [
      () => Response.json({ error: { code: 'invalid_value', message: 'No.' } }, { status: 400 }),
    ];
    await expect(model().invoke('Hello')).rejects.toThrow('No.');
    expect(sent).toHaveLength(1);
  });
});
