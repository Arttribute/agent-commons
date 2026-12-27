import { basename, join, relative } from 'node:path';
import { CommonsClient, CommonsError, type DeveloperProject } from '@agent-commons/sdk';
import { DEFAULT_APP_URL, keyOwner, loadConfig, makeClient } from './config.js';
import { access, scopesFor, type Access } from './access.js';
import { defaultEnvFile, envPath, keepOutOfGit, KEY_NAME, PROJECT_NAME, readEnv, writeEnv, type GitState } from './env-file.js';

export const DOCS = process.env.COMMONS_DOCS_URL ?? 'https://docs.agentcommons.io';
export const consoleUrl = (page: string, projectId?: string) =>
  `${process.env.COMMONS_APP_URL ?? DEFAULT_APP_URL}/developers${page}${projectId ? `?project=${encodeURIComponent(projectId)}` : ''}`;
export const TEST_MODEL = 'gpt-5.4-mini';

/** A refusal that lists what to choose from, for people and for agents. */
export class ChoiceError extends Error {
  constructor(message: string, readonly choices: { id: string; name: string; note: string }[]) {
    super(message);
  }
}
export const expired = (error: unknown) => error instanceof CommonsError && error.status === 401;

const builds = (project: DeveloperProject) => project.status === 'active' && ['owner', 'admin', 'member', undefined].includes(project.role);
/** `CI`, `Olii` and so on: names travel into other people's screens, so symbols are dropped. */
const plainName = (text: string) => text.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 48) || 'My project';

/** The project a folder belongs to: what was asked for, what its env file says, or the only one there is. */
export async function findProject(dir: string, asked?: string): Promise<DeveloperProject | undefined> {
  const id = asked ?? currentProjectId(dir);
  const projects = (await makeClient().developer.listProjects()).data;
  if (id) {
    const found = projects.find((project) => project.id === id);
    if (found) return found;
    if (asked) throw new Error(`Project ${asked} was not found, or you are not in its workspace.`);
  }
  const usable = projects.filter(builds);
  if (usable.length > 1)
    throw new ChoiceError('You have more than one project. Choose one with --project.', usable.map((project) => ({
      id: project.id, name: project.name, note: [project.environment, project.workspaceName].filter(Boolean).join(', '),
    })));
  return usable[0];
}

/** The environment wins, then the first env file here that has it, the way apps read them. */
const current = (dir: string, name: string) => process.env[name] ??
  ['.env.local', '.env', '.env.development.local', '.env.development'].map((file) => readEnv(join(dir, file), name)).find(Boolean);
export const currentProjectId = (dir: string) => current(dir, PROJECT_NAME);
export const currentKey = (dir: string) => current(dir, KEY_NAME);

export async function newProject(name: string, options: { workspaceId?: string; environment?: DeveloperProject['environment'] } = {}): Promise<DeveloperProject> {
  const workspaceId = options.workspaceId ?? loadConfig().workspaceId ??
    (await makeClient().developer.listWorkspaces()).data.find((space) => space.kind === 'personal')?.id;
  if (!workspaceId) throw new Error('No workspace was found. Choose one with --workspace.');
  return (await makeClient().developer.createProject({ workspaceId, name: plainName(name), environment: options.environment ?? 'development' })).data;
}
export const nameFor = (dir: string) => plainName(basename(dir));

export const withKey = (apiKey: string) => new CommonsClient({ baseUrl: loadConfig().apiUrl, apiKey });

export type SavedKey = { file: string; variable: string; prefix: string; created: boolean; git: GitState };
/**
 * Puts a working key for this project in the folder's env file. The key goes
 * from the API to the file and is never returned, so nothing can print it.
 */
export async function saveKey(dir: string, project: DeveloperProject, options: { envFile?: string; access?: string; name?: string; fresh?: boolean } = {}): Promise<SavedKey> {
  const scopes = scopesFor(options.access ?? 'app');
  const path = envPath(dir, options.envFile ?? defaultEnvFile(dir));
  const file = relative(dir, path);
  const git = keepOutOfGit(dir, path);
  if (git === 'tracked') throw new Error(`${file} is committed to git, so a key in it would be shared. Run \`git rm --cached ${file}\` first, or choose another file with --env-file.`);
  const held = readEnv(path, KEY_NAME);
  if (held && !options.fresh && readEnv(path, PROJECT_NAME) === project.id) {
    const works = await keyOwner(withKey(held), held).then(() => true, (error) => { if (expired(error)) return false; throw error; });
    if (works) return { file, variable: KEY_NAME, prefix: held.slice(0, 16), created: false, git };
  }
  const { data } = await makeClient().developer.createApiKey(project.id, { name: plainName(options.name ?? nameFor(dir)), scopes });
  writeEnv(path, { [KEY_NAME]: data.key, [PROJECT_NAME]: project.id });
  return { file, variable: KEY_NAME, prefix: data.keyPrefix, created: true, git };
}

export type Trial = { ok: true; model?: string; ms: number; answer?: string } | { ok: false; message: string; fix?: string };
/** One small real call, so a problem shows up now and not in someone's app. */
export async function tryKey(dir: string, project: DeveloperProject, level: string = 'app', envFile?: string): Promise<Trial> {
  const key = readEnv(envPath(dir, envFile ?? defaultEnvFile(dir)), KEY_NAME);
  if (!key) return { ok: false, message: 'No key was found.' };
  const started = Date.now();
  try {
    if (!(access[level as Access]?.scopes as readonly string[] | undefined)?.includes('runtime:chat')) {
      await withKey(key).agents.list();
      return { ok: true, ms: Date.now() - started };
    }
    const answer = await withKey(key).chat.complete({
      model: TEST_MODEL, reasoning_effort: 'low', max_completion_tokens: 200,
      messages: [{ role: 'user', content: 'Say hello in one short sentence.' }],
    });
    return { ok: true, model: TEST_MODEL, ms: Date.now() - started, answer: answer.choices[0]?.message.content?.trim() };
  } catch (error) {
    const status = error instanceof CommonsError ? error.status : 0;
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      ...(status === 402 ? { fix: consoleUrl('/billing', project.id) } : status === 403 ? { fix: consoleUrl('/keys', project.id) } : {}),
    };
  }
}
