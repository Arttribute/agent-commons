-- Ties a metered call to the API request that made it, so an owner can see the
-- model, tokens and price of a line in their request log.
ALTER TABLE app_usage ADD COLUMN IF NOT EXISTS request_id text;
CREATE INDEX IF NOT EXISTS app_usage_request
  ON app_usage (project_id, request_id) WHERE request_id IS NOT NULL;
