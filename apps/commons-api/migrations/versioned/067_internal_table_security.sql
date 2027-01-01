-- Extend 001_rls to application tables created after the baseline.
-- The versioned runner wraps the entire file in a transaction. Avoid waiting
-- behind a busy writer during a deploy. A retry applies the full set.
SET LOCAL lock_timeout = '3s';

DO $$
DECLARE
  tab text;
  browser_role text;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'agent_skill', 'canvas_annotation', 'canvas_project', 'canvas_revision',
    'capability_provider', 'copilot_change', 'media_generation_job',
    'project_page', 'provenance_event', 'provenance_run', 'schema_migrations',
    'ui_plugin', 'wallet_payment_attempt', 'wallet_payment_session',
    'wallet_transfer', 'wallet_transfer_allowance'
  ] LOOP
    IF to_regclass(format('public.%I', tab)) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tab);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', tab);
    FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', tab, browser_role);
    END LOOP;
    -- Reuse 001's named server policy. Leave the migration ledger owner-only.
    -- Policies do not grant privileges. Leave other existing policies intact.
    IF tab <> 'schema_migrations'
      AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api')
      AND NOT EXISTS (SELECT FROM pg_policies WHERE schemaname = 'public'
                      AND tablename = tab AND policyname = 'commons_api_all') THEN
      EXECUTE format('CREATE POLICY commons_api_all ON public.%I FOR ALL TO commons_api USING (true) WITH CHECK (true)', tab);
    END IF;
  END LOOP;
END $$;
