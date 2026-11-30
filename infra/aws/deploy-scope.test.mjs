import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lockedInputs } from './deploy-scope.mjs';

const lock = () => ({
  lockfileVersion: '9.0',
  settings: { autoInstallPeers: true },
  importers: {
    '.': {},
    'apps/api': {
      dependencies: {
        core: { version: 'link:../../packages/core' },
        api: { version: '1.0.0(peer@1.0.0)' },
      },
    },
    'apps/web': { dependencies: { ui: { version: '1.0.0' } } },
    'packages/core': { devDependencies: { compiler: { version: '1.0.0' } } },
  },
  packages: {
    'api@1.0.0': { resolution: { integrity: 'api' } },
    'peer@1.0.0': { resolution: { integrity: 'peer' } },
    'ui@1.0.0': { resolution: { integrity: 'ui' } },
    'compiler@1.0.0': { resolution: { integrity: 'compiler' } },
  },
  snapshots: {
    'api@1.0.0(peer@1.0.0)': { dependencies: { peer: '1.0.0' } },
    'peer@1.0.0': {}, 'ui@1.0.0': {}, 'compiler@1.0.0': {},
  },
});
const backend = (data) => lockedInputs(data, ['.', 'apps/api']);

test('a UI-only dependency change leaves the AWS dependency graph unchanged', () => {
  const before = lock();
  const after = lock();
  after.importers['apps/web'].dependencies.ui.version = '2.0.0';
  delete after.packages['ui@1.0.0'];
  delete after.snapshots['ui@1.0.0'];
  after.packages['ui@2.0.0'] = { resolution: { integrity: 'new-ui' } };
  after.snapshots['ui@2.0.0'] = {};
  assert.deepEqual(backend(after), backend(before));
});

test('changes in linked workspaces, transitive integrity and registry settings require a build', () => {
  const old = backend(lock());
  for (const change of [
    (data) => { data.importers['packages/core'].devDependencies.compiler.specifier = '^1.0.0'; },
    (data) => { data.packages['peer@1.0.0'].resolution.integrity = 'new-peer'; },
    (data) => { data.settings.autoInstallPeers = false; },
  ]) {
    const next = lock();
    change(next);
    assert.notDeepEqual(backend(next), old);
  }
});

test('unrecognized lockfiles cannot silently suppress a deployment', () => {
  const next = lock();
  delete next.snapshots['peer@1.0.0'];
  assert.throws(() => backend(next), /Unrecognized dependency reference/);
  next.lockfileVersion = '10.0';
  assert.throws(() => backend(next), /Unsupported pnpm lockfile/);
});
