-- A saved choice can restrict access, never grant it. Works before OAuth.
CREATE TABLE IF NOT EXISTS workspace_permission (
  owner_id text NOT NULL,
  scope text NOT NULL CHECK (length(scope) BETWEEN 1 AND 128),
  enabled boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, scope)
);
ALTER TABLE workspace_permission ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE workspace_permission FROM PUBLIC;
