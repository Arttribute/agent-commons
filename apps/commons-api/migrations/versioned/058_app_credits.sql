-- Credits an app gives to its own people. An app without a plan works exactly
-- as before. The owner still pays Agent Commons for the real use.

CREATE TABLE IF NOT EXISTS app_credit_plan (
  project_id text NOT NULL,
  principal_id text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  -- What one is called in the app: credits, stars, coins.
  name text NOT NULL DEFAULT 'credits' CHECK (length(name) BETWEEN 1 AND 24),
  -- Fixed prices by kind of call. Anything not listed is charged by use.
  prices jsonb NOT NULL DEFAULT '{}'::jsonb,
  per_dollar double precision NOT NULL DEFAULT 100 CHECK (per_dollar >= 0),
  start_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (start_amount >= 0),
  refill_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (refill_amount >= 0),
  refill_every text CHECK (refill_every IN ('day', 'week', 'month')),
  -- How much of an unused refill is kept when the next one arrives.
  carry numeric(18, 4) NOT NULL DEFAULT 0 CHECK (carry >= 0),
  timezone text NOT NULL DEFAULT 'UTC',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, principal_id)
);

-- One row per person. The refill is used first and can run out of time. What a
-- person was given or bought is kept apart and never expires.
CREATE TABLE IF NOT EXISTS app_person (
  project_id text NOT NULL,
  principal_id text NOT NULL,
  end_user text NOT NULL,
  refill numeric(18, 4) NOT NULL DEFAULT 0 CHECK (refill >= 0),
  kept numeric(18, 4) NOT NULL DEFAULT 0 CHECK (kept >= 0),
  used numeric(18, 4) NOT NULL DEFAULT 0 CHECK (used >= 0),
  refill_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, principal_id, end_user)
);
CREATE INDEX IF NOT EXISTS app_person_recent ON app_person (project_id, principal_id, updated_at DESC, end_user);

-- Everything that changed a balance other than use. Use is in app_usage and
-- app_user_daily, next to what it cost the app.
CREATE TABLE IF NOT EXISTS app_credit_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL,
  principal_id text NOT NULL,
  end_user text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL CHECK (kind IN ('start', 'refill', 'expired', 'given', 'taken')),
  amount numeric(18, 4) NOT NULL,
  balance numeric(18, 4) NOT NULL,
  note text CHECK (length(note) <= 200),
  -- The app's own reference, such as a payment, so a retry never counts twice.
  key text CHECK (length(key) <= 128)
);
CREATE INDEX IF NOT EXISTS app_credit_entry_person ON app_credit_entry (project_id, principal_id, end_user, at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS app_credit_entry_key ON app_credit_entry (project_id, principal_id, key) WHERE key IS NOT NULL;

-- What a call cost the person, in the app's own credits.
ALTER TABLE app_usage ADD COLUMN IF NOT EXISTS person_credits double precision NOT NULL DEFAULT 0;
ALTER TABLE app_user_daily ADD COLUMN IF NOT EXISTS person_credits double precision NOT NULL DEFAULT 0;

DO $$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['app_credit_plan', 'app_person', 'app_credit_entry'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', item);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', item);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', item);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO commons_api', item);
      EXECUTE format('DROP POLICY IF EXISTS commons_api_all ON public.%I', item);
      EXECUTE format('CREATE POLICY commons_api_all ON public.%I FOR ALL TO commons_api USING (true) WITH CHECK (true)', item);
    END IF;
  END LOOP;
END $$;
