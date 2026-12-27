import { toCsv } from './app-usage.service';
import { DeveloperController, ProjectPeopleController } from './app-usage.controller';

describe('DeveloperController', () => {
  const billing = { overview: jest.fn(async (id: string) => id) };
  const usage = { report: jest.fn(async (owner: object) => owner) };
  const controller = new DeveloperController(usage as never, billing as never, {} as never);
  const as = (principal: object | undefined, headers = {}) =>
    ({ principal, headers }) as never;

  it('answers the signed-in owner, and our web app for the person it names', async () => {
    const user = { principalId: 'usr_1', principalType: 'user' };
    const app = { principalId: 'commons-app', principalType: 'service' };
    expect(await controller.balance(as(user))).toEqual({ data: 'usr_1' });
    // A person cannot name somebody else.
    expect(await controller.balance(as(user, { 'x-owner-id': 'usr_2' }))).toEqual({ data: 'usr_1' });
    expect(await controller.balance(as(app, { 'x-owner-id': 'usr_2' }))).toEqual({ data: 'usr_2' });
  });

  it('refuses app keys, agents, bare services and strangers', async () => {
    for (const request of [
      as({ principalId: 'usr_1', principalType: 'user', projectId: 'proj_1' }),
      as({ principalId: 'agent_1', principalType: 'agent' }),
      as({ principalId: 'commons-app', principalType: 'service' }),
      as({ principalId: 'usr_1', principalType: 'service', projectId: 'proj_1' }, { 'x-owner-id': 'usr_2' }),
      as(undefined),
      as(undefined, { 'x-owner-id': 'usr_2' }),
    ])
      await expect(controller.balance(request)).rejects.toThrow('Sign in as the account owner');
  });

  it('always limits an app to what the owner pays for', async () => {
    const limits = { ...usage, limits: jest.fn() };
    const own = new DeveloperController(limits as never, billing as never, {} as never);
    await own.one(as({ principalId: 'usr_1', principalType: 'user' }), 'proj_9');
    expect(limits.report).toHaveBeenLastCalledWith({ projectId: 'proj_9', principalId: 'usr_1' }, {});
    await expect(own.one(as({ principalId: 'usr_1', principalType: 'user' }), "x' or 1=1")).rejects.toThrow('Unknown project');
  });
});

describe('ProjectPeopleController', () => {
  const people = { list: jest.fn(async () => []), person: jest.fn(), give: jest.fn(), forget: jest.fn() };
  const controller = new ProjectPeopleController(people as never);
  const key = (...scopes: string[]) =>
    ({ principal: { principalId: 'usr_1', principalType: 'service', authMethod: 'gateway', workspaceId: 'ws_1', projectId: 'proj_1', scopes } }) as never;

  it('needs its own permission to read or change what people have', async () => {
    for (const request of [key(), key('models:invoke'), key('usage:read')]) {
      await expect(controller.list(request)).rejects.toThrow();
      await expect(controller.one(request, 'u_1')).rejects.toThrow();
      await expect(controller.give(request, 'u_1', { credits: 5 })).rejects.toThrow();
      await expect(controller.forget(request, 'u_1')).rejects.toThrow();
    }
    for (const call of Object.values(people)) expect(call).not.toHaveBeenCalled();
    expect(await controller.list(key('people:credits'), 'u_')).toEqual({ data: [] });
    expect(people.list).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'proj_1' }), { search: 'u_', after: undefined });
  });
});

it('never lets a spreadsheet run a value', () => {
  expect(toCsv([{ day: '2026-12-01', model: '=1+1', calls: 2 }]).split('\n')[1]).toBe("2026-12-01,,,'=1+1,,2,,,,,,");
});
