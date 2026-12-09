-- Per-account concurrency exceptions. Subscription and credit checks continue
-- to apply. Only trusted server operations can configure this table.
CREATE TABLE IF NOT EXISTS agent_run_limit_override (
  principal_id text PRIMARY KEY,
  max_concurrent_runs integer NOT NULL CHECK (max_concurrent_runs > 0),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE agent_run_limit_override ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agent_run_limit_override FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
    GRANT SELECT ON public.agent_run_limit_override TO commons_api;
    DROP POLICY IF EXISTS commons_api_read ON public.agent_run_limit_override;
    CREATE POLICY commons_api_read ON public.agent_run_limit_override
      FOR SELECT TO commons_api USING (true);
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.agent_run_limit_override FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.agent_run_limit_override FROM authenticated;
  END IF;
END $$;
