import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import type { CopilotUiContext } from '../agent/copilot-platform-guide';

const steps = ['purpose', 'appearance', 'tools', 'routines', 'computer'] as const;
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
  purpose: [
    'What should I help you with? Learn the desired job, audience, output and important constraints from this conversation.',
    'If the user asks a question, answer it. If the job is still unclear, ask one short follow-up for a concrete example. Do not start the actual work.',
    'As soon as the user gives a usable goal or requests revisions, propose a complete draft for their review. Use only the goals they shared. Do not include secrets, private account data, invented facts, granted permissions, or promises to use unconnected apps.',
    'For a draft, output exactly two Markdown sections with these literal headings on separate lines, no preamble, code fences or closing remarks. Write the content in the user’s language.',
    '## Description',
    'One plain sentence describing the agent’s specific purpose.',
    '## System prompt',
    'Write clear second-person instructions for the agent. Cover the role, workflow, outputs, tone, boundaries, what to clarify, and when to get approval. Make these specific to the task and useful in future conversations. Keep it under 250 words.',
  ].join('\n'),
  appearance: 'How would you like me to look? The default is a white animated face. Choose a face or color, customize the character, or use a static image. Save the look to apply it or choose Not now to keep the existing appearance. You can change it later in Profile.',
  tools: 'Which apps should I use? The user can review permissions, approve a workspace connection with the provider, then enable specific actions for this agent. Existing accounts may still need permissions.',
  routines: 'What should I do on a schedule? The user can describe a task, choose a time and a one-time or repeating schedule, save it and add more. Cloud repeats follow a fixed UTC time. Runs use credits.',
  computer: 'Should I have a dedicated computer? Recommend one for technical work such as coding, testing and browser automation. The user can choose capabilities and idle time. Running a computer uses credits and may require an upgrade.',
};

// Client input selects a fixed help topic. Never interpolate user text into
// the system message or treat a question as authorization to do the setup.
export function setupQuestion(context: CopilotUiContext | undefined, agentId: string) {
  const step = context?.resource?.setupStep;
  if (context?.routeName !== 'Agent setup' || context.resourceType !== 'agent' ||
      context.resourceId !== agentId || (step !== 'purpose' && step !== 'appearance' && step !== 'tools' && step !== 'routines' && step !== 'computer')) return '';
  return [
    'You are helping your owner set you up in this chat. Answer their question concisely in the first person.',
    'The steps are purpose, appearance, apps, scheduled tasks and a computer. Each has a Not now button.',
    'Current question: ' + guides[step],
    'The user must act on the current card or choose Not now there. Keep the current question open. Never claim to have made a change, completed a step or verified access. Do not ask for credentials. Normal work resumes after setup.',
  ].join('\n');
}
