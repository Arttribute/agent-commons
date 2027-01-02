import { CodeProjectService } from './code-project.service';

describe('private canvas code edits', () => {
  const project = { projectId: 'code', agentId: 'creator', ownerUserId: 'owner', libraryItemId: 'file' };
  const db = { query: {
    codeProject: { findFirst: jest.fn().mockResolvedValue(project) },
    codeProjectFile: { findMany: jest.fn().mockResolvedValue([]) },
    codeProjectDeployment: { findMany: jest.fn().mockResolvedValue([]) },
  } };
  const service = new CodeProjectService(db as any, {} as any, {} as any, {} as any, {} as any, {} as any);
  it('checks the viewed source without uploading screenshots or verifying a deployment', async () => {
    const storage = { put: jest.fn() };
    const verifier = { verify: jest.fn().mockResolvedValue({
      passed: true, screenshots: [Buffer.from('draft')], url: 'https://draft.invalid/',
    }) };
    const builder = { buildInlinePreview: jest.fn().mockResolvedValue({ html: '<main/>', warnings: [] }) };
    const drafts = new CodeProjectService(db as any, builder as any, storage as any, verifier as any, {} as any, {} as any);
    const args = { agentId: 'helper', projectId: 'code' };
    await expect(drafts.verify(args, { ownerId: 'other', itemId: 'file' })).rejects.toThrow('Code project not found');
    await expect(drafts.verify(args)).rejects.toThrow('Code project not found');
    expect(builder.buildInlinePreview).not.toHaveBeenCalled();
    await expect(drafts.verify(args, { ownerId: 'owner', itemId: 'file' })).resolves.toEqual({
      target: 'private-preview', warnings: [], passed: true, checkId: expect.any(String),
    });
    expect(verifier.verify).toHaveBeenCalledWith({ privateHtml: '<main/>' }, undefined, undefined, undefined, undefined);
    expect(storage.put).not.toHaveBeenCalled();
    await expect(drafts.verify({ projectId: 'code', agentId: 'creator' })).resolves.toEqual({
      target: 'private-preview', warnings: [], passed: true, checkId: expect.any(String),
    });
    expect(verifier.verify).toHaveBeenCalledTimes(2);
    expect(storage.put).not.toHaveBeenCalled();
    db.query.codeProject.findFirst.mockResolvedValueOnce({ ...project, latestDeploymentId: 'published' });
    const published = new CodeProjectService({ query: {
      ...db.query, codeProjectDeployment: { findFirst: jest.fn().mockResolvedValue(null) },
    } } as any, builder as any, storage as any, verifier as any, {} as any, {} as any);
    await expect(published.verify({ projectId: 'code', agentId: 'creator' })).rejects.toThrow('The latest deployment is not ready');
    expect(verifier.verify).toHaveBeenCalledTimes(2);
  });
  it('only shares draft source for the exact owned item and keeps publishing locked to the original agent', async () => {
    await expect(service.get('creator', 'code')).resolves.toMatchObject(project);
    await expect(service.get('helper', 'code')).rejects.toThrow('Code project not found');
    await expect(service.get('helper', 'code', { ownerId: 'owner', itemId: 'file' })).resolves.toMatchObject(project);
    await expect(service.get('helper', 'code', { ownerId: 'other', itemId: 'file' })).rejects.toThrow('Code project not found');
    await expect(service.writeFiles({ agentId: 'helper', projectId: 'code', files: [] },
      { ownerId: 'owner', itemId: 'different' })).rejects.toThrow('Code project not found');
    await expect(service.writeFiles({ agentId: 'helper', projectId: 'code', files: [], replace: true },
      { ownerId: 'owner', itemId: 'file' })).rejects.toThrow('Only submit the changed files');
    await expect(service.publish({ agentId: 'helper', projectId: 'code' })).rejects.toThrow('Code project not found');
  });
});

describe('linked page asset revocation', () => {
  function setup(page: unknown) {
    const storage = {
      get: jest
        .fn()
        .mockResolvedValue({
          bytes: Buffer.from('content'),
          contentType: 'text/html',
          cacheControl: 'public, max-age=31536000',
        }),
    };
    const db = {
      query: {
        codeProject: {
          findFirst: jest
            .fn()
            .mockResolvedValue({
              projectId: 'source',
              latestDeploymentId: 'version',
            }),
        },
        codeProjectDeployment: {
          findFirst: jest.fn().mockResolvedValue({ storagePrefix: 'prefix' }),
        },
      },
      select: jest.fn(() => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({ limit: async () => (page ? [page] : []) }),
          }),
        }),
      })),
    };
    const service = new CodeProjectService(
      db as any,
      {} as any,
      storage as any,
      {} as any,
      {} as any,
      {} as any,
    );
    return { service, storage };
  }
  it.each([
    { assetsEnabled: false },
    { assetsEnabled: true, deletedAt: new Date() },
    { assetsEnabled: true, parentDeletedAt: new Date() },
  ])('does not serve assets for a revoked or deleted page', async (page) => {
    const { service, storage } = setup(page);
    await expect(service.publicAsset('slug')).rejects.toThrow();
    expect(storage.get).not.toHaveBeenCalled();
  });
  it('avoids caching linked assets and leaves standalone preview caching intact', async () => {
    expect(
      (await setup({ assetsEnabled: true }).service.publicAsset('slug'))
        .cacheControl,
    ).toBe('no-store');
    expect((await setup(null).service.publicAsset('slug')).cacheControl).toBe(
      'public, max-age=31536000',
    );
  });
  it('lets only the visitor browser keep files of a pinned deployment', async () => {
    const { service, storage } = setup({ assetsEnabled: true });
    storage.get.mockResolvedValue({
      bytes: Buffer.from('image'),
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    expect(
      (await service.publicAsset('slug', 'assets/hero.webp', 'version'))
        .cacheControl,
    ).toBe('private, max-age=31536000, immutable');
    // The latest alias moves on every publish, so it is never cached.
    expect(
      (await service.publicAsset('slug', 'assets/hero.webp')).cacheControl,
    ).toBe('no-store');
  });
  it('never caches page HTML, even inside a pinned deployment', async () => {
    expect(
      (
        await setup({ assetsEnabled: true }).service.publicAsset(
          'slug',
          undefined,
          'version',
        )
      ).cacheControl,
    ).toBe('no-store');
  });
});

describe('CodeProjectService verification persistence', () => {
  it('stores a failed verification and disables pinned active plugins atomically', async () => {
    const deployment = {
      deploymentId: 'deployment-1',
      projectId: 'project-1',
    } as any;
    const verification = {
      schemaVersion: 2,
      passed: false,
      verifiedSurfaces: [{ type: 'page' }],
      verifiedCapabilities: [],
    };
    const setValues: any[] = [];
    const deploymentRowLock = jest.fn().mockResolvedValue([deployment]);
    const deploymentLimit = jest
      .fn()
      .mockReturnValue({ for: deploymentRowLock });
    const deploymentWhere = jest
      .fn()
      .mockReturnValue({ limit: deploymentLimit });
    const deploymentFrom = jest
      .fn()
      .mockReturnValue({ where: deploymentWhere });
    const pluginRowLock = jest.fn().mockResolvedValue([
      {
        pluginId: 'plugin-1',
        manifest: { schemaVersion: '2', surfaces: [{ type: 'page' }] },
      },
    ]);
    const pluginWhere = jest.fn().mockReturnValue({ for: pluginRowLock });
    const pluginFrom = jest.fn().mockReturnValue({ where: pluginWhere });
    const select = jest
      .fn()
      .mockReturnValueOnce({ from: deploymentFrom })
      .mockReturnValueOnce({ from: pluginFrom });
    const update = jest.fn().mockImplementation(() => ({
      set: jest.fn((value) => {
        setValues.push(value);
        return { where: jest.fn().mockResolvedValue([]) };
      }),
    }));
    const tx = { select, update };
    const transaction = jest.fn((callback) => callback(tx));
    const service = new CodeProjectService(
      { transaction } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await (service as any).persistVerification(deployment, verification);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(deploymentRowLock).toHaveBeenCalledWith('update');
    expect(pluginRowLock).toHaveBeenCalledWith('update');
    expect(setValues).toEqual([
      { verification },
      expect.objectContaining({ status: 'disabled' }),
    ]);
    expect(select).toHaveBeenCalledTimes(2);
  });
});
