import { CanvasController } from './canvas.controller';
import type { Request } from 'express';
import { ForbiddenException } from '@nestjs/common';

describe('Studio manual saves', () => {
  const files = {
    createTextFile: jest.fn(async () => ({ fileId: 'saved' })),
  };
  const controller = new CanvasController(
    {} as never, {} as never, {} as never, files as never,
  );
  const body = {
    ownerId: 'other',
    design: { kind: 'cad', name: 'Plate', entities: [] },
  };
  const web = {
    principalType: 'service',
    principalId: 'web-app',
    scopes: ['agents:write'],
    workspaceId: 'workspace',
  };
  function request(principal: unknown, owner?: string) {
    return { principal, headers: { 'x-owner-id': owner } } as unknown as Request;
  }
  beforeEach(() => files.createTextFile.mockClear());

  it('binds saves to the signed-in owner delegated by the web app', async () => {
    await controller.saveDesign(request(web, 'owner'), body);
    expect(files.createTextFile).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'owner', workspaceId: 'workspace' }),
    );
  });

  it('ignores delegation from an individual account', async () => {
    const user = { principalType: 'user', principalId: 'actual' };
    await controller.saveDesign(request(user, 'other'), body);
    expect(files.createTextFile).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'actual' }),
    );
  });

  it.each([
    [web, undefined],
    [web, 'web-app'],
    [{ ...web, projectId: 'project' }, 'owner'],
    [{ ...web, scopes: ['agents:read'] }, 'owner'],
    [{ ...web, principalType: 'agent' }, 'owner'],
    [undefined, 'owner'],
  ])('rejects a missing or invalid owner (%#)', (actor, owner) => {
    expect(() => controller.saveDesign(request(actor, owner as string), body))
      .toThrow(ForbiddenException);
    expect(files.createTextFile).not.toHaveBeenCalled();
  });
});
