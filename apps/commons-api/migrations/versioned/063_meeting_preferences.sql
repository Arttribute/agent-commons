-- A preference is never an authorization. Do not store event details, links,
-- meeting history, microphone consent or credentials here.
CREATE TABLE IF NOT EXISTS meeting_preference (
  agent_id text NOT NULL REFERENCES agent(agent_id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, owner_id)
);
ALTER TABLE meeting_preference ENABLE ROW LEVEL SECURITY;

-- The test grant is provisioned independently per environment. No billing or
-- other feature access changes, and no public route can modify it.
CREATE TABLE IF NOT EXISTS meeting_duration_grant (
  principal_id text PRIMARY KEY,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE meeting_duration_grant ENABLE ROW LEVEL SECURITY;

-- Transient backstop for pauses in Recall's recording timer. Never copy
-- provider keys, meeting links, participants, or recordings into this table.
CREATE TABLE IF NOT EXISTS meeting_leave_deadline (
  server_id uuid NOT NULL REFERENCES mcp_server(server_id) ON DELETE CASCADE,
  bot_id text NOT NULL CHECK (bot_id ~ '^[A-Za-z0-9_-]{1,160}$'),
  due_at timestamptz NOT NULL,
  retry_at timestamptz NOT NULL,
  PRIMARY KEY (server_id, bot_id)
);
CREATE INDEX IF NOT EXISTS meeting_leave_pending ON meeting_leave_deadline(retry_at);
ALTER TABLE meeting_leave_deadline ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['meeting_preference','meeting_leave_deadline','meeting_duration_grant'] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', item);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', item);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', item);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
      EXECUTE format('DROP POLICY IF EXISTS commons_api_access ON public.%I', item);
      IF item = 'meeting_duration_grant' THEN
        EXECUTE format('GRANT SELECT ON public.%I TO commons_api', item);
        EXECUTE format('CREATE POLICY commons_api_access ON public.%I FOR SELECT TO commons_api USING (true)', item);
      ELSE
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO commons_api', item);
        EXECUTE format('CREATE POLICY commons_api_access ON public.%I FOR ALL TO commons_api USING (true) WITH CHECK (true)', item);
      END IF;
    END IF;
  END LOOP;
END $$;
