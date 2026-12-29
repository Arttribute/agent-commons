import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { Reflector } from '@nestjs/core';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '#/models/schema';
import { OwnerGuard } from '~/modules/auth/owner.guard';
import { LogController } from './log.controller';
import { WorkspaceLogsController } from './workspace-logs.controller';

const service = { principalType: 'service', principalId: 'console', scopes: ['activity:read', 'agents:read'] };
const request = (account: string, actor: object = service) =>
  ({ principal: actor, headers: { 'x-owner-id': account } }) as unknown as Request;

describe('Workspace log access', () => {
  const controller = new WorkspaceLogsController({} as never);
  it('requires delegated activity access and rejects project keys and workspace mismatches', async () => {
    for (const req of [
      request('wsp_a', { ...service, projectId: 'project' }),
      request('wsp_a', { ...service, scopes: [] }),
      request('wsp_a', { ...service, principalType: 'user' }),
      request('console'), request('wsp_b'),
    ]) await expect(controller.activity(req, 'wsp_a', 'agents')).rejects.toMatchObject({ status: 403 });
    await expect(controller.activity(request('wsp_a'), '', 'workflows')).rejects.toMatchObject({ status: 400 });
    await expect(controller.activity(request('wsp_a'), 'wsp_a', 'invalid')).rejects.toMatchObject({ status: 400 });
  });

  it('does not equate metadata access or an old owner with a right to inspect agent logs', async () => {
    const db = { query: { agent: { findFirst: async () => ({ ownerUserId: 'wsp_a', owner: 'usr_old', workspaceId: 'wsp_a' }) } } };
    const guard = new OwnerGuard(new Reflector(), db as never);
    const read = (account: string) => guard.canActivate({
      getHandler: () => LogController.prototype.getAgentLogs, getClass: () => LogController,
      switchToHttp: () => ({ getRequest: () => ({ ...request(account), method: 'GET', params: { agentId: 'abc' } }) }),
    } as never);
    await expect(read('usr_old')).rejects.toMatchObject({ status: 403 });
    await expect(read('wsp_b')).rejects.toMatchObject({ status: 403 });
    await expect(read('wsp_a')).resolves.toBe(true);
  });
});

const url = process.env.REFERRAL_TEST_DATABASE_URL;
(url ? describe : describe.skip)('Workspace log queries against PostgreSQL', () => {
  const ns = 'workspace_logs_' + randomUUID().replace(/-/g, '');
  let client: ReturnType<typeof postgres>;
  let controller: WorkspaceLogsController;
  beforeAll(async () => {
    client = postgres(url!, { max: 1, connection: { search_path: ns }, onnotice: () => {},
      ssl: process.env.REFERRAL_TEST_SSL === 'require' ? { rejectUnauthorized: false } : false });
    await client.unsafe(`create schema ${ns}`);
    await client.unsafe(`
      create table agent (agent_id text primary key, name text, owner_user_id text, owner text, workspace_id text, is_system_managed boolean default false);
      create table agent_log (log_id uuid default gen_random_uuid(), agent_id text, action text, status text, message text,
        created_at timestamptz default now(), response_time int, session_id uuid, tools jsonb);
      create table session (session_id uuid primary key, agent_id text);
      create table workflow (workflow_id uuid default gen_random_uuid(), owner_id text, owner_type text, name text);
      create table workflow_execution (execution_id uuid default gen_random_uuid(), workflow_id uuid, agent_id text, session_id uuid,
        status text, started_at timestamptz, completed_at timestamptz, created_at timestamptz default now(),
        input_data jsonb, output_data jsonb, node_results jsonb, current_node text, error_message text, paused_at_node text, approval_token text);
      insert into agent values
        ('personal', 'Same name', 'usr_alice', null, 'wsp_home', false),
        ('legacy', 'Legacy', null, 'usr_alice', null, false),
        ('a', 'Same name', 'wsp_a', 'usr_alice', 'wsp_a', false),
        ('b', 'Same name', 'wsp_b', null, 'wsp_b', false),
        ('unknown', 'No tenant', 'wsp_a', null, null, false),
        ('other', 'Other user', 'usr_bob', null, 'wsp_home', false),
        ('mixed', 'Different workspace', 'usr_alice', null, 'wsp_b', false);
      insert into agent_log (agent_id, message) select agent_id, 'log-' || agent_id from agent;
      insert into agent_log (agent_id, message, created_at) values ('a', 'old', now() - interval '10 days');
      insert into workflow (owner_id, owner_type, name) values
        ('usr_alice', 'user', 'Personal'), ('wsp_a','user','Team'), ('b','agent','Agent-owned');
      insert into workflow_execution (workflow_id, status, approval_token)
        select workflow_id, 'completed', 'private' from workflow;
      insert into workflow_execution (workflow_id, agent_id, status)
        select workflow_id, 'b', 'outside' from workflow where name = 'Team';
      insert into session values (gen_random_uuid(), 'personal');
      insert into workflow_execution (workflow_id, session_id, status)
        select workflow_id, session_id, 'foreign-session' from workflow, session where name = 'Team';
    `);
    controller = new WorkspaceLogsController(drizzle(client, { schema }));
  }, 30000);
  afterAll(async () => {
    if (client) {
      await client.unsafe(`drop schema ${ns} cascade`);
      await client.end();
    }
  });

  it('scopes the picker and events together across personal and two teams', async () => {
    const read = async (account: string, space = account, source?: string) =>
      (await controller.activity(request(account), space, 'agents', source, '24h')).data.sources;
    const mine = await read('usr_alice', 'wsp_home');
    expect(mine.map((s) => s.id)).toEqual(['legacy', 'personal']);
    expect(await read('wsp_a')).toEqual([{ id: 'a', label: 'Same name', entries: [expect.objectContaining({ message: 'log-a' })] }]);
    expect(await read('wsp_b')).toEqual([{ id: 'b', label: 'Same name', entries: [expect.objectContaining({ message: 'log-b' })] }]);
    expect(await read('wsp_empty')).toEqual([]);
    expect(await read('wsp_a', 'wsp_a', 'b')).toEqual([{ id: 'a', label: 'Same name', entries: [] }]);
  });

  it('keeps manual runs, linked sessions and agent-owned workflows inside the workspace', async () => {
    for (const [account, space, label] of [['usr_alice', 'wsp_home', 'Personal'], ['wsp_a', 'wsp_a', 'Team'], ['wsp_b', 'wsp_b', 'Agent-owned']]) {
      const { data } = await controller.activity(request(account), space, 'workflows');
      expect(data.sources).toEqual([expect.objectContaining({ label, entries: [expect.objectContaining({ status: 'completed' })] })]);
      expect(JSON.stringify(data)).not.toContain('private');
      const result = await controller.activity(request(account), space, 'workflows', randomUUID());
      expect(result.data.sources[0].entries).toEqual([]);
    }
  });
});
