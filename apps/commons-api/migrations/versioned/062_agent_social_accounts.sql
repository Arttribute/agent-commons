-- Social grants are distinct from a person's OAuth connections. Bind the
-- agent at consent time, never from callback query parameters.
ALTER TABLE oauth_state ADD COLUMN IF NOT EXISTS social_agent_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS one_social_agent_per_profile
  ON oauth_connection(provider_id, provider_user_id)
  WHERE owner_type = 'agent' AND provider_metadata ? 'socialOwner';

CREATE UNIQUE INDEX IF NOT EXISTS one_social_profile_per_agent
  ON oauth_connection(provider_id, owner_id)
  WHERE owner_type = 'agent' AND provider_metadata ? 'socialOwner';

CREATE UNIQUE INDEX IF NOT EXISTS social_server_per_agent
  ON mcp_server(owner_id, connection_type)
  WHERE connection_type IN ('social-x', 'social-instagram');

CREATE OR REPLACE FUNCTION remove_social_actions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM mcp_server
    WHERE owner_type = 'agent' AND owner_id = OLD.owner_id
      AND connection_type IN ('social-x', 'social-instagram')
      AND connection_type = 'social-' || (SELECT provider_key FROM oauth_provider WHERE provider_id = OLD.provider_id);
  RETURN OLD;
END;
$$;
CREATE OR REPLACE TRIGGER social_disconnect AFTER DELETE ON oauth_connection
FOR EACH ROW WHEN (OLD.owner_type = 'agent' AND OLD.provider_metadata ? 'socialOwner')
EXECUTE FUNCTION remove_social_actions();

-- Only the current agent owner can finish binding a grant. A transfer
-- invalidates both outstanding consent flows and the old owner's connection.
CREATE OR REPLACE FUNCTION check_social_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM agent WHERE agent_id::text = NEW.owner_id
      AND coalesce(owner_user_id, owner) = NEW.provider_metadata->>'socialOwner'
    FOR SHARE
  ) THEN RAISE EXCEPTION 'Agent ownership changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER social_owner_check BEFORE INSERT OR UPDATE OF provider_metadata ON oauth_connection
FOR EACH ROW WHEN (NEW.owner_type = 'agent' AND NEW.provider_metadata ? 'socialOwner')
EXECUTE FUNCTION check_social_owner();

CREATE OR REPLACE FUNCTION unlink_agent_socials() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR coalesce(NEW.owner_user_id, NEW.owner) IS DISTINCT FROM coalesce(OLD.owner_user_id, OLD.owner) THEN
    DELETE FROM oauth_state WHERE social_agent_id IS NOT NULL AND social_agent_id::text = OLD.agent_id::text;
    DELETE FROM oauth_connection WHERE owner_type = 'agent' AND owner_id = OLD.agent_id::text AND provider_metadata ? 'socialOwner';
  END IF;
  RETURN OLD;
END;
$$;
CREATE OR REPLACE TRIGGER unlink_socials_on_agent_change AFTER DELETE OR UPDATE OF owner, owner_user_id ON agent
FOR EACH ROW EXECUTE FUNCTION unlink_agent_socials();
