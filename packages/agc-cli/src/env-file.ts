import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

export const KEY_NAME = 'AGENT_COMMONS_API_KEY';
export const PROJECT_NAME = 'AGENT_COMMONS_PROJECT_ID';

/** The file this project reads its secrets from. */
export function defaultEnvFile(dir: string): string {
  if (existsSync(join(dir, '.env.local'))) return '.env.local';
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const uses = { ...pkg.dependencies, ...pkg.devDependencies };
    if (['next', 'vite', 'nuxt', 'astro', '@sveltejs/kit'].some((name) => name in uses)) return '.env.local';
  } catch {
    // Not a JavaScript project.
  }
  return '.env';
}

/** Secrets only go to an env file inside the project, never to a path someone talked us into. */
export function envPath(dir: string, file: string): string {
  const path = resolve(dir, file);
  const inside = relative(dir, path);
  if (!inside || inside.startsWith('..') || isAbsolute(inside) || !/^\.env(\.[A-Za-z0-9._-]+)?$/.test(basename(path)))
    throw new Error('The env file must be named .env or .env.something and sit inside this project.');
  if (/\.(example|sample|template|dist)$/.test(path)) throw new Error('That file is an example that gets shared. Choose a private env file.');
  if (!existsSync(dirname(path))) throw new Error(`The folder ${dirname(inside)} does not exist.`);
  return path;
}

const line = (name: string) => new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[ \\t]*(.*)$`, 'm');

export function readEnv(path: string, name: string): string | undefined {
  if (!existsSync(path)) return undefined;
  const raw = line(name).exec(readFileSync(path, 'utf8'))?.[1]?.trim();
  const quoted = raw && /^(["'])(.*?)\1/.exec(raw);
  return (quoted ? quoted[2] : raw?.replace(/\s+#.*$/, '')) || undefined;
}

/** Sets each name once and leaves the rest of the file as it was. */
export function writeEnv(path: string, values: Record<string, string>): void {
  const fresh = !existsSync(path);
  let text = fresh ? '' : readFileSync(path, 'utf8');
  for (const [name, value] of Object.entries(values)) {
    if (/[\r\n]/.test(value)) throw new Error(`${name} cannot span lines.`);
    const next = `${name}=${value}`;
    if (line(name).test(text)) text = text.replace(line(name), () => next);
    else text = `${text}${text && !text.endsWith('\n') ? '\n' : ''}${next}\n`;
  }
  writeFileSync(path, text, { mode: 0o600 });
  if (fresh) chmodSync(path, 0o600);
}

const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();

export type GitState = 'ignored' | 'added' | 'tracked' | 'none';
/**
 * Keeps the file out of git. Adds a line to .gitignore when nothing covers it.
 * A file git already tracks stays tracked, so that is reported and not hidden.
 */
export function keepOutOfGit(dir: string, path: string): GitState {
  try {
    git(dir, 'rev-parse', '--is-inside-work-tree');
  } catch {
    return 'none';
  }
  try {
    if (git(dir, 'ls-files', '--', path)) return 'tracked';
    git(dir, 'check-ignore', '-q', path);
    return 'ignored';
  } catch {
    const file = join(dir, '.gitignore');
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${relative(dir, path)}\n`);
    return 'added';
  }
}
