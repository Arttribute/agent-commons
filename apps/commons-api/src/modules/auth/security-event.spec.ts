import { EventEmitter } from 'node:events';
import { ForbiddenException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { requiresAuth } from './auth-policy';
import { monitorAccess } from './security-event';

describe('deployed authentication policy', () => {
  for (const flag of ['OWNER_AUTH_REQUIRED', 'API_AUTH_REQUIRED'] as const) {
    it('only allows a local opt-out for ' + flag, () => {
      expect(requiresAuth(flag, {})).toBe(true);
      const local = { [flag]: 'false', NODE_ENV: 'development' };
      expect(requiresAuth(flag, local)).toBe(false);
      for (const vars of [
        { NODE_ENV: 'production' },
        { APP_ENV: 'production' },
        { APP_ENV: 'staging' },
        { ECS_CONTAINER_METADATA_URI_V4: 'ecs' },
      ])
        expect(requiresAuth(flag, { ...local, ...vars })).toBe(true);
    });
  }

  it('binds key listings to both identity and principal type while preserving delegated admins', async () => {
    const list = jest.fn().mockResolvedValue([]);
    const api = new AuthController({ list } as never);
    const user = { principal: { principalId: 'A', principalType: 'user' } };
    await expect(api.list('A', 'agent', user)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(api.list('B', 'user', user)).rejects.toThrow(
      ForbiddenException,
    );
    expect(list).not.toHaveBeenCalled();
    await api.list('A', 'user', user);
    await api.list('B', 'agent', {
      principal: {
        principalId: 'admin',
        principalType: 'service',
        scopes: ['platform:admin'],
      },
    });
    expect(list.mock.calls).toEqual([
      ['A', 'user'],
      ['B', 'agent'],
    ]);
  });
});

function observe(
  method = 'POST',
  controller = 'ExampleController',
  isPublic = false,
) {
  const req = {
    method,
    principal: undefined as unknown,
    url: '/?code=private-code',
    headers: { authorization: 'private-auth' },
    body: { prompt: 'private-prompt' },
  };
  const res = Object.assign(new EventEmitter(), {
    setHeader: jest.fn(),
    statusCode: 200,
    writableFinished: true,
  });
  const lines: string[] = [];
  monitorAccess(
    req as never,
    res as never,
    controller,
    'handle',
    isPublic,
    (line) => lines.push(line),
  );
  return { req, res, lines };
}

describe('API security events', () => {
  it.each([
    [401, 'access_denied'],
    [403, 'access_denied'],
    [429, 'rate_limited'],
    [503, 'service_error'],
  ])(
    'records %i without reading caller-controlled data',
    (code, securityEvent) => {
      const { res, lines } = observe('GET');
      res.statusCode = code;
      res.emit('close');
      expect(JSON.parse(lines[0])).toMatchObject({
        securityEvent,
        status: code,
        service: 'api',
        outcome: 'failed',
      });
      expect(lines[0]).not.toContain('private-');
    },
  );

  it('uses the authenticated principal at completion and writes once, without raw identifiers', () => {
    const { req, res, lines } = observe();
    req.principal = {
      principalId: 'private-user',
      principalType: 'user',
      requestId: 'private-request',
      authMethod: 'gateway',
      workspaceId: 'private-workspace',
      projectId: 'private-project',
    };
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'private, no-store',
    );
    expect(lines).toHaveLength(0);
    res.emit('finish');
    res.emit('close');
    res.emit('close');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      securityEvent: 'write_request',
      operation: 'ExampleController.handle',
      outcome: 'completed',
      actorRef: expect.stringMatching(/^[a-f0-9]{32}$/),
      authMethod: 'gateway',
    });
    expect(lines[0]).not.toContain('private-');
  });

  it('does not count a disconnected stream as a completed action', () => {
    const { res, lines } = observe();
    res.writableFinished = false;
    res.emit('close');
    expect(JSON.parse(lines[0])).toMatchObject({
      status: null,
      outcome: 'disconnected',
    });
  });

  it('distinguishes privileged reads and avoids changing public assets', () => {
    const ordinary = observe('GET');
    const sensitive = observe('GET', 'OAuthController');
    const admin = observe('GET');
    admin.req.principal = { authMethod: 'management_key' };
    const asset = observe('GET', 'AssetController', true);
    for (const item of [ordinary, sensitive, admin, asset])
      item.res.emit('close');
    expect(ordinary.lines).toHaveLength(0);
    expect(asset.res.setHeader).not.toHaveBeenCalled();
    expect(asset.lines).toHaveLength(0);
    expect(JSON.parse(sensitive.lines[0]).securityEvent).toBe(
      'sensitive_access',
    );
    expect(JSON.parse(admin.lines[0]).securityEvent).toBe('management_access');
  });
});
