import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { defaultEnvFile, envPath, keepOutOfGit, readEnv, writeEnv } from './env-file.js';

const folder = () => realpathSync(mkdtempSync(join(tmpdir(), 'agc-env-')));

test('uses the env file the project already reads', () => {
  const dir = folder();
  assert.equal(defaultEnvFile(dir), '.env');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { next: '15' } }));
  assert.equal(defaultEnvFile(dir), '.env.local');
});

test('never writes a key outside the project or into a shared example', () => {
  const dir = folder();
  for (const file of ['../.env', '/tmp/.env', 'notes.txt', '.env.example', 'src/.env', '.envrc'])
    assert.throws(() => envPath(dir, file), Error, file);
  assert.equal(envPath(dir, '.env.staging'), join(dir, '.env.staging'));
});

test('sets a name once and leaves every other line alone', () => {
  const path = join(folder(), '.env');
  writeFileSync(path, '# mine\nOTHER="a b" # note\nexport KEY=old\nMY_KEY=keep');
  writeEnv(path, { KEY: 'new$&', FRESH: '1' });
  assert.equal(readFileSync(path, 'utf8'), '# mine\nOTHER="a b" # note\nKEY=new$&\nMY_KEY=keep\nFRESH=1\n');
  assert.equal(readEnv(path, 'OTHER'), 'a b');
  assert.equal(readEnv(path, 'MISSING'), undefined);
  assert.throws(() => writeEnv(path, { KEY: 'a\nEVIL=1' }));
});

test('a new env file can only be read by its owner', () => {
  const path = join(folder(), '.env');
  writeEnv(path, { KEY: 'x' });
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('keeps the file out of git, and says so when git already has it', () => {
  const dir = folder();
  const path = join(dir, '.env');
  assert.equal(keepOutOfGit(dir, path), 'none');
  execFileSync('git', ['init', '-q'], { cwd: dir });
  writeFileSync(join(dir, '.gitignore'), 'node_modules');
  assert.equal(keepOutOfGit(dir, path), 'added');
  assert.equal(readFileSync(join(dir, '.gitignore'), 'utf8'), 'node_modules\n.env\n');
  assert.equal(keepOutOfGit(dir, path), 'ignored');
  writeFileSync(path, 'KEY=x\n');
  execFileSync('git', ['add', '-f', '.env'], { cwd: dir });
  assert.equal(keepOutOfGit(dir, path), 'tracked');
});
