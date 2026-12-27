import { envPath, keepOutOfGit, KEY_NAME, writeEnv } from '../env-file.js';
import { open } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { Command } from 'commander';
import { access, scopesFor } from '../access.js';
import { loadConfig, makeClient } from '../config.js';
import { findWorkspace } from './workspaces.js';
import {
  c,
  detail,
  jsonOut,
  printError,
  section,
  spin,
  sym,
  table,
} from '../ui.js';

async function resolveProject(projectId?: string) {
  const projects = (await makeClient().developer.listProjects()).data;
  const project = projectId
    ? projects.find((candidate) => candidate.id === projectId)
    : projects[0];
  if (!project) {
    throw new Error(
      projectId
        ? `Developer project "${projectId}" was not found.`
        : 'No developer project exists. Create one with `agc keys projects create --name <name>`.',
    );
  }
  return project;
}

export function apiKeysCommand(): Command {
  const command = new Command('keys')
    .alias('api-keys')
    .description('Create and manage project-scoped developer API keys');

  command.command('export <projectId> <file>').description('Export project settings, key metadata and retained API usage as JSON Lines')
    .action(async (id:string,path:string) => {
      const client=makeClient();
      const output=await open(path,'wx',0o600);
      try {
        let cursor:string|undefined;
        do {
          const page=(await client.developer.exportPage(id,cursor)).data;
          if(!cursor) await output.writeFile(JSON.stringify({format:'commons-project-v1',project:page.project,keys:page.keys})+'\n');
          if(page.events.length)await output.writeFile(page.events.map(e=>JSON.stringify(e)).join('\n')+'\n');
          cursor=page.next??undefined;
        }while(cursor);
        await output.writeFile(JSON.stringify({complete:true})+'\n');
      }finally{await output.close()}
    });

  command
    .command('list', { isDefault: true })
    .alias('ls')
    .description('List API keys for a developer project')
    .option('--project <projectId>', 'Developer project ID (defaults to newest)')
    .option('--json', 'Output as JSON')
    .action(async (opts) => {
      const spinner = spin('Fetching developer keys…');
      try {
        const project = await resolveProject(opts.project);
        const result = await makeClient().developer.listApiKeys(project.id);
        spinner.stop();
        if (opts.json) {
          return jsonOut({ project, keys: result.data });
        }
        section(`${project.name} · API keys (${result.data.length})`);
        table(
          result.data.map((key) => ({
            ID: key.id,
            Name: key.name,
            Prefix: key.keyPrefix,
            Status: key.status,
            Scopes: String(key.scopes.length),
            Expires: key.expiresAt
              ? new Date(key.expiresAt).toLocaleDateString()
              : 'never',
            Used: key.lastUsedAt
              ? new Date(key.lastUsedAt).toLocaleDateString()
              : 'never',
          })),
          ['ID', 'Name', 'Prefix', 'Status', 'Scopes', 'Expires', 'Used'],
        );
      } catch (error) {
        spinner.stop();
        printError(error);
        process.exit(1);
      }
    });

  command
    .command('create')
    .description('Create a project-scoped API key')
    .requiredOption('--name <name>', 'Key name')
    .option('--project <projectId>', 'Developer project ID (defaults to newest)')
    .option('--access <name>', `What the key may do: ${Object.keys(access).join(', ')}`, 'app')
    .option('--scopes <scopes>', 'Comma-separated scopes, in place of --access')
    .option('--expires <iso>', 'Expiration timestamp in ISO 8601 format')
    .option('--json', 'Output as JSON')
    .action(async (opts) => {
      const spinner = spin('Creating developer key…');
      try {
        const project = await resolveProject(opts.project);
        const scopes = opts.scopes
          ? String(opts.scopes)
              .split(',')
              .map((scope) => scope.trim())
              .filter(Boolean)
          : scopesFor(opts.access);
        const result = await makeClient().developer.createApiKey(project.id, {
          name: opts.name,
          scopes,
          expiresAt: opts.expires,
        });
        spinner.stop();
        if (opts.json) return jsonOut(result.data);
        console.log(`\n${sym.ok} ${c.success('Developer API key created')}`);
        detail([
          ['Project', project.name],
          ['Name', result.data.name],
          ['Scopes', result.data.scopes.join(', ')],
          ['Expires', result.data.expiresAt ?? 'never'],
        ]);
        console.log(
          `\n  ${c.warn('Copy this key now. It will not be shown again.')}`,
        );
        console.log(`\n  ${c.bold(result.data.key)}\n`);
      } catch (error) {
        spinner.stop();
        printError(error);
        process.exit(1);
      }
    });

  command
    .command('revoke <keyId>')
    .description('Revoke a developer API key')
    .action(async (keyId: string) => {
      const spinner = spin('Revoking developer key…');
      try {
        await makeClient().developer.revokeApiKey(keyId);
        spinner.stop();
        console.log(`${sym.ok} Developer API key revoked.`);
      } catch (error) {
        spinner.stop();
        printError(error);
        process.exit(1);
      }
    });

  command
    .command('rotate <keyId>')
    .description('Replace a key and keep the old one working for a while')
    .option('--keep-hours <hours>', 'How long the old key still works, up to 168', '24')
    .option('--env-file <file>', 'Save the new key here and do not print it')
    .option('--json', 'Output as JSON')
    .action(async (keyId: string, opts) => {
      const hours = Number(opts.keepHours);
      const spinner = spin('Replacing the key…');
      try {
        if (!Number.isFinite(hours) || hours < 0 || hours > 168) throw new Error('--keep-hours must be between 0 and 168.');
        const path = opts.envFile ? envPath(process.cwd(), opts.envFile) : undefined;
        if (path && keepOutOfGit(process.cwd(), path) === 'tracked') throw new Error(`${opts.envFile} is committed to git, so a key in it would be shared.`);
        const { data: { key, ...rest } } = await makeClient().developer.rotateApiKey(keyId, hours);
        if (path) writeEnv(path, { [KEY_NAME]: key });
        spinner.stop();
        if (opts.json) return jsonOut(path ? { ...rest, savedTo: opts.envFile, variable: KEY_NAME } : { ...rest, key });
        console.log(`\n${sym.ok} ${c.success('New key ready')}${hours ? ` The old one works for ${hours} more hour${hours === 1 ? '' : 's'}.` : ' The old one has stopped working.'}`);
        if (path) console.log(`  Saved to ${opts.envFile} as ${KEY_NAME}.\n`);
        else console.log(`\n  ${c.warn('Copy this key now. It will not be shown again.')}\n\n  ${c.bold(key)}\n`);
      } catch (error) {
        spinner.stop();
        printError(error);
        process.exit(1);
      }
    });

  command
    .command('scopes')
    .description('List supported developer API scopes')
    .option('--json', 'Output as JSON')
    .action(async (opts) => {
      const spinner = spin('Fetching API scopes…');
      try {
        const result = await makeClient().developer.scopes();
        spinner.stop();
        if (opts.json) return jsonOut(result.data);
        section('Developer API scopes');
        for (const scope of result.data) {
          console.log(`  ${sym.bullet} ${scope}`);
        }
      } catch (error) {
        spinner.stop();
        printError(error);
        process.exit(1);
      }
    });

  const projects = command
    .command('projects')
    .description('Manage developer projects');

  projects
    .command('list', { isDefault: true })
    .alias('ls')
    .description('List developer projects')
    .option('--json', 'Output as JSON')
    .action(async (opts) => {
      const spinner = spin('Fetching developer projects…');
      try {
        const result = await makeClient().developer.listProjects();
        spinner.stop();
        if (opts.json) return jsonOut(result.data);
        section(`Developer projects (${result.data.length})`);
        table(
          result.data.map((project) => ({
            ID: project.id,
            Name: project.name,
            Environment: project.environment,
            Status: project.status,
          })),
          ['ID', 'Name', 'Environment', 'Status'],
        );
      } catch (error) {
        spinner.stop();
        printError(error);
        process.exit(1);
      }
    });

  projects
    .command('create')
    .description('Create a developer project')
    .requiredOption('--name <name>', 'Project name')
    .option(
      '--environment <environment>',
      'production | development | staging',
      'development',
    )
    .option('--workspace <workspaceId>', 'Workspace ID (defaults to signed-in workspace)')
    .option('--json', 'Output as JSON')
    .action(async (opts) => {
      const workspaceId = opts.workspace ?? loadConfig().workspaceId;
      if (!workspaceId) {
        throw new Error(
          'No workspace is configured. Pass --workspace or sign in again.',
        );
      }
      if (!['production', 'development', 'staging'].includes(opts.environment)) {
        throw new Error(
          '--environment must be production, development, or staging.',
        );
      }
      const spinner = spin('Creating developer project…');
      try {
        const result = await makeClient().developer.createProject({
          workspaceId,
          name: opts.name,
          environment: opts.environment,
        });
        spinner.stop();
        if (opts.json) return jsonOut(result.data);
        console.log(`\n${sym.ok} Developer project created.`);
        detail([
          ['Project ID', c.id(result.data.id)],
          ['Name', result.data.name],
          ['Environment', result.data.environment],
        ]);
      } catch (error) {
        spinner.stop();
        printError(error);
        process.exit(1);
      }
    });

  projects
    .command('move <projectId>')
    .description('Move a live project to another workspace. Its keys keep working')
    .requiredOption('--to <workspace>', 'Workspace ID or name')
    .option('--agents <which>', 'Agents that go along: all, none, or a list of IDs (default: those no other project of yours runs)')
    .option('--dry-run', 'Show what would happen and change nothing')
    .option('--yes', 'Move without asking, even if the workspace cannot pay yet')
    .option('--json', 'Output as JSON')
    .action(async (projectId: string, opts) => {
      try {
        const { developer } = makeClient();
        const workspace = await findWorkspace(opts.to);
        const { data: plan } = await developer.previewMove(projectId, workspace.id);
        const agentIds = opts.agents === 'none' ? []
          : opts.agents === 'all' ? plan.agents.map((agent) => agent.agentId)
          : !opts.agents ? plan.agents.filter((agent) => !agent.others).map((agent) => agent.agentId)
          : String(opts.agents).split(',').map((id) => id.trim()).filter(Boolean);
        const canPay = plan.pays.balanceUsd > 0;
        if (opts.dryRun && opts.json) return jsonOut(plan);
        if (!opts.json) {
          section(`${plan.from.name} → ${plan.to.name}`);
          detail([
            ['Keys', `${plan.keys} keep working, unchanged`],
            ['Files', `${plan.files.count} (${(plan.files.bytes / 1e6).toFixed(1)} MB)`],
            ['Agents', plan.agents.length ? plan.agents.map((agent) => `${agent.name}${agentIds.includes(agent.agentId) ? '' : ' (stays)'}`).join(', ') : 'none'],
            ['Paid by', `the workspace balance, $${plan.pays.balanceUsd.toFixed(2)}`],
          ]);
        }
        if (opts.dryRun) return;
        if (!opts.yes) {
          if (!canPay) throw new Error(`${plan.to.name} has no money yet, so the app could stop. Add some to its balance first, or use --yes.`);
          if (!process.stdin.isTTY || opts.json) throw new Error('Add --yes to move it.');
          const ask = createInterface({ input: process.stdin, output: process.stdout });
          const answer = await ask.question(`\n  Move it to ${plan.to.name}? (y/N) `);
          ask.close();
          if (!/^y(es)?$/i.test(answer.trim())) return;
        }
        const { data } = await developer.moveProject(projectId, { workspaceId: workspace.id, agentIds });
        if (opts.json) return jsonOut(data);
        console.log(`\n${sym.ok} ${c.bold(data.project.name)} now belongs to ${data.workspace.name}.`);
      } catch (error) {
        printError(error);
        process.exitCode = 1;
      }
    });

  return command;
}
