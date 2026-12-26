-- Capacity, metering, analytics and pay-as-you-go billing for apps built on
-- Agent Commons.

-- What an app may use. No row means the default for the owner's plan. Only
-- trusted database operations write here, as with agent_run_limit_override.
CREATE TABLE IF NOT EXISTS app_capacity (
  project_id text PRIMARY KEY,
  answers_at_once integer CHECK (answers_at_once > 0),
  requests_per_minute integer CHECK (requests_per_minute > 0),
  user_answers_at_once integer CHECK (user_answers_at_once > 0),
  user_requests_per_minute integer CHECK (user_requests_per_minute > 0),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- What the owner chose, never above app_capacity or the plan. The principal is
-- part of the key, so an owner can only ever change their own spending.
CREATE TABLE IF NOT EXISTS app_control (
  project_id text NOT NULL,
  principal_id text NOT NULL,
  answers_at_once integer CHECK (answers_at_once > 0),
  requests_per_minute integer CHECK (requests_per_minute > 0),
  user_answers_at_once integer CHECK (user_answers_at_once > 0),
  user_requests_per_minute integer CHECK (user_requests_per_minute > 0),
  monthly_budget double precision CHECK (monthly_budget >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, principal_id)
);

-- Answers in progress on each API instance. A crashed instance stops
-- reporting, so its places come back within seconds.
CREATE TABLE IF NOT EXISTS app_instance_load (
  project_id text NOT NULL,
  instance_id uuid NOT NULL,
  active integer NOT NULL DEFAULT 0 CHECK (active >= 0),
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, instance_id)
);

-- One row per app call, kept for a limited time. No prompts, answers, names or
-- addresses. end_user is the opaque ID the app chose to send.
CREATE TABLE IF NOT EXISTS app_usage (
  id uuid PRIMARY KEY,
  at timestamptz NOT NULL,
  project_id text NOT NULL,
  workspace_id text,
  principal_id text NOT NULL,
  end_user text,
  service text NOT NULL,
  provider text,
  model text NOT NULL,
  agent_id text,
  trace_id uuid,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  cached_tokens bigint NOT NULL DEFAULT 0,
  units bigint NOT NULL DEFAULT 0,
  duration_ms bigint NOT NULL DEFAULT 0,
  cost_usd double precision NOT NULL DEFAULT 0,
  -- What the call was charged: plan credits, or dollars from a developer balance.
  credits integer NOT NULL DEFAULT 0 CHECK (credits >= 0),
  price_usd double precision NOT NULL DEFAULT 0 CHECK (price_usd >= 0)
);
CREATE INDEX IF NOT EXISTS app_usage_project ON app_usage (project_id, at DESC);
CREATE INDEX IF NOT EXISTS app_usage_at ON app_usage (at);

-- Written in the same transaction as the ledger entry, so analytics and the
-- bill always agree. service 'refused' counts turned-away calls by reason.
CREATE TABLE IF NOT EXISTS app_usage_hourly (
  project_id text NOT NULL,
  principal_id text NOT NULL,
  hour timestamptz NOT NULL,
  service text NOT NULL,
  model text NOT NULL DEFAULT '',
  agent_id text NOT NULL DEFAULT '',
  calls bigint NOT NULL DEFAULT 0,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  cached_tokens bigint NOT NULL DEFAULT 0,
  units bigint NOT NULL DEFAULT 0,
  duration_ms bigint NOT NULL DEFAULT 0,
  cost_usd double precision NOT NULL DEFAULT 0,
  credits bigint NOT NULL DEFAULT 0,
  price_usd double precision NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, principal_id, hour, service, model, agent_id)
);

CREATE TABLE IF NOT EXISTS app_user_daily (
  project_id text NOT NULL,
  principal_id text NOT NULL,
  day date NOT NULL,
  end_user text NOT NULL,
  calls bigint NOT NULL DEFAULT 0,
  credits bigint NOT NULL DEFAULT 0,
  price_usd double precision NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, principal_id, day, end_user)
);

-- A prepaid balance in dollars for apps, separate from plan credits. The money
-- itself lives in credit_account and credit_ledger_entry under 'dev:' plus the
-- owner's principal, counted in ten-thousandths of a dollar.
CREATE TABLE IF NOT EXISTS developer_account (
  principal_id text PRIMARY KEY,
  active boolean NOT NULL DEFAULT false,
  payment_method_id text,
  auto_enabled boolean NOT NULL DEFAULT false,
  auto_below_usd integer NOT NULL DEFAULT 10 CHECK (auto_below_usd BETWEEN 1 AND 10000),
  auto_amount_usd integer NOT NULL DEFAULT 50 CHECK (auto_amount_usd BETWEEN 10 AND 5000),
  auto_monthly_usd integer NOT NULL DEFAULT 200 CHECK (auto_monthly_usd BETWEEN 10 AND 50000),
  -- Set when an automatic top-up could not go through. Nothing more is charged
  -- until the owner turns it on again.
  auto_stopped text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Written before Stripe is asked, so a lost reply can always be looked up.
CREATE TABLE IF NOT EXISTS developer_charge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('manual', 'auto')),
  amount_usd integer NOT NULL CHECK (amount_usd > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  stripe_ref text UNIQUE,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
CREATE INDEX IF NOT EXISTS developer_charge_principal ON developer_charge (principal_id, created_at DESC);
CREATE INDEX IF NOT EXISTS developer_charge_pending ON developer_charge (created_at) WHERE status = 'pending';

-- Bytes each app keeps in private storage, for the daily storage charge.
CREATE TABLE IF NOT EXISTS app_storage (
  project_id text NOT NULL,
  principal_id text NOT NULL,
  workspace_id text NOT NULL,
  bytes bigint NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  objects integer NOT NULL DEFAULT 0 CHECK (objects >= 0),
  charged_day date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, workspace_id)
);

DO $$
DECLARE
  item text;
BEGIN
  FOREACH item IN ARRAY ARRAY[
    'app_capacity', 'app_control', 'app_instance_load', 'app_usage',
    'app_usage_hourly', 'app_user_daily', 'developer_account',
    'developer_charge', 'app_storage'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', item);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', item);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', item);
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
      EXECUTE format('DROP POLICY IF EXISTS commons_api_all ON public.%I', item);
      IF item = 'app_capacity' THEN
        EXECUTE format('GRANT SELECT ON public.%I TO commons_api', item);
        EXECUTE format('CREATE POLICY commons_api_all ON public.%I FOR SELECT TO commons_api USING (true)', item);
      ELSE
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO commons_api', item);
        EXECUTE format('CREATE POLICY commons_api_all ON public.%I FOR ALL TO commons_api USING (true) WITH CHECK (true)', item);
      END IF;
    END IF;
  END LOOP;
END $$;
