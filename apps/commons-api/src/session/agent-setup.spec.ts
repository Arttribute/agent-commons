import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { SessionController } from './session.controller';
import { SessionService } from './session.service';
import { recordSetupReply, setupQuestion, setupSelections } from './agent-setup';

const purpose = { step: 'purpose', answer: 'Use these instructions.', after: 2 };
const appearance = { step: 'appearance', answer: 'Not now', after: 2 };
const tools = { step: 'tools', answer: 'Use Gmail', after: 2 };
const routines = { step: 'routines', answer: 'Not now', after: 2 };
const computer = { step: 'computer', answer: 'Not now', after: 4 };

it('requires an explicit, ordered answer at every stage, including Not now', () => {
  expect(() => recordSetupReply([], tools)).toThrow(ConflictException);
  const goal = recordSetupReply([], purpose);
  expect(() => recordSetupReply(goal, tools)).toThrow(ConflictException);
  const first = recordSetupReply(recordSetupReply(goal, appearance), tools);
  expect(recordSetupReply(first, tools)).toEqual(first);
  expect(() => recordSetupReply(first, computer)).toThrow(ConflictException);
  expect(() => recordSetupReply(first, { ...routines, after: 1 })).toThrow(ConflictException);
  expect(() => recordSetupReply(first, { ...routines, answer: '' })).toThrow(BadRequestException);
  expect(() => recordSetupReply(null, tools)).toThrow(BadRequestException);
  const done = recordSetupReply(recordSetupReply(first, routines), computer);
  expect(done).toEqual([purpose, appearance, tools, routines, computer]);
  expect(recordSetupReply(done, { ...routines, answer: 'One routine' })[4]).toEqual(computer);
});

it('uses fixed setup help only for the matching agent and step', () => {
  const context = { routeName: 'Agent setup', resourceType: 'agent' as const, resourceId: 'a', resource: { setupStep: 'computer', notes: 'untrusted text' } };
  expect(setupQuestion(context, 'a')).toContain('technical work');
  expect(setupQuestion(context, 'a')).not.toContain('untrusted');
  expect(setupQuestion(context, 'b')).toBe('');
  expect(setupQuestion({ ...context, resource: { setupStep: 'constructor' } }, 'a')).toBe('');
  expect(setupQuestion(undefined, 'a')).toBe('');
  const guide = setupQuestion({ ...context, resource: { setupStep: 'purpose' } }, 'a');
  expect(guide).toContain('## Description');
  expect(guide).toContain('## System prompt');
  expect(guide).toContain('follow-up');
  for (const setupStep of ['purpose', 'appearance', 'tools', 'routines', 'computer']) {
    expect(setupQuestion({ ...context, resource: { setupStep } }, 'a')).toContain('Not now');
  }
});

it('only offers final review for a guided setup and records approval once', () => {
  const previous = [purpose, appearance, tools, routines];
  const review = { step: 'review', answer: 'Accept and continue', after: 6 };
  expect(() => recordSetupReply(previous, review)).toThrow(ConflictException);
  expect(() => recordSetupReply([...previous, computer], review)).toThrow(ConflictException);
  expect(() => recordSetupReply([], { ...purpose, review: true })).toThrow(BadRequestException);
  const pending = recordSetupReply(previous, { ...computer, review: true });
  expect(() => recordSetupReply(pending, { ...review, after: 1 })).toThrow(ConflictException);
  const done = recordSetupReply(pending, review);
  expect(recordSetupReply(done, review)).toEqual(done);
  expect(recordSetupReply(done, { ...routines, answer: 'Updated' })[5]).toEqual(review);
});

it('personalizes guided steps without trusting free text as system instructions', () => {
  const context = { routeName: 'Agent setup', resourceType: 'agent' as const, resourceId: 'a', timeZone: 'Africa/Nairobi' };
  const guide = (setupStep: string) => setupQuestion({ ...context,
    resource: { setupStep, setupStyle: 'guided', injected: 'secret content' } }, 'a');
  expect(guide('purpose')).toContain('commons-setup');
  expect(guide('purpose')).toContain('ordered app names');
  expect(guide('routines')).toContain('very first answer');
  expect(guide('routines')).toContain('Africa/Nairobi');
  expect(guide('appearance')).toContain('ElevenLabs');
  expect(guide('review')).toContain('every answer');
  expect(guide('review')).not.toContain('secret content');
  expect(guide('constructor')).toEqual('');
  const task = { title: 'Triage mail', description: 'Flag urgent requests', status: 'pending', cronExpression: '0 6 * * *' };
  const saved = setupSelections([purpose, appearance, tools], [task, { ...task, title: 'Old', status: 'cancelled' }]);
  expect(saved).toContain('Use Gmail');
  expect(saved).toContain('Flag urgent requests');
  expect(saved).not.toContain('Old');
  expect(setupSelections(null, [task])).toBeUndefined();
});

it('starts one setup transcript on request and uses the delegated identity to answer', async () => {
  const sessions = { createSession: jest.fn(), answerSetup: jest.fn().mockResolvedValue([purpose]) };
  const controller = new SessionController(sessions as any, {} as any, {} as any);
  const req = { principal: { principalType: 'service' }, headers: { 'x-initiator': 'ada' } } as any;
  await controller.createSession({ agentId: 'a', agentSetup: true }, req);
  await controller.createSession({ agentId: 'a' }, req);
  expect(sessions.createSession.mock.calls[0][0].value.query.metadata.agentSetup).toEqual([]);
  expect(sessions.createSession.mock.calls[1][0].value.query).toBeUndefined();
  await controller.renameSession('one', { setupReply: purpose, initiator: 'bob' }, req);
  expect(sessions.answerSetup).toHaveBeenCalledWith('one', 'ada', purpose);
  await expect(controller.renameSession('one', { setupReply: purpose }, { headers: {} } as any)).rejects.toThrow(NotFoundException);
});

it('preserves other session metadata and detects conflicting edits', async () => {
  const query = { text: '', timestamp: 'now', metadata: { agentSetup: [], other: 1 } };
  const findFirst = jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ query });
  const returning = jest.fn().mockResolvedValueOnce([]).mockResolvedValue([{ sessionId: 'one' }]);
  const set = jest.fn(() => ({ where: jest.fn(() => ({ returning })) }));
  const service = new SessionService({ query: { session: { findFirst } }, update: () => ({ set }) } as any, {} as any);
  await expect(service.answerSetup('one', 'other', purpose)).rejects.toThrow(NotFoundException);
  expect(set).not.toHaveBeenCalled();
  await expect(service.answerSetup('one', 'ada', purpose)).rejects.toThrow(ConflictException);
  await expect(service.answerSetup('one', 'ada', purpose)).resolves.toEqual([purpose]);
  expect(set).toHaveBeenCalledWith(expect.objectContaining({ query: { ...query, metadata: { other: 1, agentSetup: [purpose] } } }));
});
