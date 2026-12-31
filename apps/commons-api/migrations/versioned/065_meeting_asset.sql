-- Independent of read grants, public links and agent training context.
-- No files, transcripts, keys, screen captures or meeting links.
CREATE TABLE IF NOT EXISTS meeting_asset (
  grant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  agent_id text NOT NULL REFERENCES agent(agent_id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES library_item(item_id) ON DELETE CASCADE,
  version text NOT NULL,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  first_page integer NOT NULL CHECK (first_page BETWEEN 1 AND 100),
  last_page integer NOT NULL CHECK (last_page BETWEEN first_page AND 100),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, agent_id, item_id)
);
ALTER TABLE meeting_asset ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meeting_asset FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.meeting_asset FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.meeting_asset FROM authenticated;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_asset TO commons_api;
    DROP POLICY IF EXISTS commons_api_access ON public.meeting_asset;
    CREATE POLICY commons_api_access ON public.meeting_asset FOR ALL TO commons_api USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Keep the selected grant ID after revocation so workers clear the screen.
ALTER TABLE meeting_presentation
  ADD COLUMN IF NOT EXISTS use_library boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS asset_id uuid,
  ADD COLUMN IF NOT EXISTS display_id uuid,
  ADD COLUMN IF NOT EXISTS walk boolean NOT NULL DEFAULT false;
ALTER TABLE meeting_presentation DROP CONSTRAINT IF EXISTS meeting_presentation_frame_count_check;
ALTER TABLE meeting_presentation ADD CONSTRAINT meeting_presentation_frame_count_check
  CHECK (frame_count BETWEEN 1 AND (CASE WHEN use_library THEN 100 ELSE 12 END));
CREATE INDEX IF NOT EXISTS meeting_asset_display ON meeting_presentation(asset_id) WHERE use_library;
