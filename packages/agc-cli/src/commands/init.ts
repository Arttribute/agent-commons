import { Command } from 'commander';
import type { DeveloperProject } from '@agent-commons/sdk';
import { ensureAccessToken, loadConfig, makeClient } from '../config.js';
import { access } from '../access.js';
import { beginSignIn, finishSignIn, signInTarget, waitForSignIn } from '../device-login.js';
import { ChoiceError, consoleUrl, DOCS, expired, findProject, nameFor, newProject, saveKey, tryKey } from '../setup.js';
import { c, jsonOut, openBrowser, select, spin, sym } from '../ui.js';

type Options = {
  project?: string; workspace?: string; name?: string; environment?: DeveloperProject['environment'];
  access: string; envFile?: string; keyName?: string; newKey?: boolean; test: boolean; browser: boolean; yes?: boolean; json?: boolean;
};

export function initCommand(): Command {
  return new Command('init')
    .description('Set up Agent Commons in this folder: sign in, choose a project, save an API key and test it')
    .option('--project <id>', 'Use this project')
    .option('--name <name>', 'Create a new project with this name')
    .option('--workspace <id>', 'Workspace for a new project (defaults to your personal one)')
    .option('--environment <name>', 'For a new project: development, staging or production', 'development')
    .option('--access <level>', `What the key may do: ${Object.keys(access).join(', ')}`, 'app')
    .option('--env-file <file>', 'Where to save the key (defaults to .env.local or .env)')
    .option('--key-name <name>', 'Name of the key in the console (defaults to this folder)')
    .option('--new-key', 'Create a new key even if the saved one works')
    .option('--no-test', 'Skip the test call')
    .option('--no-browser', 'Print the sign-in link without opening it')
    .option('-y, --yes', 'Do not ask questions')
    .option('--json', 'Print the result as JSON')
    .addHelpText('after', `
A person approves the sign-in once, in their browser. The key goes straight
into the env file and is never printed. It is safe to run this again.

Examples:
  $ agc init
  $ agc init --project prj_123 --yes
  $ agc init --name "Support bot" --access models --yes --json
`)
    .action(async (options: Options) => {
      // With --json, only the result goes to stdout.
      const say = (text = '') => void (options.json ? process.stderr : process.stdout).write(text + '\n');
      const done = (label: string, value: string) => say(`  ${sym.ok} ${label.padEnd(12)}${value}`);
      const dir = process.cwd();
      const asking = !options.yes && !options.json && Boolean(process.stdin.isTTY);
      try {
        if (!(options.access in access)) throw new Error(`--access must be one of ${Object.keys(access).join(', ')}.`);
        if (!['development', 'staging', 'production'].includes(options.environment!)) throw new Error('--environment must be development, staging or production.');
        if (options.project && options.name) throw new Error('Use --project for a project you have, or --name for a new one.');

        say();
        await signIn(options.browser, say);
        const account = loadConfig();
        done('Signed in', account.userEmail ?? account.userName ?? account.userId ?? '');

        const project = options.name
          ? await newProject(options.name, { workspaceId: options.workspace, environment: options.environment })
          : await pickProject(dir, options, asking);
        done('Project', `${project.name} ${c.dim(`${project.environment}, ${project.id}`)}`);

        const key = await saveKey(dir, project, { envFile: options.envFile, access: options.access, name: options.keyName, fresh: options.newKey });
        done('API key', `${key.prefix}… ${c.dim(key.created ? `saved to ${key.file} as ${key.variable}` : `already in ${key.file} and working`)}`);
        if (key.git === 'added') done('Git', `added ${key.file} to .gitignore`);

        let test;
        if (options.test) {
          const waiting = options.json || !process.stdout.isTTY ? undefined : spin('Making a test call…');
          test = await tryKey(dir, project, options.access, options.envFile);
          waiting?.stop();
          if (test.ok) done('Test call', test.model ? `${test.model} answered in ${(test.ms / 1000).toFixed(1)} s` : 'the key works');
          else say(`  ${c.warn('!')} ${'Test call'.padEnd(12)}${test.message}${test.fix ? `\n${' '.repeat(16)}${c.primary(test.fix)}` : ''}`);
        }

        say(`\n  ${c.bold('Next')}`);
        say(`  ${sym.arrow} Read a guide     ${c.primary(`${DOCS}/docs/quickstart`)}`);
        say(`  ${sym.arrow} See requests     ${c.dim('npx -y @agent-commons/cli requests')}`);
        say(`  ${sym.arrow} Open the console ${c.primary(consoleUrl('', project.id))}\n`);
        if (options.json)
          jsonOut({
            project: { id: project.id, name: project.name, environment: project.environment, workspaceId: project.workspaceId },
            key, test, docs: { index: `${DOCS}/llms.txt`, quickstart: `${DOCS}/docs/quickstart.md`, openapi: `${DOCS}/openapi.json` },
          });
        if (test && !test.ok) process.exitCode = 2;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const choices = error instanceof ChoiceError ? error.choices : undefined;
        process.stderr.write(`\n  ${sym.fail} ${c.error(message)}\n`);
        for (const choice of choices ?? []) process.stderr.write(`    ${choice.id}  ${choice.name} ${c.dim(choice.note)}\n`);
        process.stderr.write('\n');
        if (options.json) jsonOut({ error: message, choices });
        process.exitCode = 1;
      }
    });
}

/** Reuses the session on this computer, or asks the person to approve a new one. */
async function signIn(open: boolean, say: (text?: string) => void) {
  const cfg = loadConfig();
  if (cfg.sessionToken) {
    try {
      await ensureAccessToken();
      await makeClient().developer.listWorkspaces();
      return;
    } catch (error) {
      if (!expired(error) && !/expired/i.test(String(error))) throw error;
    }
  }
  const target = signInTarget(cfg);
  const pending = await beginSignIn(target);
  say(`  ${c.bold('Approve access in your browser')}`);
  say(`  ${c.primary(pending.url)}`);
  say(`  ${c.dim('Check that the page shows this code:')} ${c.bold(pending.userCode)}`);
  say(`  ${c.dim(`Waiting. The link works for ${Math.round((pending.expiresAt - Date.now()) / 60_000)} minutes, and running this again picks up where it stopped.`)}\n`);
  if (open) openBrowser(pending.url);
  await finishSignIn(target, await waitForSignIn(pending));
}

async function pickProject(dir: string, options: Options, asking: boolean): Promise<DeveloperProject> {
  try {
    const found = await findProject(dir, options.project);
    return found ?? (await newProject(nameFor(dir), { workspaceId: options.workspace, environment: options.environment }));
  } catch (error) {
    if (!(error instanceof ChoiceError) || !asking) throw error;
    const picked = await select<string>('Which project is this folder for?', [
      ...error.choices.map((choice) => ({ label: choice.name, value: choice.id, hint: choice.note })),
      { label: 'A new project', value: '', hint: nameFor(dir) },
    ]);
    return picked ? (await findProject(dir, picked))! : newProject(nameFor(dir), { workspaceId: options.workspace, environment: options.environment });
  }
}
