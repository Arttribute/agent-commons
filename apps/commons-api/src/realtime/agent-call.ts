import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';

// In-app calls share the realtime service, metering and supervisor with the
// project API. Their namespace cannot be selected by a developer project key.
export function callOwner(
  principal: ApiKeyPrincipal | undefined,
  caller?: string,
) {
  if (
    !caller ||
    !principal ||
    principal.projectId ||
    principal.principalType !== 'service' ||
    caller === principal.principalId ||
    !principal.scopes?.includes('agents:run') ||
    !principal.scopes.includes('agents:read')
  )
    throw new ForbiddenException('Sign in to call your agent');
  return {
    ...principal,
    principalType: 'user' as const,
    principalId: caller,
    projectId: 'commons-live:' + caller,
  };
}

const voices = [
  'marin',
  'cedar',
  'coral',
  'alloy',
  'ash',
  'ballad',
  'echo',
  'sage',
  'shimmer',
  'verse',
] as const;
const offer = z
  .object({
    sdp: z.string().min(20).max(64_000),
    channel: z.number().int().min(0).max(1023),
    // Only signed-in Commons chats opt in. The public project contract
    // deliberately does not expose a way to attach to a user's session.
    chat: z
      .object({
        sessionId: z.string().uuid().optional(),
        projectId: z.string().uuid().optional(),
      })
      .strict()
      .optional(),
    history: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            text: z.string().trim().min(1).max(2000),
          })
          .strict(),
      )
      .max(10)
      .optional(),
  })
  .strict();

export function agentCall(
  owner: string,
  agent: {
    ownerUserId?: string | null;
    owner?: string | null;
    name: string;
    persona?: string | null;
    instructions?: string | null;
    isSystemManaged?: boolean;
    isDefault?: boolean;
    ttsProvider?: string | null;
    ttsVoice?: string | null;
  },
  body: unknown,
) {
  if ((agent.ownerUserId || agent.owner) !== owner)
    throw new ForbiddenException('Only the owner may call this agent');
  const input = offer.safeParse(body);
  if (!input.success)
    throw new BadRequestException('Invalid call offer or history');
  const copilot = agent.isSystemManaged && agent.isDefault;
  const voice =
    agent.ttsProvider === 'elevenlabs' && agent.ttsVoice
      ? 'elevenlabs:' + agent.ttsVoice
      : voices.find((name) => name === agent.ttsVoice);
  return {
    ...input.data,
    subject: owner,
    seconds: 600,
    standbyAfter: 15,
    voice: voice || (copilot ? 'meridian' : 'marin'),
    instructions: [
      `You are ${agent.name}. You are in a live voice conversation.`,
      agent.persona,
      agent.isSystemManaged
        ? 'Help the user work with Agent Commons.'
        : agent.instructions,
      copilot &&
        'Speak in a relaxed, warm, conversational tone at an easy pace. Leave short natural pauses. Keep the energy low-key.',
      'Use concise spoken replies. You have no access to tools or files in this call. Never claim to take actions. Suggest using text chat for those requests.',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 24000),
    expressions: [
      'hello',
      'happy',
      'laugh',
      'cheer',
      'idea',
      'wow',
      'curious',
      'silly',
      'surprised',
      'worried',
      'sad',
      'calm',
      'alert',
    ],
  };
}
