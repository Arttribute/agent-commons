import { z } from 'zod';
import type { CallTurn } from './call-supervisor';

const uuid = z.string().uuid();
// Page hints are data only. IDs are checked again by the session, file,
// knowledge, connector and canvas services on every run.
export const actionRequest = z
  .object({
    task: z.string().min(1).max(128),
    draftId: uuid.optional(),
    workspaceId: z.string().max(150).optional(),
    cameraFrame: z.string().max(240000).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/).optional(),
    uiContext: z
      .object({
        screenActions: z.boolean().optional(),
        pathname: z.string().max(500).optional(),
        routeName: z.string().max(150).optional(),
        pageTitle: z.string().max(500).optional(),
        activeLibraryItemId: uuid.optional(),
        resourceId: z.string().max(150).optional(),
        resourceType: z
          .enum(['agent', 'task', 'skill', 'tool', 'canvas', 'workflow'])
          .optional(),
        canvasRevisionId: uuid.nullish(),
        annotationIds: z.array(uuid).max(20).optional(),
        canvasViewer: z.record(z.string(), z.unknown()).nullish(),
        locale: z.string().max(60).optional(),
        timeZone: z.string().max(128).optional(),
      })
      .default({}),
    knowledgeMode: z.enum(['off', 'auto', 'selected']).optional(),
    knowledgeSpaceIds: z.array(uuid).max(50).optional(),
    computer: z.boolean().optional(),
  })
  .strict();

export type Pending = {
  task: string;
  expires: number;
  turns: CallTurn[];
  running?: boolean;
};
export type VoiceAnswer = {
  sessionId?: string;
  task: string;
  after: number;
  text: string;
  at: number;
  toolCalls?: Array<{ name: string; result?: any; status?: string }>;
  decision?: { id: string; accept: boolean };
};

export function pendingRequest(task: string, turns: CallTurn[]): Pending {
  const last = turns.findLastIndex((t) => t.who === 'user');
  if (last < 0 || turns[last].stopped?.length || !turns[last].text.trim())
    throw new Error('Missing speech');
  return {
    task,
    expires: Date.now() + 15000,
    turns: turns
      .slice(0, last + 1)
      .filter((t) => !t.stopped?.length && t.text.trim())
      .slice(-32)
      .map((t) => ({ ...t, text: t.text.slice(0, 4000) })),
  };
}

// A model, tool result, generic "yes" or a replayed caption cannot authorize
// anything. Match one fresh explicit instruction to one displayed draft.
export function scheduleDecision(
  current: CallTurn,
  previous?: VoiceAnswer,
  visible?: string,
  now = Date.now(),
) {
  if (
    !visible ||
    !previous ||
    current.who !== 'user' ||
    current.stopped?.length ||
    current.from <= previous.after ||
    now - previous.at > 60000
  )
    return;
  const matches = previous.toolCalls?.filter(
    (t) =>
      t.name === 'showInChat' &&
      t.status === 'success' &&
      t.result?.chatControl?.view === 'schedule',
  );
  if (
    matches?.length !== 1 ||
    matches[0].result.chatControl.draft?.id !== visible
  )
    return;
  const phrase = current.text
    .trim()
    .toLowerCase()
    .replace(/[.,!]+$/g, '');
  if (/^(?:yes,? )?(?:confirm (?:the )?schedule|schedule it)$/.test(phrase))
    return { id: visible, accept: true };
  if (/^(?:no,? )?(?:cancel|reject) (?:the )?schedule$/.test(phrase))
    return { id: visible, accept: false };
}

// Retain the normal tool metadata for cards, never send it to the speech
// provider. Preserve a result even if the user interrupts its spoken version.
export function withAnswers(turns: CallTurn[], answers: VoiceAnswer[] = []) {
  const result: (CallTurn & { answer?: VoiceAnswer })[] = turns.map((t) => ({
    ...t,
  }));
  for (const answer of answers) {
    if (!answer.toolCalls?.length) continue;
    const user = result.findLastIndex(
      (t) => t.who === 'user' && t.from <= answer.after,
    );
    let index = user + 1;
    while (result[index]?.who === 'agent' && !result[index].stopped?.length)
      index++;
    const last = result[index - 1];
    if (last?.who === 'agent' && !last.answer) last.answer = answer;
    else
      result.splice(index, 0, {
        who: 'agent',
        text: answer.text,
        from: answer.after,
        to: answer.after,
        answer,
      });
  }
  return result;
}
