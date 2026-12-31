-- One private, short-lived set of approved frames per Recall bot. No meeting
-- link, speaker identity, audio, transcript, file IDs or browser handles.
CREATE TABLE IF NOT EXISTS meeting_presentation (
  bot_id uuid PRIMARY KEY,
  server_id uuid NOT NULL REFERENCES mcp_server(server_id) ON DELETE CASCADE,
  control text NOT NULL CHECK (control IN ('auto', 'host', 'room')),
  frame_count integer NOT NULL CHECK (frame_count BETWEEN 1 AND 12),
  encrypted_frames jsonb NOT NULL,
  encrypted_secret jsonb,
  seconds integer,
  can_wake boolean NOT NULL DEFAULT false,
  shown integer NOT NULL DEFAULT -1,
  target integer NOT NULL DEFAULT -1,
  last_cue double precision NOT NULL DEFAULT -1,
  run_at timestamptz,
  lease_until timestamptz,
  expires_at timestamptz NOT NULL,
  CHECK (shown >= -1 AND shown < frame_count AND target >= -1 AND target < frame_count),
  CHECK ((control = 'auto' AND seconds IS NOT NULL AND seconds IN (15, 30, 60) AND encrypted_secret IS NULL)
      OR (control <> 'auto' AND seconds IS NULL AND encrypted_secret IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS meeting_presentation_pending ON meeting_presentation(run_at) WHERE run_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS meeting_presentation_expiry ON meeting_presentation(expires_at);
ALTER TABLE meeting_presentation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meeting_presentation FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.meeting_presentation FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public.meeting_presentation FROM authenticated;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'commons_api') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_presentation TO commons_api;
    DROP POLICY IF EXISTS commons_api_access ON public.meeting_presentation;
    CREATE POLICY commons_api_access ON public.meeting_presentation FOR ALL TO commons_api USING (true) WITH CHECK (true);
  END IF;
END $$;
