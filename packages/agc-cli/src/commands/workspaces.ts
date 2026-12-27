import { Command } from 'commander';
import type { Workspace, WorkspaceMember, WorkspaceRole } from '@agent-commons/sdk';
import { makeClient } from '../config.js';
import { c, jsonOut, printError, section, sym, table } from '../ui.js';

const roles = ['owner', 'admin', 'member', 'billing', 'viewer'];
const developer = () => makeClient().developer;
const checkRole = (role: string) => {
  if (!roles.includes(role)) throw new Error(`Role must be one of ${roles.join(', ')}.`);
  return role as WorkspaceRole;
};
/** Errors read the same everywhere, and a failure always ends with a failing exit code. */
const act = <A extends unknown[]>(run: (...args: A) => Promise<void>) => async (...args: A) => {
  try {
    await run(...args);
  } catch (error) {
    printError(error);
    process.exitCode = 1;
  }
};

/** By ID, or by name when only one workspace has it. Without either, the only team there is. */
export async function findWorkspace(asked?: string): Promise<Workspace> {
  const all = (await developer().listWorkspaces()).data;
  const matches = asked
    ? all.filter((space) => space.id === asked || space.name.toLowerCase() === asked.toLowerCase())
    : all.filter((space) => space.kind === 'team');
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new Error(asked ? `Workspace "${asked}" was not found.` : 'You have no team workspace yet. Create one with `agc workspaces create <name>`.');
  throw new Error(`Choose one with --workspace: ${matches.map((space) => `${space.name} (${space.id})`).join(', ')}`);
}
async function person(workspaceId: string, who: string): Promise<WorkspaceMember> {
  const { members } = (await developer().listMembers(workspaceId)).data;
  const found = members.find((member) => member.userId === who || member.email?.toLowerCase() === who.toLowerCase());
  if (!found) throw new Error(`${who} is not in this workspace.`);
  return found;
}

export function workspacesCommand(): Command {
  const command = new Command('workspaces').alias('ws').description('Work with a team: workspaces, people, roles and invitations');
  const space = ['--workspace <id>', 'Workspace ID or name (defaults to your only team)'] as const;

  command.command('list', { isDefault: true }).alias('ls').description('List your workspaces').option('--json', 'Output as JSON')
    .action(act(async (options) => {
      const { data } = await developer().listWorkspaces();
      if (options.json) return jsonOut(data);
      section(`Workspaces (${data.length})`);
      table(data.map((item) => ({ ID: item.id, Name: item.name, Kind: item.kind, Role: item.role, People: String(item.members ?? 1), Projects: String(item.projects ?? 0) })), ['ID', 'Name', 'Kind', 'Role', 'People', 'Projects']);
    }));

  command.command('create <name>').description('Create a team workspace').option('--json', 'Output as JSON')
    .action(act(async (name: string, options) => {
      const { data } = await developer().createWorkspace({ name });
      if (options.json) return jsonOut(data);
      console.log(`${sym.ok} Created ${c.bold(data.name)}  ${c.id(data.id)}`);
      console.log(`  ${sym.arrow} ${c.dim('Invite someone:')} agc workspaces invite <email> --role member`);
    }));

  command.command('members').description('List people and open invitations').option(...space).option('--json', 'Output as JSON')
    .action(act(async (options) => {
      const workspace = await findWorkspace(options.workspace);
      const { data } = await developer().listMembers(workspace.id);
      if (options.json) return jsonOut(data);
      section(`${workspace.name} (${data.members.length})`);
      table(data.members.map((item) => ({ Person: `${item.name ?? item.email ?? item.userId}${item.you ? ' (you)' : ''}`, Email: item.email ?? '', Role: item.role, Keys: String(item.keys) })), ['Person', 'Email', 'Role', 'Keys']);
      if (data.invites.length) {
        section('Waiting for an answer');
        table(data.invites.map((item) => ({ Email: item.email, Role: item.role, Expires: item.expired ? 'expired' : new Date(item.expiresAt).toLocaleDateString() })), ['Email', 'Role', 'Expires']);
      }
    }));

  command.command('invite <email>').description('Invite someone by email').option(...space).option('--role <role>', roles.join(', '), 'member').option('--json', 'Output as JSON')
    .action(act(async (email: string, options) => {
      const role = checkRole(options.role);
      const workspace = await findWorkspace(options.workspace);
      const { data } = await developer().invite(workspace.id, { email, role });
      if (options.json) return jsonOut(data);
      console.log(`${sym.ok} Invited ${c.bold(data.email)} to ${workspace.name} as ${data.role}.`);
      console.log(data.emailed ? c.dim('  They have an email with a link that works for seven days.') : `  The email could not be sent. Share this link with them:\n  ${data.link}`);
    }));

  command.command('role <person> <role>').description('Change what someone may do, by email or user ID').option(...space)
    .action(act(async (who: string, role: string, options) => {
      const next = checkRole(role);
      const workspace = await findWorkspace(options.workspace);
      const member = await person(workspace.id, who);
      await developer().setRole(workspace.id, member.userId, next);
      console.log(`${sym.ok} ${member.name ?? member.email} is now ${next} in ${workspace.name}.`);
    }));

  command.command('handover <person>').description('Make someone else the owner. They need to be in the workspace already').option(...space)
    .option('--then <role>', 'What you become: admin, member, billing, viewer or leave', 'admin')
    .action(act(async (who: string, options) => {
      const leave = options.then === 'leave';
      const role = leave ? 'viewer' : checkRole(options.then);
      if (role === 'owner') throw new Error('To own it together, use `agc workspaces role <person> owner`.');
      const workspace = await findWorkspace(options.workspace);
      const { members } = (await developer().listMembers(workspace.id)).data;
      const member = await person(workspace.id, who);
      const me = members.find((item) => item.you);
      await developer().handOver(workspace.id, { userId: member.userId, role });
      // Keys that are in use keep working. The new owner replaces them when it suits.
      if (leave && me) await developer().removeMember(workspace.id, me.userId, { keepKeys: true });
      console.log(`${sym.ok} ${member.name ?? member.email} now owns ${workspace.name}. ${leave ? 'You have left it.' : `You are ${role} now.`}`);
      if (me?.keys) console.log(c.dim(`  ${me.keys} of the keys in use were made by you. Ask them to replace those.`));
    }));

  command.command('remove <person>').description('Remove someone. The keys they created stop working too').option(...space).option('--keep-keys', 'Leave the keys they created working')
    .action(act(async (who: string, options) => {
      const workspace = await findWorkspace(options.workspace);
      const member = await person(workspace.id, who);
      await developer().removeMember(workspace.id, member.userId, { keepKeys: options.keepKeys });
      console.log(`${sym.ok} Removed ${member.name ?? member.email} from ${workspace.name}.${member.keys && !options.keepKeys ? ` ${member.keys} of their keys stopped working.` : ''}`);
    }));

  command.command('invites').description('Invitations waiting for you').option('--accept <id>', 'Join a workspace').option('--json', 'Output as JSON')
    .action(act(async (options) => {
      if (options.accept) {
        const { data } = await developer().acceptInvite({ inviteId: options.accept });
        if (options.json) return jsonOut(data);
        return console.log(`${sym.ok} You joined ${c.bold(data.name)} as ${data.role}.`);
      }
      const { data } = await developer().receivedInvites();
      if (options.json) return jsonOut(data);
      section(`Invitations (${data.length})`);
      table(data.map((item) => ({ ID: item.id, Workspace: item.workspace, Role: item.role, From: item.invitedBy ?? '' })), ['ID', 'Workspace', 'Role', 'From']);
    }));
  return command;
}
