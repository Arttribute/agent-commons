CREATE TABLE IF NOT EXISTS agent_computer_access_grant (
  principal_id text PRIMARY KEY,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE agent_computer_access_grant ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agent_computer_access_grant FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
    GRANT SELECT ON public.agent_computer_access_grant TO commons_api;
    DROP POLICY IF EXISTS commons_api_read ON public.agent_computer_access_grant;
    CREATE POLICY commons_api_read ON public.agent_computer_access_grant
      FOR SELECT TO commons_api USING (true);
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.agent_computer_access_grant FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.agent_computer_access_grant FROM authenticated;
  END IF;
END $$;
