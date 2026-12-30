import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { agent } from '#/models/schema';
import { DEFAULT_MODEL_ID } from './model-registry';

it('keeps the database default in sync with the catalog and preserves saved model settings', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE agent (
        agent_id text PRIMARY KEY, model_provider text DEFAULT 'openai',
        model_id text DEFAULT 'gpt-5.5', model_api_key text, model_base_url text
      );
      INSERT INTO agent (agent_id) VALUES ('existing');
      INSERT INTO agent (agent_id, model_provider, model_id, model_api_key, model_base_url) VALUES
        ('own-key', 'openai', 'gpt-5.5', 'user-key', NULL),
        ('custom', 'openai', 'gpt-5.5', NULL, 'https://custom.example'),
        ('other', 'anthropic', 'claude-sonnet-5-6', NULL, NULL),
        ('choice', 'openai', 'gpt-6-luna', NULL, NULL);
    `);
    await db.exec(readFileSync('migrations/versioned/059_agent_sol_default.sql', 'utf8'));
    await db.exec("INSERT INTO agent (agent_id) VALUES ('new')");
    expect(agent.modelId.default).toBe(DEFAULT_MODEL_ID);
    const rows = await db.query('SELECT agent_id, model_id FROM agent ORDER BY agent_id');
    expect(rows.rows).toEqual([
      { agent_id: 'choice', model_id: 'gpt-6-luna' },
      { agent_id: 'custom', model_id: 'gpt-5.5' },
      { agent_id: 'existing', model_id: 'gpt-5.5' },
      { agent_id: 'new', model_id: DEFAULT_MODEL_ID },
      { agent_id: 'other', model_id: 'claude-sonnet-5-6' },
      { agent_id: 'own-key', model_id: 'gpt-5.5' },
    ]);
  } finally {
    await db.close();
  }
}, 30_000);
