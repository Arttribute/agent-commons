-- A short public description of an agent, shown on its page and on its agent
-- card when it can be discovered by other agents.
ALTER TABLE agent ADD COLUMN IF NOT EXISTS description text;
