-- Who an app belongs to once its project has moved to another workspace. An
-- app without a row has never moved.
CREATE TABLE IF NOT EXISTS app_owner (
  project_id text PRIMARY KEY,
  principal_id text NOT NULL,
  workspace_id text NOT NULL,
  -- Private files keep the address they were first given, so none are copied.
  files_workspace_id text NOT NULL,
  -- Everyone it belonged to before, so its usage history stays complete.
  earlier text[] NOT NULL DEFAULT '{}',
  -- The limits it had. They still apply while the new owner pays from a balance.
  kept jsonb NOT NULL DEFAULT '{}'::jsonb,
  moved_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE public.app_owner ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.app_owner FROM PUBLIC;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.app_owner FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.app_owner FROM authenticated;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_owner TO commons_api;
    DROP POLICY IF EXISTS commons_api_all ON public.app_owner;
    CREATE POLICY commons_api_all ON public.app_owner FOR ALL TO commons_api USING (true) WITH CHECK (true);
  END IF;
END $$;
