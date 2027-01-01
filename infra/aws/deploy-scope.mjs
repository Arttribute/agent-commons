import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

// Match the inputs read by the Dockerfiles and the AWS buildspecs.
const shared = [
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.dockerignore',
  '.npmrc', '.pnpmfile.cjs', 'patches',
];

export const targets = {
  api: {
    inputs: [
      'apps/commons-app/lib/agent-look.ts', 'apps/commons-app/lib/commons-motion',
      'apps/commons-app/lib/meeting-frame.ts', 'apps/commons-app/lib/tools/presentation-pages.ts', 'apps/commons-app/lib/tools/powerpoint.ts',
      'apps/commons-api', 'packages/commons-agent-core', 'vendor/sheetjs', 'infra/searxng',
      'buildspec.aws.yml', 'infra/aws/ecs-express-service.yml',
      'infra/aws/set-express-alarm-threshold.sh',
    ],
    importers: ['.', 'apps/commons-api', 'packages/commons-agent-core'],
  },
  platform: {
    inputs: [
      'apps/commons-api/scripts/postgres-tls.cjs',
      'apps/commons-identity', 'apps/commons-api-gateway', 'buildspec.api-platform.yml',
      'infra/aws/api-platform-services.yml', 'infra/aws/set-express-alarm-threshold.sh',
    ],
    importers: ['.', 'apps/commons-identity', 'apps/commons-api-gateway'],
  },
};

const git = (...args) => execFileSync('git', args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024,
});
const matches = (file, prefix) => file === prefix || file.startsWith(`${prefix}/`);
const inputPaths = (target) => [...shared, ...target.inputs];

function withYamlParser(callback) {
  // Only lockfile comparisons need a YAML parser. No workspace install is
  // necessary, and the planner can still deploy if the registry is unavailable.
  const directory = mkdtempSync(join(tmpdir(), 'aws-deploy-scope-'));
  try {
    execFileSync('npm', [
      'install', '--prefix', directory, '--no-package-lock', '--ignore-scripts',
      '--no-audit', '--no-fund', 'yaml@2.8.3',
    ], { stdio: 'ignore', timeout: 60_000 });
    const { parse } = createRequire(import.meta.url)(join(directory, 'node_modules', 'yaml'));
    return callback(parse);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// pnpm 9 stores dependency edges in snapshots and integrity hashes in
// packages. A matching importer alone can hide a transitive change.
export function lockedInputs(lock, selectedImporters) {
  const { importers, snapshots, packages, ...settings } = lock;
  if (String(settings.lockfileVersion) !== '9.0') throw new Error('Unsupported pnpm lockfile');
  const usedImporters = new Map();
  const usedSnapshots = new Map();
  const usedPackages = new Map();
  const pendingImporters = [...selectedImporters];
  const pendingPackages = [];
  while (pendingImporters.length) {
    const path = pendingImporters.pop();
    if (usedImporters.has(path)) continue;
    const importer = importers[path];
    if (!importer) throw new Error('Missing workspace importer');
    usedImporters.set(path, importer);
    for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [name, { version }] of Object.entries(importer[kind] ?? {})) {
        const ref = String(version);
        if (ref.startsWith('link:')) {
          pendingImporters.push(posix.normalize(posix.join(path, ref.slice(5))));
        } else {
          pendingPackages.push([name, ref]);
        }
      }
    }
  }

  while (pendingPackages.length) {
    const [name, ref] = pendingPackages.pop();
    const key = Object.hasOwn(snapshots, ref) ? ref : `${name}@${ref}`;
    if (usedSnapshots.has(key)) continue;
    const snapshot = snapshots[key];
    const packageKey = key.split('(', 1)[0];
    if (!snapshot || !packages[packageKey]) throw new Error('Unrecognized dependency reference');

    usedSnapshots.set(key, snapshot);
    usedPackages.set(packageKey, packages[packageKey]);
    for (const kind of ['dependencies', 'optionalDependencies']) {
      pendingPackages.push(...Object.entries(snapshot[kind] ?? {}));
    }
  }
  return { settings, usedImporters, usedSnapshots, usedPackages };
}

export function needsDeploy(target, before, after) {
  const files = git('diff', '--name-only', '--no-renames', '-z', before, after, '--').split('\0');
  const changed = files.filter((file) => inputPaths(target).some((prefix) => matches(file, prefix)));
  if (!changed.length) return false;
  if (changed.some((file) => file !== 'pnpm-lock.yaml')) return true;

  return withYamlParser((parse) => {
    const projection = (revision) => lockedInputs(parse(git('show', `${revision}:pnpm-lock.yaml`)), target.importers);
    return !isDeepStrictEqual(projection(before), projection(after));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, name, first, second] = process.argv.slice(2);
  const target = targets[name];
  if (!target || !first || !second) throw new Error('AWS build scope requires a target and two arguments');

  if (command === 'plan') {
    try {
      console.log(needsDeploy(target, first, second));
    } catch (error) {
      console.warn(`Could not compare the AWS build inputs (${error.name}); build to be safe.`);
      console.log(true);
    }
  } else if (command === 'archive') {
    const files = git('ls-tree', '-r', '--name-only', '-z', first).split('\0');
    const paths = inputPaths(target).filter((prefix) => files.some((file) => matches(file, prefix)));
    if (!paths.length) throw new Error('No AWS source files matched');
    git('archive', '--format=zip', `--output=${second}`, first, '--', ...paths);
  } else {
    throw new Error('Expected plan or archive');
  }
}
