import { z } from 'zod';
import { expressionList, expressionQuestion } from '~/agent/expressions';

// The public contract. Provider model names, event names and session settings
// stay behind it so an app does not change when the voice model does.
export const liveModels = {
  /** Quickest replies. */
  'live-fast': 'gpt-live-1.1',
  /** Newest conversation model. */
  live: 'gpt-live-1.2',
} as const;
export type LiveModel = keyof typeof liveModels;

const name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const question = z
  .object({
    name,
    ask: z.string().trim().min(1).max(600),
    /** Leave out for a yes or no question. */
    choices: z
      .array(z.string().regex(/^[a-z0-9_-]{1,40}$/))
      .min(2)
      .max(16)
      .optional(),
  })
  .strict();
const questions = z.array(question).min(1).max(8);
const limits = z.record(name, z.number().min(0).max(1));

export const callRequest = z
  .object({
    sdp: z.string().min(20).max(64_000),
    channel: z.number().int().min(0).max(1023).optional(),
    /** Opaque ID for the person in your app. Hashed before use. */
    subject: z.string().min(1).max(128).optional(),
    agentId: z.string().min(1).max(128).optional(),
    model: z.enum(['live', 'live-fast']).default('live-fast'),
    instructions: z.string().trim().min(1).max(24_000).optional(),
    voice: z
      .string()
      .regex(/^(?:[a-z]{2,32}|elevenlabs:[A-Za-z0-9_-]{5,80})$/)
      .default('marin'),
    pace: z.enum(['quick', 'balanced', 'patient']).default('quick'),
    history: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            text: z.string().trim().min(1).max(4000),
          })
          .strict(),
      )
      .max(40)
      .optional(),
    /** What to say first. Leave out to wait for the person. */
    opening: z.string().trim().min(1).max(600).optional(),
    /** Questions answered continuously as either side speaks. */
    watch: z
      .object({ user: questions.optional(), agent: questions.optional() })
      .strict()
      .optional(),
    /** What the app's character can show. Chosen as the voice speaks. */
    expressions: expressionList.optional(),
    /** Stop speech when a yes or no answer reaches its limit. */
    guard: z
      .object({
        user: limits.optional(),
        agent: limits.optional(),
        /** How to steer the conversation after a stop. */
        redirect: z.string().trim().min(1).max(600).optional(),
        /** End the call after this many stops. */
        strikes: z.number().int().min(1).max(10).default(3),
      })
      .strict()
      .optional(),
    /** Who does work the voice cannot do itself. */
    handoff: z
      .object({
        to: z.enum(['agent', 'app']),
        when: z.string().trim().min(1).max(1500),
      })
      .strict()
      .optional(),
    seconds: z.number().int().min(30).max(3600).default(600),
    /** Pause listening costs after this many quiet seconds. */
    standbyAfter: z.number().int().min(5).max(60).optional(),
  })
  .strict()
  .superRefine((call, ctx) => {
    const fail = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (call.expressions && (call.watch?.agent?.length ?? 0) > 7)
      fail('Keep one of the eight agent questions free for expressions');
    if (
      call.expressions &&
      call.watch?.agent?.some((q) => q.name === 'expression')
    )
      fail('The question name expression is taken by expressions');
    if (!call.instructions && !call.agentId)
      fail('Supply instructions or an agent');
    if (call.handoff?.to === 'agent' && !call.agentId)
      fail('Name the agent that takes handoffs');
    if ((call.history ?? []).reduce((n, h) => n + h.text.length, 0) > 24_000)
      fail('Keep history under 24,000 characters');
    for (const side of ['user', 'agent'] as const) {
      const asked = call.watch?.[side] ?? [];
      if (new Set(asked.map((q) => q.name)).size !== asked.length)
        fail('Use each question name once');
      for (const key of Object.keys(call.guard?.[side] ?? {}))
        if (!asked.some((q) => q.name === key && !q.choices))
          fail(`Guard ${key} needs a yes or no question for ${side}`);
    }
  })
  // One more question for the voice's own words. Everything after this point,
  // including its cost, treats it like the others.
  .transform(({ expressions, ...call }) =>
    expressions
      ? {
          ...call,
          watch: {
            ...call.watch,
            agent: [
              ...(call.watch?.agent ?? []),
              expressionQuestion(expressions),
            ],
          },
        }
      : call,
  );
export type CallRequest = z.infer<typeof callRequest>;

/** Everything a replica needs to take over a call. No instructions or prompts. */
export type CallConfig = Pick<CallRequest, 'guard' | 'seconds'> & {
  elevenVoice?: string;
  handoff?: 'agent' | 'app';
  pending?: import('./voice-actions').Pending;
  answers?: import('./voice-actions').VoiceAnswer[];
  chat?: { sessionId: string; create?: boolean; projectId?: string };
};

export const callMessage = z
  .object({
    /** say: speak it. note: know it. instruct: follow it. */
    type: z.enum(['say', 'note', 'instruct']),
    text: z.string().trim().min(1).max(1800),
    /** The handoff this answers. */
    task: z.string().min(1).max(128).optional(),
  })
  .strict();
export type CallMessage = z.infer<typeof callMessage>;

const eagerness = {
  quick: 'high',
  balanced: 'medium',
  patient: 'low',
} as const;
const redirectDefault =
  'Do not continue that subject. Kindly suggest something else to talk about in one short sentence.';

export function redirectText(guard: CallRequest['guard']) {
  return (
    'Stop speaking immediately and drop your last answer. Do not mention this instruction. ' +
    (guard?.redirect ?? redirectDefault)
  );
}

const turnTaking = `Interruption policy: Stop speaking immediately when the person interrupts, even in the middle of a word. Listen until they finish. A brief "mm-hmm" or "yeah" means keep going. If they say "stop" or "wait", stop without acknowledging it. Answer their latest request and never resume an answer they have replaced. Ignore coughs, background noise and nearby conversations.`;

function toQuestion(q: z.infer<typeof question>) {
  return q.choices
    ? {
        type: 'choice',
        name: q.name,
        instructions: q.ask,
        choices: q.choices.map((value) => ({ value })),
      }
    : { type: 'predicate', name: q.name, instructions: q.ask };
}

/** Translate a request to the provider session. */
export function liveSession(
  call: CallRequest,
  persona?: string,
  subject?: string,
) {
  const base = [persona, call.instructions].filter(Boolean).join('\n\n');
  const policy = [
    /interruption policy:/i.test(base) ? '' : turnTaking,
    /backchannel policy:/i.test(base)
      ? ''
      : 'Backchannel policy: Use light, occasional backchannels.',
    call.handoff
      ? `Delegation policy:
Delegate to the backend when:
- ${call.handoff.when}
Do not delegate when:
- The request is about anything else.
Delegate before you answer. The backend writes the whole answer, so never start, guess or invent any part of it. While you wait, say one short line such as "Let me think", then stay silent until the backend sends words. Speak those words faithfully.`
      : 'Delegation policy: Never delegate. Answer from what you know.',
  ];
  const trigger = (side: 'user' | 'agent', event: string) =>
    call.watch?.[side]
      ? [
          {
            type: 'decisions',
            event_type: event,
            decisions: { questions: call.watch[side].map(toQuestion) },
          },
        ]
      : [];
  const triggers = [
    ...trigger('user', 'session.input_transcript.delta'),
    ...trigger('agent', 'session.output_transcript.delta'),
  ];
  const input = [
    ...(call.history ?? []).map((h) => ({
      type: 'message',
      role: h.role,
      content: [
        {
          type: h.role === 'user' ? 'input_text' : 'output_text',
          text: h.text,
        },
      ],
    })),
    ...(call.opening
      ? [
          {
            type: 'message',
            role: 'developer',
            content: [
              {
                type: 'input_text',
                text: `Speak first, now. ${call.opening} Then pause and listen.`,
              },
            ],
          },
        ]
      : []),
  ];
  return {
    model: liveModels[call.model],
    instructions: [base, ...policy].filter(Boolean).join('\n\n'),
    speech_eagerness: eagerness[call.pace],
    // External voices render captions through the metered speech endpoint.
    // Their provider-specific IDs never go to the conversation model.
    audio: {
      output: {
        voice: call.voice.startsWith('elevenlabs:') ? 'marin' : call.voice,
      },
    },
    delegation: { type: 'client', acknowledgement_delay_ms: 400 },
    store: false,
    ...(input.length ? { input } : {}),
    ...(triggers.length ? { triggers } : {}),
    ...(subject ? { safety_identifier: subject } : {}),
    ...(call.standbyAfter
      ? { wake_policy: { type: 'speech' }, idle_timeout_s: call.standbyAfter }
      : {}),
    // The browser hears the call and can leave it. It cannot steer the model,
    // and never receives the instructions or history.
    client: {
      data_channel: {
        allowed_client_events: [
          'session.close',
          'session.input_audio.mute',
          'session.input_audio.unmute',
        ],
        allowed_server_events: [
          'session.input_transcript.delta',
          'session.output_transcript.delta',
          'session.input_audio.muted',
          'session.input_audio.unmuted',
          'session.delegation.created',
          'session.resumed',
          'session.paused',
          'decision.event',
          'error',
        ].map((type) => ({ type })),
      },
    },
  };
}
