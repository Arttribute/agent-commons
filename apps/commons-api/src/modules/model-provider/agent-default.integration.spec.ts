import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { agent } from '#/models/schema';
import { DEFAULT_MODEL_ID } from './model-registry';

it('moves managed agents to Sol while retaining project, local and custom settings', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE agent (
        agent_id text PRIMARY KEY, model_provider text DEFAULT 'openai',
        model_id text DEFAULT 'gpt-5.5', model_api_key text, model_base_url text,
        is_liaison boolean, external_url text, external_endpoint text, runtime_config jsonb
      );
      CREATE TABLE app_usage_hourly (project_id text, agent_id text);
      CREATE TABLE app_usage (project_id text, agent_id text);
      CREATE TABLE realtime_call (project_id text, agent_id text);
      INSERT INTO agent (agent_id) VALUES ('previous'), ('unused'), ('historical'), ('shared'), ('voice');
      INSERT INTO agent (agent_id, model_provider, model_id) VALUES
        ('other', 'anthropic', 'claude-sonnet-5-6'),
        ('choice', 'openai', 'gpt-6-luna'),
        ('local', 'ollama', 'qwen3'),
        ('custom', 'custom', 'private');
      INSERT INTO agent (agent_id, model_api_key) VALUES ('own-key', 'user-key');
      INSERT INTO agent (agent_id, model_base_url) VALUES ('endpoint', 'https://custom.example');
      INSERT INTO agent (agent_id, external_url) VALUES ('external', 'https://remote.example');
      INSERT INTO agent (agent_id, runtime_config) VALUES ('remote', '{"deploymentMode":"external"}');
      INSERT INTO agent (agent_id, is_liaison) VALUES ('liaison', true);
      INSERT INTO app_usage_hourly VALUES ('protected', 'historical'), ('another', 'shared');
      INSERT INTO app_usage VALUES ('protected', 'shared'), ('another', 'choice'), ('protected', NULL);
      INSERT INTO realtime_call VALUES ('protected', 'voice');
    `);
    const migration = readFileSync('migrations/versioned/059_agent_sol_default.sql', 'utf8');
    // Substitute synthetic IDs so the test exercises all project match paths.
    const ids = ['protected', 'unused', 'second', 'third'];
    const sql = migration.replace(/[0-9a-f]{64}/g, () =>
      createHash('sha256').update(ids.shift()!).digest('hex'));
    expect(ids).toHaveLength(0);
    await db.exec(sql);
    await db.exec("INSERT INTO agent (agent_id) VALUES ('new')");
    await db.exec("INSERT INTO agent (agent_id, model_id) VALUES ('later-choice', 'gpt-5.5')");
    expect(agent.modelId.default).toBe(DEFAULT_MODEL_ID);
    const rows = await db.query<{ agent_id: string; model_provider: string; model_id: string }>(
      'SELECT agent_id, model_provider, model_id FROM agent'
    );
    const actual = Object.fromEntries(rows.rows.map(row => [row.agent_id, [row.model_provider, row.model_id]]));
    for (const id of ['previous', 'choice', 'other', 'new'])
      expect(actual[id]).toEqual(['openai', DEFAULT_MODEL_ID]);
    for (const id of ['own-key', 'endpoint', 'liaison', 'external', 'remote', 'unused', 'historical', 'shared', 'voice', 'later-choice'])
      expect(actual[id]).toEqual(['openai', 'gpt-5.5']);
    expect(actual.local).toEqual(['ollama', 'qwen3']);
    expect(actual.custom).toEqual(['custom', 'private']);
  } finally {
    await db.close();
  }
}, 30_000);
