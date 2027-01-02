-- Permission runs from a receiving agent to each source chosen by the owner.
CREATE TABLE IF NOT EXISTS agent_chat_source (
  owner_id text NOT NULL,
  agent_id text NOT NULL REFERENCES agent(agent_id) ON DELETE CASCADE,
  source_id text NOT NULL REFERENCES agent(agent_id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id, agent_id, source_id)
);

-- A short-lived receipt can land on any API replica. No pictures or commands.
CREATE TABLE IF NOT EXISTS chat_screen_request (
  request_id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  agent_id text NOT NULL,
  session_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  receipt jsonb
);
CREATE INDEX IF NOT EXISTS chat_screen_request_expiry ON chat_screen_request(expires_at);
ALTER TABLE agent_chat_source ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_screen_request ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agent_chat_source, chat_screen_request FROM PUBLIC;
DO $$
DECLARE
  browser_role text;
BEGIN
  FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON agent_chat_source, chat_screen_request FROM %I', browser_role);
  END LOOP;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
    CREATE POLICY commons_api_all ON agent_chat_source FOR ALL TO commons_api USING (true) WITH CHECK (true);
    CREATE POLICY commons_api_all ON chat_screen_request FOR ALL TO commons_api USING (true) WITH CHECK (true);
  END IF;
END $$;
