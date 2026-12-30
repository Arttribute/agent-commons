import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import type { CopilotUiContext } from '../agent/copilot-platform-guide';

const steps = ['tools', 'routines', 'computer'] as const;
const reply = z.object({
  step: z.enum(steps),
  answer: z.string().trim().min(1).max(240),
  after: z.number().int().min(0).max(100000),
}).strict();

// These are display-only replies. They confer no access and never start work.
export function recordSetupReply(previous: unknown, input: unknown) {
  const parsed = reply.safeParse(input);
  if (!parsed.success) throw new BadRequestException('Invalid setup reply');
  const saved = z.array(reply).max(steps.length).safeParse(previous);
  if (!saved.success) throw new BadRequestException('This is not a setup chat');
  const replies = saved.data;
  const index = steps.indexOf(parsed.data.step);
  const existing = replies[index];
  if (existing?.answer === parsed.data.answer && existing.after === parsed.data.after)
    return replies;
  if (existing && replies.length === steps.length && existing.after === parsed.data.after) {
    replies[index] = parsed.data;
    return replies;
  }
  if (index !== replies.length || parsed.data.after < (replies.at(-1)?.after ?? 0))
    throw new ConflictException('Setup has changed. Reload this chat.');
  return [...replies, parsed.data];
}

const guides = {
  tools: 'Which apps should I use? The user can review permissions, approve a workspace connection with the provider, then enable specific actions for this agent. Existing accounts may still need permissions.',
  routines: 'What should I do on a schedule? The user can describe a task, choose a time and a one-time or repeating schedule, save it and add more. Cloud repeats follow a fixed UTC time. Runs use credits.',
  computer: 'Should I have a dedicated computer? Recommend one for technical work such as coding, testing and browser automation. The user can choose capabilities and idle time. Running a computer uses credits and may require an upgrade.',
};

// Client input selects a fixed help topic. Never interpolate user text into
// the system message or treat a question as authorization to do the setup.
export function setupQuestion(context: CopilotUiContext | undefined, agentId: string) {
  const step = context?.resource?.setupStep;
  if (context?.routeName !== 'Agent setup' || context.resourceType !== 'agent' ||
      context.resourceId !== agentId || (step !== 'tools' && step !== 'routines' && step !== 'computer')) return '';
  return [
    'You are helping your owner set you up in this chat. Answer their question concisely in the first person.',
    'The steps are apps, scheduled tasks and a computer. Each has a Not now button.',
    'Current question: ' + guides[step],
    'The user must act on the current card or choose Not now there. Keep the current question open. Never claim to have made a change, completed a step or verified access. Do not ask for credentials. Normal work resumes after setup.',
  ].join('\n');
}
