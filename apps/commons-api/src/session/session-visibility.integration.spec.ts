import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { acceptReceipt, workOnScreen } from '~/agent/chat-screen';
import { chatSources } from './chat-sources';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { randomUUID } from 'node:crypto';
import * as schema from '#/models/schema';
import { SessionService } from './session.service';
import { SessionSuggestionsService } from './session-suggestions.service';
import { CommonToolService } from '~/tool/tools/common-tool.service';

jest.setTimeout(60_000);
const url = process.env.REFERRAL_TEST_DATABASE_URL;
(url ? describe : describe.skip)('product session visibility against PostgreSQL', () => {
  const namespace = `session_visibility_${randomUUID().replace(/-/g, '')}`;
  let client: ReturnType<typeof postgres>;
  let service: SessionService;
  let db: any;
  beforeAll(async () => {
    client = postgres(url!, { max: 2, connection: { search_path: namespace }, onnotice: () => {}, ssl: process.env.REFERRAL_TEST_SSL === 'require' ? { rejectUnauthorized: false } : false });
    await client.unsafe(`create schema ${namespace}`);
    await client.unsafe(`
      create table agent (agent_id text primary key, name text, persona text, owner_user_id text, owner text, workspace_id text, is_default boolean default false, avatar text);
      create table library_item (item_id uuid primary key default gen_random_uuid(), owner_user_id text, source_agent_id text,
        workspace_id text, name text, kind text default 'text', mime_type text default 'text/plain', updated_at timestamptz, deleted_at timestamptz);
      create table session (session_id uuid primary key default gen_random_uuid(), agent_id text, initiator text,
        initiator_type text, title text, project_id text, history jsonb default '[]', created_at timestamptz default now(), updated_at timestamptz default now());
      insert into agent (agent_id,name,owner_user_id) values ('active_agent','Commons Copilot','usr_alice'), ('outsider','Other','usr_bob');
      insert into session (agent_id,initiator,initiator_type,title) values
        ('active_agent','usr_alice','web','Current product chat'),
        ('active_agent','usr_alice','cli','Old AGC CLI chat'),
        ('timeline_game_master','usr_alice','web','Old Arcade system chat'),
        ('active_agent','usr_alice','commonos','Common OS chat'),
        ('active_agent','usr_bob','web','Another account chat');
    `);
    await client.unsafe(readFileSync(join(__dirname, '../../migrations/versioned/068_chat_assistance.sql'), 'utf8'));
    db = drizzle(client, { schema });
    service = new SessionService(db, {} as any);
  }, 30_000);
  afterAll(async () => { if (client) { await client.unsafe(`drop schema ${namespace} cascade`); await client.end(); } });

  it('excludes other products and orphaned Arcade/system sessions from user and agent lists', async () => {
    expect((await service.getSessionsByInitiator({ initiator: 'usr_alice', commonsSurface: true })).map((session) => session.title)).toEqual(['Current product chat']);
    expect((await service.getSessionsByAgentAndInitiator({ initiator: 'usr_alice', agentId: 'active_agent', commonsSurface: true })).map((session) => session.title)).toEqual(['Current product chat']);
    expect(await service.getSessionsByInitiator({ initiator: 'usr_alice' })).toHaveLength(4);
  });

  it('orders Copilot recents by real turns, leaving empty and damaged sessions last', async () => {
    await client.unsafe(`
      insert into session (agent_id,initiator,initiator_type,title,history,updated_at) values
        ('active_agent','usr_recent','web','Empty','[]',null),
        ('active_agent','usr_recent','web','Invalid','{}',now()),
        ('active_agent','usr_recent','web','Bad time','[{"role":"user","content":"Hi","timestamp":"2026-13-54T22:00:00Z"}]',now()),
        ('active_agent','usr_recent','web','No turn','[{"role":"system","content":"Agent","timestamp":"2026-12-11T10:00:00Z"}]',now()),
        ('active_agent','usr_recent','web','Renamed today','[{"role":"human","content":"Hi","timestamp":"2026-01-01T00:00:00Z"}]',now()),
        ('active_agent','usr_recent','web','New chat','[{"role":"user","content":"Hello","timestamp":"2026-02-01T00:00:00Z"},{"role":"ai","content":"Hi","timestamp":"2026-03-01T12:00:00Z"},{"role":"tool","timestamp":"2026-03-02T12:00:00Z"}]',null),
        ('active_agent','usr_recent','cli','Other product','[{"role":"user","content":"Hello","timestamp":"2026-07-01T00:00:00Z"}]',now());
    `);
    const scope = { agentId: 'active_agent', initiator: 'usr_recent', commonsSurface: true };
    const sessions = await service.getSessionsByAgentAndInitiator({ ...scope, messageActivity: true });
    expect(sessions).toHaveLength(6);
    expect(sessions.slice(0, 2).map((row) => row.title)).toEqual(['New chat', 'Renamed today']);
    expect(sessions[0]).toHaveProperty('lastMessageAt', '2026-03-01T12:00:00.000Z');
    for (const row of sessions.slice(2)) expect(row).toHaveProperty('lastMessageAt', null);
    for (const row of sessions) expect(row).not.toHaveProperty('history');
    const ordinary = await service.getSessionsByAgentAndInitiator(scope);
    expect(ordinary[0]).not.toHaveProperty('lastMessageAt');
    expect(ordinary[0].updatedAt).not.toBeNull();
  });

  it('applies the same product boundary to personalized chat suggestions', async () => {
    const invoke = jest.fn().mockResolvedValue({ content: '{"suggestions":[{"text":"Research a topic","kind":"research"}]}' });
    const suggestions = new SessionSuggestionsService(db, { build: () => ({ invoke }) } as any);
    await suggestions.suggest('usr_alice');
    const context = invoke.mock.calls[0][0][1].content;
    expect(context).toContain('Current product chat');
    expect(context).not.toContain('Old AGC');
    expect(context).not.toContain('Arcade');
    expect(context).not.toContain('Common OS');
  });

  it('includes project membership in summaries so project chats do not leak into ungrouped recents', async () => {
    await client`update session set project_id='project_example' where title='Current product chat'`;
    const [session] = await service.getSessionsByInitiator({ initiator: 'usr_alice', commonsSurface: true });
    expect(session.projectId).toBe('project_example');
  });

  it('only accepts a screen result once from the exact owner, session and agent', async () => {
    const sessionId = randomUUID();
    let deliver!: (request: Record<string, unknown>) => void;
    const sent = new Promise<Record<string, unknown>>(resolve => { deliver = resolve; });
    const work = workOnScreen(db, { action: 'inspect' }, {
      owner: 'usr_alice', agentId: 'active_agent', sessionId, verifyArtifact: jest.fn(), send: deliver,
    });
    const { requestId } = await sent;
    const body = { requestId, sessionId, receipt: { ok: true, message: 'Opened', controls: ['One'] } };
    expect((await acceptReceipt(db, 'other', 'usr_alice', body)).accepted).toBe(false);
    expect((await acceptReceipt(db, 'active_agent', 'usr_bob', body)).accepted).toBe(false);
    expect((await acceptReceipt(db, 'active_agent', 'usr_alice', { ...body, sessionId: randomUUID() })).accepted).toBe(false);
    expect((await acceptReceipt(db, 'active_agent', 'usr_alice', body)).accepted).toBe(true);
    expect((await acceptReceipt(db, 'active_agent', 'usr_alice', body)).accepted).toBe(false);
    await expect(work).resolves.toEqual(body.receipt);
  });

  it('shows only recent titles the owner created with each agent, without granting access', async () => {
    await client.unsafe(`
      insert into library_item(owner_user_id, source_agent_id, workspace_id, name, updated_at, deleted_at) values
        ('usr_bob', 'active_agent', null, 'Other owner', now(), null),
        ('usr_alice', 'active_agent', null, 'Deleted', now(), now()),
        ('usr_alice', 'active_agent', 'other', 'Elsewhere', now(), null),
        ('usr_alice', 'active_agent', 'here', 'Latest', now(), null),
        ('usr_alice', 'active_agent', null, 'Second', now()-interval '1 day', null),
        ('usr_alice', 'active_agent', null, 'Third', now()-interval '2 days', null),
        ('usr_alice', 'active_agent', null, 'Fourth', now()-interval '3 days', null);
    `);
    const result = await chatSources(db, 'active_agent', 'usr_alice', undefined, 'here');
    expect(result.agents[0]).toMatchObject({ enabled: false,
      artifacts: ['Latest','Second','Third'].map(name => ({ name, kind: 'text', mimeType: 'text/plain' })) });
  });

  it('allows a legacy default to read only selected agents in the signed-in workspace', async () => {
    await client.unsafe(`
      insert into agent(agent_id,name,owner_user_id,workspace_id,is_default) values
        ('legacy','Former default','usr_alice',null,true),
        ('personal','Personal','usr_alice','home',false),
        ('org','Org','usr_alice','work',false);
      insert into session(agent_id,initiator,initiator_type,title) values ('personal','usr_alice','web','Home chat');
    `);
    const tools = Object.create(CommonToolService.prototype) as CommonToolService;
    (tools as any).db = db;
    const metadata = { agentId: 'legacy', ownerId: 'usr_alice', sessionId: randomUUID() };
    const save = (sources: string[]) => chatSources(db, 'legacy', 'usr_alice', { sources }, 'home');
    await expect(save(['org'])).rejects.toMatchObject({ status: 400 });
    await expect(save(['outsider'])).rejects.toMatchObject({ status: 400 });
    await save(['personal']);
    expect((await tools.listUserChats({}, metadata)).chats).toEqual([]);
    expect((await tools.listUserChats({}, { ...metadata, chatWorkspace: 'work' })).chats).toEqual([]);
    const visible = await tools.listUserChats({}, { ...metadata, chatWorkspace: 'home' });
    expect(visible.chats.map(row => row.title)).toEqual(['Home chat']);
    await client`update agent set workspace_id='work' where agent_id='personal'`;
    expect((await tools.listUserChats({}, { ...metadata, chatWorkspace: 'home' })).chats).toEqual([]);
    await save([]);
  });

  it('finds and reads general agent chats without a project and prevents cross-account transcript access', async () => {
    const tools = Object.create(CommonToolService.prototype) as CommonToolService;
    (tools as any).db = db;
    const metadata = { agentId: 'active_agent', ownerId: 'usr_alice', sessionId: randomUUID() };
    expect((await tools.listUserChats({}, metadata)).chats).toEqual([]);
    await expect(chatSources(db, metadata.agentId, metadata.ownerId, { sources: ['outsider'] })).rejects.toMatchObject({ status: 400 });
    await chatSources(db, metadata.agentId, metadata.ownerId, { sources: ['active_agent'] });
    const listed = await tools.listUserChats({ query: 'Current product' }, metadata);
    expect(listed.chats).toHaveLength(1);
    const source = listed.chats[0].sessionId;
    await client`update session set project_id=null, history=${JSON.stringify([{ role: 'user', content: 'Use Node 22' }, { role: 'assistant', content: 'Deploy the migrations first' }])}::jsonb where session_id=${source}`;
    const read = await tools.readUserChat({ targetSessionId: source }, metadata);
    expect(read.projectId).toBeNull();
    expect(read.messages.map((message) => message.content)).toEqual(['Use Node 22', 'Deploy the migrations first']);
    await expect(tools.readUserChat({ targetSessionId: source }, { ...metadata, ownerId: 'usr_bob' })).rejects.toMatchObject({ status: 404 });
    await expect(tools.readUserChat({ targetSessionId: source }, { ...metadata, sessionId: source })).rejects.toMatchObject({ status: 404 });
    await chatSources(db, metadata.agentId, metadata.ownerId, { sources: [] });
    await expect(tools.readUserChat({ targetSessionId: source }, metadata)).rejects.toMatchObject({ status: 404 });
    await expect(tools.readUserChat({ targetSessionId: source }, { agentId: 'active_agent' })).rejects.toMatchObject({ status: 400 });
  });
});
