-- One-time switch for managed cloud agents. Leave pinned session models alone.
-- Agents belong to a workspace and can be shared by several projects. Protect
-- the configured Olii agents even before first use, plus every agent the
-- project has used for text or voice. Use digests to keep IDs out of source.
WITH projects AS (
  SELECT project_id FROM app_usage_hourly
  UNION SELECT project_id FROM app_usage
  UNION SELECT project_id FROM realtime_call
), protected_project AS MATERIALIZED (
  SELECT project_id FROM projects
  WHERE encode(sha256(convert_to(project_id, 'UTF8')), 'hex') =
    'e44b768394e281c2ad65899d8de3af36c960fff5271d535be63f96135070f24e'
), protected_agents AS (
  SELECT agent_id FROM app_usage_hourly JOIN protected_project USING (project_id)
  UNION SELECT agent_id FROM app_usage JOIN protected_project USING (project_id)
  UNION SELECT agent_id FROM realtime_call JOIN protected_project USING (project_id)
)
UPDATE agent AS a
SET model_provider = 'openai', model_id = 'gpt-6.2-sol'
WHERE (a.model_provider, a.model_id) IS DISTINCT FROM ('openai', 'gpt-6.2-sol')
  AND a.model_provider IN ('openai', 'anthropic', 'google', 'mistral', 'groq', 'byteplus', 'openrouter', 'xai', 'hosted-free')
  AND nullif(btrim(a.model_api_key), '') IS NULL
  AND nullif(btrim(a.model_base_url), '') IS NULL
  AND a.is_liaison IS NOT TRUE
  AND nullif(btrim(a.external_url), '') IS NULL
  AND nullif(btrim(a.external_endpoint), '') IS NULL
  AND coalesce(a.runtime_config->>'deploymentMode', 'managed') = 'managed'
  AND NOT EXISTS (SELECT 1 FROM protected_agents p WHERE p.agent_id = a.agent_id)
  AND encode(sha256(convert_to(a.agent_id, 'UTF8')), 'hex') NOT IN (
    '2c5a99319914b74029860ada88a66adb9f3427f4d250a97a62824f59076d8631',
    'b0204c4522c83cc652370fb72dfa3e2cce9cf3db460312b827d703c2e447951c',
    '0976b7caf4ef319b6a2b3bc0cd09abe4b5d80157fbd4c1b433f26ba1e3045552'
  );

-- Acquire the schema lock at the end of the migration transaction.
ALTER TABLE agent ALTER COLUMN model_id SET DEFAULT 'gpt-6.2-sol';
