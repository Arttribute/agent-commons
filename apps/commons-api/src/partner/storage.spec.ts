import { computerWindow, meteredProject } from '../credit/project-billing';
import {
  StorageController,
  storagePrefix,
  mediaType,
} from './storage.controller';
import {
  ProjectBillingInterceptor,
  attributed,
} from '../credit/project-billing';
import { ProjectHomeGuard } from './project-home.guard';
import { StatementController, period } from './statement.controller';
import { firstValueFrom, defer } from 'rxjs';
import { Readable } from 'node:stream';

const id = 'abc12345-a0aa-4222-8bcc-000000000001';
const principal = {
  authMethod: 'gateway',
  workspaceId: 'w',
  projectId: 'p',
  principalId: 'owner',
  scopes: ['storage:read', 'storage:write', 'storage:delete'],
};
const req = { principal } as any;
const picture = Buffer.from(
  '89504e470d0a1a0a0000000d494844520000000100000001',
  'hex',
);
const file = { buffer: picture, mimetype: 'image/png' } as any;
const res = { setHeader: jest.fn() } as any;

describe('private developer storage', () => {
  const original = process.env.AGENT_FILES_S3_BUCKET;
  beforeEach(() => {
    process.env.AGENT_FILES_S3_BUCKET = 'test-bucket';
  });
  afterEach(() => {
    if (original === undefined) delete process.env.AGENT_FILES_S3_BUCKET;
    else process.env.AGENT_FILES_S3_BUCKET = original;
  });
  // The SQL behind these totals is tested in capacity.integration.spec.ts.
  function setup(kept: { bytes: number; objects: number } | null = null) {
    let now = kept;
    const totals = {
      read: async () => now,
      set: async (_: any, bytes: number, objects: number) => {
        now = { bytes, objects };
      },
      claim: async (_: any, bytes: number, most: any) => {
        if (!now || now.bytes + bytes > most.bytes || now.objects >= most.objects)
          return false;
        now = { bytes: now.bytes + bytes, objects: now.objects + 1 };
        return true;
      },
      release: async (_: any, bytes: number) => {
        if (now) now = { bytes: now.bytes - bytes, objects: now.objects - 1 };
      },
    };
    const payer = jest.fn();
    const transferred = jest.fn();
    const storage = new StorageController(
      {} as any,
      { payer } as any,
      { transferred } as any,
    );
    const send = jest.fn();
    Object.assign(storage, { s3: { send }, totals });
    return { storage, send, payer, transferred, total: () => now };
  }
  it('finds the files of a project that has moved where they were first put', async () => {
    const before = storagePrefix({ principal: { ...principal } } as any, 'read');
    const moved = { principal: { ...principal, workspaceId: 'team', principalId: 'team' } } as any;
    expect(storagePrefix(moved, 'read')).not.toBe(before);
    const guard = (rows: unknown[]) =>
      new ProjectHomeGuard({ execute: async () => rows } as any).canActivate({
        switchToHttp: () => ({ getRequest: () => moved }),
      } as any);
    expect(await guard([])).toBe(true);
    expect(moved.principal.filesWorkspaceId).toBeUndefined();
    await guard([{ id: 'w' }]);
    expect(storagePrefix(moved, 'read')).toBe(before);
    expect(() => storagePrefix({ principal: { ...moved.principal, scopes: [] } } as any, 'read')).toThrow();
  });
  it('derives each private prefix from both gateway claims and enforces scope before reading bytes', async () => {
    const { storage, send } = setup();
    const prefix = storagePrefix(req, 'read');
    for (const changed of [
      { projectId: 'another' },
      { workspaceId: 'another' },
    ])
      expect(
        storagePrefix(
          { principal: { ...principal, ...changed } } as any,
          'read',
        ),
      ).not.toBe(prefix);
    for (const changed of [
      { projectId: '' },
      { scopes: ['storage:write'] },
      { authMethod: 'identity_token' },
    ])
      await expect(
        storage.download(
          { principal: { ...principal, ...changed } } as any,
          id,
          res,
        ),
      ).rejects.toThrow();
    await expect(storage.remove(req, '../other')).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
  it('uses create-only encrypted writes, allows identical retries and returns only public inventory fields', async () => {
    const { storage, send, total } = setup();
    // The first file counts what is already there. Later ones do not.
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({});
    const { data } = await storage.put(req, id, file);
    const write = send.mock.calls[1][0].input;
    expect(write).toMatchObject({
      ServerSideEncryption: 'AES256',
      IfNoneMatch: '*',
      Key: storagePrefix(req, 'write') + id,
      Metadata: { sha256: data.sha256 },
    });
    expect(total()).toEqual({ bytes: picture.length, objects: 1 });
    const exists = { name: 'PreconditionFailed' };
    send
      .mockRejectedValueOnce(exists)
      .mockResolvedValueOnce({ Metadata: write.Metadata });
    expect(await storage.put(req, id, file)).toEqual({ data });
    send
      .mockRejectedValueOnce(exists)
      .mockResolvedValueOnce({ Metadata: { sha256: 'different' } });
    await expect(storage.put(req, id, file)).rejects.toThrow('already used');
    expect(total()).toEqual({ bytes: picture.length, objects: 1 });
    send.mockResolvedValueOnce({
      Contents: [{ Key: write.Key, Size: picture.length }],
    });
    const inventory = (await storage.list(req, res)).data;
    expect(inventory.bytes).toBe(picture.length);
    expect(JSON.stringify(inventory)).not.toContain(write.Key);
    expect(send).toHaveBeenCalledTimes(7);
  });
  it('rejects wrong formats and more than the space allowed, and gives space back after a failed write', async () => {
    const used = { bytes: 4096 * 1024 * 1024, objects: 1 };
    const { storage, send, payer, total } = setup(used);
    expect(() => mediaType(Buffer.from('<html>'))).toThrow();
    await expect(
      storage.put(req, id, { ...file, mimetype: 'video/mp4' }),
    ).rejects.toThrow();
    send.mockRejectedValueOnce({ name: 'NotFound' });
    await expect(storage.put(req, id, file)).rejects.toThrow('limit');
    // An app that pays for its storage has far more room.
    payer.mockResolvedValue({ account: 'dev:owner', margin: 0.2 });
    send.mockRejectedValueOnce(new Error('S3 is away'));
    await expect(storage.put(req, id, file)).rejects.toThrow('away');
    expect(total()).toEqual(used);
    send.mockResolvedValueOnce({});
    await storage.put(req, id, file);
    expect(total()!.objects).toBe(2);
  });
  it('writes files side by side', async () => {
    const { storage, send, total } = setup({ bytes: 0, objects: 0 });
    let writing = 0;
    let most = 0;
    send.mockImplementation(async () => {
      most = Math.max(most, ++writing);
      await new Promise((done) => setTimeout(done, 5));
      writing -= 1;
      return {};
    });
    await Promise.all(
      Array.from({ length: 9 }, (_, i) =>
        storage.put(req, id.slice(0, -1) + (i + 1), file),
      ),
    );
    expect(most).toBe(9);
    expect(total()).toEqual({ bytes: 9 * picture.length, objects: 9 });
  });
  it('counts every page of a project and lists a very large one in pages', async () => {
    const { storage, send } = setup();
    const key = (n: string) => storagePrefix(req, 'read') + id.slice(0, -1) + n;
    send
      .mockResolvedValueOnce({
        IsTruncated: true,
        NextContinuationToken: 'next',
        Contents: [{ Key: key('2'), Size: 5 }],
      })
      .mockResolvedValueOnce({ Contents: [{ Key: key('3'), Size: 7 }] });
    const inventory = (await storage.list(req, res)).data;
    expect(inventory.bytes).toBe(12);
    expect(inventory.items).toHaveLength(2);
    expect(send.mock.calls[1][0].input.ContinuationToken).toBe('next');
    send.mockResolvedValueOnce({ IsTruncated: true, Contents: [] });
    await expect(storage.list(req, res)).rejects.toThrow('quota');

    const large = setup({ bytes: 9e9, objects: 90_000 });
    large.send.mockResolvedValue({
      IsTruncated: true,
      Contents: [{ Key: key('4'), Size: 5 }],
    });
    expect((await large.storage.list(req, res)).data).toMatchObject({
      bytes: 9e9,
      objects: 90_000,
      next: id.slice(0, -1) + '4',
    });
    await large.storage.list(req, res, id);
    expect(large.send.mock.calls[1][0].input.StartAfter).toBe(
      storagePrefix(req, 'read') + id,
    );
    await expect(large.storage.list(req, res, '../x')).rejects.toThrow();
  });
  it('accepts narration files as well as pictures and films', () => {
    const wav = Buffer.alloc(64);
    wav.write('RIFF');
    wav.write('WAVE', 8);
    expect(mediaType(wav)).toBe('audio/wav');
    const mp3 = Buffer.alloc(200);
    mp3.write('ID3');
    expect(mediaType(mp3)).toBe('audio/mpeg');
  });
  it('streams the object and erases its actual version, with safe delete retries', async () => {
    const { storage, send, total, transferred } = setup({
      bytes: 100,
      objects: 2,
    });
    send.mockResolvedValueOnce({
      Body: Readable.from(picture),
      ContentType: 'image/png',
      ContentLength: picture.length,
    });
    expect((await storage.download(req, id, res)).getHeaders().length).toBe(
      picture.length,
    );
    expect(transferred).toHaveBeenCalledWith(picture.length);
    send
      .mockResolvedValueOnce({ VersionId: 'one', ContentLength: 40 })
      .mockResolvedValueOnce({});
    await storage.remove(req, id);
    expect(total()).toEqual({ bytes: 60, objects: 1 });
    expect(send.mock.calls[2][0].input).toMatchObject({
      Key: storagePrefix(req, 'delete') + id,
      VersionId: 'one',
    });
    send.mockRejectedValueOnce({ name: 'NotFound' });
    await storage.remove(req, id);
    send.mockResolvedValueOnce({});
    await expect(storage.remove(req, id)).rejects.toThrow('versioning');
    expect(send).toHaveBeenCalledTimes(5);
  });
});

describe('billing attribution', () => {
  it('keeps concurrent gateway calls separate and carries the source through a later settlement', async () => {
    const reserve = (projectId: string) =>
      firstValueFrom(
        new ProjectBillingInterceptor().intercept(
          {
            getType: () => 'http',
            switchToHttp: () => ({
              getRequest: () => ({ principal: { ...principal, projectId } }),
              getResponse: () => ({}),
            }),
          } as any,
          {
            handle: () =>
              defer(async () => {
                await Promise.resolve();
                return attributed('owner', {
                  units: 2,
                  commonsBilling: { projectId: 'ignored' },
                });
              }),
          },
        ),
      );
    const [a, b] = await Promise.all([reserve('one'), reserve('two')]);
    expect(
      attributed('owner', {}, { metadata: a }).commonsBilling,
    ).toMatchObject({ projectId: 'one', workspaceId: 'w' });
    expect(
      attributed('owner', {}, { metadata: b }).commonsBilling,
    ).toMatchObject({ projectId: 'two' });
    expect(attributed('another', {}, { metadata: b })).toEqual({});
    expect(
      attributed('owner', { commonsBilling: { projectId: 'untrusted' } }),
    ).toEqual({});
  });
  it('changes project attribution only on verified owner and workspace wakes', async () => {
    const window = await firstValueFrom(
      new ProjectBillingInterceptor().intercept(
        {
          getType: () => 'http',
          switchToHttp: () => ({
            getRequest: () => ({ principal }),
            getResponse: () => ({}),
          }),
        } as any,
        {
          handle: () =>
            defer(async () => {
              expect(computerWindow('other', 'w', {})).toEqual({});
              expect(computerWindow('owner', 'other', {})).toEqual({});
              return computerWindow('owner', 'w', {
                reason: 'new',
                commonsBilling: { projectId: 'old' },
              });
            }),
        },
      ),
    );
    const stamp = {
      principalId: 'owner',
      workspaceId: 'w',
      projectId: principal.projectId,
    };
    expect(window).toEqual({ reason: 'new', commonsBilling: stamp });
    expect(
      meteredProject({
        ownerUserId: 'owner',
        workspaceId: 'w',
        metadata: window,
      }),
    ).toEqual({ commonsBilling: stamp });
    expect(computerWindow('owner', 'w', window)).toEqual({ reason: 'new' });
  });

  it('rejects unrelated scopes and sums actual debits for a validated UTC period', async () => {
    const execute = jest
      .fn()
      .mockResolvedValue([{ credits: '5' }, { credits: '7' }]);
    const service = new StatementController({ execute } as any);
    await expect(service.statement(req, res)).rejects.toThrow();
    expect(() => period('2026-13')).toThrow();
    expect(period('2026-12')[1]).toBe('2027-01-01T00:00:00.000Z');
    const result = await service.statement(
      { principal: { ...principal, scopes: ['billing:read'] } } as any,
      res,
    );
    expect(result.data.debited).toBe(12);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
