import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { SessionController } from './session.controller';
import { SessionService } from './session.service';
import { recordSetupReply, setupQuestion } from './agent-setup';

const tools = { step: 'tools', answer: 'Use Gmail', after: 2 };
const routines = { step: 'routines', answer: 'Not now', after: 2 };
const computer = { step: 'computer', answer: 'Not now', after: 4 };

it('requires an explicit, ordered answer at every stage, including Not now', () => {
  const first = recordSetupReply([], tools);
  expect(recordSetupReply(first, tools)).toEqual(first);
  expect(() => recordSetupReply(first, computer)).toThrow(ConflictException);
  expect(() => recordSetupReply(first, { ...routines, after: 1 })).toThrow(ConflictException);
  expect(() => recordSetupReply(first, { ...routines, answer: '' })).toThrow(BadRequestException);
  expect(() => recordSetupReply(null, tools)).toThrow(BadRequestException);
  const done = recordSetupReply(recordSetupReply(first, routines), computer);
  expect(done).toEqual([tools, routines, computer]);
  expect(recordSetupReply(done, { ...routines, answer: 'One routine' })[2]).toEqual(computer);
});

it('uses fixed setup help only for the matching agent and step', () => {
  const context = { routeName: 'Agent setup', resourceType: 'agent' as const, resourceId: 'a', resource: { setupStep: 'computer', notes: 'untrusted text' } };
  expect(setupQuestion(context, 'a')).toContain('technical work');
  expect(setupQuestion(context, 'a')).not.toContain('untrusted');
  expect(setupQuestion(context, 'b')).toBe('');
  expect(setupQuestion({ ...context, resource: { setupStep: 'constructor' } }, 'a')).toBe('');
  expect(setupQuestion(undefined, 'a')).toBe('');
  for (const setupStep of ['tools', 'routines', 'computer']) {
    expect(setupQuestion({ ...context, resource: { setupStep } }, 'a')).toContain('Not now');
  }
});

it('starts one setup transcript on request and uses the delegated identity to answer', async () => {
  const sessions = { createSession: jest.fn(), answerSetup: jest.fn().mockResolvedValue([tools]) };
  const controller = new SessionController(sessions as any, {} as any, {} as any);
  const req = { principal: { principalType: 'service' }, headers: { 'x-initiator': 'ada' } } as any;
  await controller.createSession({ agentId: 'a', agentSetup: true }, req);
  await controller.createSession({ agentId: 'a' }, req);
  expect(sessions.createSession.mock.calls[0][0].value.query.metadata.agentSetup).toEqual([]);
  expect(sessions.createSession.mock.calls[1][0].value.query).toBeUndefined();
  await controller.renameSession('one', { setupReply: tools, initiator: 'bob' }, req);
  expect(sessions.answerSetup).toHaveBeenCalledWith('one', 'ada', tools);
  await expect(controller.renameSession('one', { setupReply: tools }, { headers: {} } as any)).rejects.toThrow(NotFoundException);
});

it('preserves other session metadata and detects conflicting edits', async () => {
  const query = { text: '', timestamp: 'now', metadata: { agentSetup: [], other: 1 } };
  const findFirst = jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ query });
  const returning = jest.fn().mockResolvedValueOnce([]).mockResolvedValue([{ sessionId: 'one' }]);
  const set = jest.fn(() => ({ where: jest.fn(() => ({ returning })) }));
  const service = new SessionService({ query: { session: { findFirst } }, update: () => ({ set }) } as any, {} as any);
  await expect(service.answerSetup('one', 'other', tools)).rejects.toThrow(NotFoundException);
  expect(set).not.toHaveBeenCalled();
  await expect(service.answerSetup('one', 'ada', tools)).rejects.toThrow(ConflictException);
  await expect(service.answerSetup('one', 'ada', tools)).resolves.toEqual([tools]);
  expect(set).toHaveBeenCalledWith(expect.objectContaining({ query: { ...query, metadata: { other: 1, agentSetup: [tools] } } }));
});
