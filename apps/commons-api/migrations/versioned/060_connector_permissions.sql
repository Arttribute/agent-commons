INSERT INTO tool (
  tool_id,
  name,
  display_name,
  description,
  schema,
  api_spec,
  visibility,
  owner_type,
  category,
  tags,
  icon,
  version
) VALUES
(
  '11111111-1111-4111-8111-111111111111',
  'google_calendar_list_events',
  'Google Calendar: list events',
  'Lists events from an authorized Google Calendar within an optional time window.',
  '{
    "type": "function",
    "function": {
      "name": "google_calendar_list_events",
      "description": "List events from the user''s Google Calendar.",
      "parameters": {
        "type": "object",
        "properties": {
          "timeMin": { "type": "string", "description": "Optional RFC3339 start time." },
          "timeMax": { "type": "string", "description": "Optional RFC3339 end time." },
          "maxResults": { "type": "integer", "description": "Maximum number of events to return.", "default": 10 }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://www.googleapis.com",
    "path": "/calendar/v3/calendars/primary/events",
    "method": "GET",
    "queryParams": {
      "timeMin": "{timeMin}",
      "timeMax": "{timeMax}",
      "maxResults": "{maxResults}",
      "singleEvents": "true",
      "orderBy": "startTime",
      "fields": "items(id,summary,start,end,location,status)"
    },
    "authType": "oauth2",
    "oauthScopes": ["https://www.googleapis.com/auth/calendar.events.owned.readonly"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'calendar',
  '["google", "calendar", "oauth2", "platform"]'::jsonb,
  'google-calendar',
  '1.0.0'
),
(
  '11111111-1111-4111-8111-111111111112',
  'google_calendar_create_event',
  'Google Calendar: create event',
  'Creates an event in an authorized Google Calendar.',
  '{
    "type": "function",
    "function": {
      "name": "google_calendar_create_event",
      "description": "Create an event in the user''s Google Calendar.",
      "parameters": {
        "type": "object",
        "required": ["summary", "startDateTime", "endDateTime"],
        "properties": {
          "summary": { "type": "string", "description": "Event title." },
          "description": { "type": "string", "description": "Optional event description." },
          "location": { "type": "string", "description": "Optional event location." },
          "startDateTime": { "type": "string", "description": "RFC3339 start date-time." },
          "endDateTime": { "type": "string", "description": "RFC3339 end date-time." },
          "timeZone": { "type": "string", "description": "IANA time zone.", "default": "UTC" }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://www.googleapis.com",
    "path": "/calendar/v3/calendars/primary/events",
    "method": "POST",
    "bodyTemplate": {
      "summary": "{summary}",
      "description": "{description}",
      "location": "{location}",
      "start": { "dateTime": "{startDateTime}", "timeZone": "{timeZone}" },
      "end": { "dateTime": "{endDateTime}", "timeZone": "{timeZone}" }
    },
    "authType": "oauth2",
    "requiresConfirmation": true,
    "oauthScopes": ["https://www.googleapis.com/auth/calendar.events.owned"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'calendar',
  '["google", "calendar", "oauth2", "platform"]'::jsonb,
  'google-calendar',
  '1.0.0'
),
(
  '11111111-1111-4111-8111-111111111113',
  'google_gmail_search_messages',
  'Gmail: search messages',
  'Searches Gmail messages using Gmail search syntax.',
  '{
    "type": "function",
    "function": {
      "name": "google_gmail_search_messages",
      "description": "Search the user''s Gmail messages.",
      "parameters": {
        "type": "object",
        "required": ["q"],
        "properties": {
          "q": { "type": "string", "description": "Gmail search query." },
          "maxResults": { "type": "integer", "description": "Maximum number of messages to return.", "default": 10 }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://gmail.googleapis.com",
    "path": "/gmail/v1/users/me/messages",
    "method": "GET",
    "queryParams": { "q": "{q}", "maxResults": "{maxResults}" },
    "authType": "oauth2",
    "oauthScopes": ["https://www.googleapis.com/auth/gmail.readonly"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'email',
  '["google", "gmail", "oauth2", "platform"]'::jsonb,
  'gmail',
  '1.0.0'
),
(
  '11111111-1111-4111-8111-111111111114',
  'google_gmail_get_message',
  'Gmail: get message',
  'Reads a Gmail message by id.',
  '{
    "type": "function",
    "function": {
      "name": "google_gmail_get_message",
      "description": "Read a Gmail message by id.",
      "parameters": {
        "type": "object",
        "required": ["messageId"],
        "properties": {
          "messageId": { "type": "string", "description": "Gmail message id." },
          "format": { "type": "string", "enum": ["metadata", "full"], "default": "metadata" }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://gmail.googleapis.com",
    "path": "/gmail/v1/users/me/messages/{messageId}",
    "method": "GET",
    "queryParams": { "format": "{format}" },
    "authType": "oauth2",
    "oauthScopes": ["https://www.googleapis.com/auth/gmail.readonly"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'email',
  '["google", "gmail", "oauth2", "platform"]'::jsonb,
  'gmail',
  '1.0.0'
),
(
  '11111111-1111-4111-8111-111111111115',
  'google_drive_search_files',
  'Google Drive: search files',
  'Searches files in Google Drive.',
  '{
    "type": "function",
    "function": {
      "name": "google_drive_search_files",
      "description": "Search the user''s Google Drive files.",
      "parameters": {
        "type": "object",
        "required": ["q"],
        "properties": {
          "q": { "type": "string", "description": "Google Drive files.list query." },
          "pageSize": { "type": "integer", "default": 10 }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://www.googleapis.com",
    "path": "/drive/v3/files",
    "method": "GET",
    "queryParams": {
      "q": "{q}",
      "pageSize": "{pageSize}",
      "fields": "files(id,name,mimeType,webViewLink,modifiedTime)"
    },
    "authType": "oauth2",
    "oauthScopes": ["https://www.googleapis.com/auth/drive.metadata.readonly"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'files',
  '["google", "drive", "oauth2", "platform"]'::jsonb,
  'google-drive',
  '1.0.0'
),
(
  '11111111-1111-4111-8111-111111111116',
  'google_sheets_get_values',
  'Google Sheets: get values',
  'Reads values from a Google Sheets range.',
  '{
    "type": "function",
    "function": {
      "name": "google_sheets_get_values",
      "description": "Read values from a Google Sheets spreadsheet range.",
      "parameters": {
        "type": "object",
        "required": ["spreadsheetId", "range"],
        "properties": {
          "spreadsheetId": { "type": "string" },
          "range": { "type": "string", "description": "A1 notation range, for example Sheet1!A1:D20." }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://sheets.googleapis.com",
    "path": "/v4/spreadsheets/{spreadsheetId}/values/{range}",
    "method": "GET",
    "authType": "oauth2",
    "oauthScopes": ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'spreadsheet',
  '["google", "sheets", "oauth2", "platform"]'::jsonb,
  'google-sheets',
  '1.0.0'
)
ON CONFLICT (tool_id) DO UPDATE SET
  name = EXCLUDED.name,
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  schema = EXCLUDED.schema,
  api_spec = EXCLUDED.api_spec,
  visibility = EXCLUDED.visibility,
  owner_type = EXCLUDED.owner_type,
  category = EXCLUDED.category,
  tags = EXCLUDED.tags,
  icon = EXCLUDED.icon,
  version = EXCLUDED.version,
  updated_at = timezone('utc', now())
WHERE tool.owner_type = 'platform' AND tool.name = EXCLUDED.name;

INSERT INTO tool (
  tool_id,
  name,
  display_name,
  description,
  schema,
  api_spec,
  visibility,
  owner_type,
  category,
  tags,
  icon,
  version
) VALUES
(
  '11111111-1111-4111-8111-111111111117',
  'google_gmail_send_message',
  'Gmail: send message',
  'Sends an email from the authorized Gmail account. Use only when the user has explicitly asked to send an email and has confirmed the recipient, subject, and body.',
  '{
    "type": "function",
    "function": {
      "name": "google_gmail_send_message",
      "description": "Send an email from the user''s Gmail account. Confirm recipient, subject, and body with the user before sending.",
      "parameters": {
        "type": "object",
        "required": ["to", "subject", "body"],
        "properties": {
          "to": { "type": "string", "description": "Recipient email address (comma-separate multiple)." },
          "subject": { "type": "string", "description": "Email subject." },
          "body": { "type": "string", "description": "Plain-text email body." },
          "cc": { "type": "string", "description": "Optional CC recipients, comma-separated." },
          "bcc": { "type": "string", "description": "Optional BCC recipients, comma-separated." }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://gmail.googleapis.com",
    "path": "/gmail/v1/users/me/messages/send",
    "method": "POST",
    "bodyTransform": "gmailRawMessage",
    "authType": "oauth2",
    "requiresConfirmation": true,
    "oauthScopes": ["https://www.googleapis.com/auth/gmail.send"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'email',
  '["google", "gmail", "oauth2", "platform", "write"]'::jsonb,
  'gmail',
  '1.0.0'
),
(
  '11111111-1111-4111-8111-111111111118',
  'google_calendar_list_calendars',
  'Google Calendar: list calendars',
  'Lists the calendars on the authorized user''s calendar list.',
  '{
    "type": "function",
    "function": {
      "name": "google_calendar_list_calendars",
      "description": "List the calendars the user has access to.",
      "parameters": {
        "type": "object",
        "properties": {
          "maxResults": { "type": "integer", "description": "Maximum number of calendars to return.", "default": 50 }
        }
      }
    }
  }'::jsonb,
  '{
    "baseUrl": "https://www.googleapis.com",
    "path": "/calendar/v3/users/me/calendarList",
    "method": "GET",
    "queryParams": { "maxResults": "{maxResults}", "fields": "items(id,summary,primary)" },
    "authType": "oauth2",
    "oauthScopes": ["https://www.googleapis.com/auth/calendar.calendarlist.readonly"],
    "oauthProviderKey": "google_workspace"
  }'::jsonb,
  'platform',
  'platform',
  'calendar',
  '["google", "calendar", "oauth2", "platform"]'::jsonb,
  'google-calendar',
  '1.0.0'
)
ON CONFLICT (tool_id) DO UPDATE SET
  name = EXCLUDED.name,
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  schema = EXCLUDED.schema,
  api_spec = EXCLUDED.api_spec,
  visibility = EXCLUDED.visibility,
  owner_type = EXCLUDED.owner_type,
  category = EXCLUDED.category,
  tags = EXCLUDED.tags,
  icon = EXCLUDED.icon,
  version = EXCLUDED.version,
  updated_at = timezone('utc', now())
WHERE tool.owner_type = 'platform' AND tool.name = EXCLUDED.name;

-- The model proposes a write. Approval comes from the authenticated user's review.
UPDATE tool SET schema = jsonb_set(
  schema #- '{function,parameters,properties,confirmed}',
  '{function,parameters,required}',
  (schema #> '{function,parameters,required}') - 'confirmed'
)
WHERE owner_type = 'platform' AND api_spec->>'authType' = 'oauth2'
  AND (schema #> '{function,parameters,required}') ? 'confirmed';

-- Keep tool instructions consistent with the schema for existing clients.
UPDATE tool SET schema = jsonb_set(schema, '{function,description}', to_jsonb(
  regexp_replace(schema #>> '{function,description}',
    '(, then| and|[.]) set confirmed=true.*$', '. Agent Commons asks the user to review this action in chat.', 'i')
))
WHERE owner_type = 'platform' AND api_spec->>'authType' = 'oauth2'
  AND schema #>> '{function,description}' ILIKE '%confirmed=true%';

-- Disabled assignments remain disabled. Existing enabled assignments default
-- to review for writes and automatic for reads until the owner chooses a mode.
ALTER TABLE agent_tool ADD COLUMN IF NOT EXISTS approval_mode text
  CHECK (approval_mode IN ('request', 'automatic'));
ALTER TABLE mcp_tool ADD COLUMN IF NOT EXISTS approval_mode text NOT NULL DEFAULT 'request'
  CHECK (approval_mode IN ('never', 'request', 'automatic'));

CREATE TABLE IF NOT EXISTS connector_review (
  review_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  connection_id uuid REFERENCES oauth_connection(connection_id) ON DELETE CASCADE,
  assignment_id uuid REFERENCES agent_tool(id) ON DELETE CASCADE,
  mcp_tool_id uuid REFERENCES mcp_tool(mcp_tool_id) ON DELETE CASCADE,
  CHECK ((mcp_tool_id IS NULL AND connection_id IS NOT NULL AND assignment_id IS NOT NULL)
      OR (mcp_tool_id IS NOT NULL AND connection_id IS NULL AND assignment_id IS NULL)),
  payload jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
CREATE INDEX IF NOT EXISTS connector_review_expiry ON connector_review(expires_at);
ALTER TABLE connector_review ENABLE ROW LEVEL SECURITY;

-- Revoking or changing access also discards pending actions. A changed
-- server connection must never inherit an automatic grant for a new target.
CREATE OR REPLACE FUNCTION invalidate_connector_reviews() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'agent_tool' THEN
    DELETE FROM connector_review WHERE assignment_id = NEW.id;
  ELSIF TG_TABLE_NAME = 'mcp_server' THEN
    DELETE FROM mcp_tool WHERE server_id = NEW.server_id;
  ELSE
    DELETE FROM connector_review WHERE mcp_tool_id = NEW.mcp_tool_id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER agent_tool_review_reset
AFTER UPDATE OF is_enabled, approval_mode ON agent_tool FOR EACH ROW
EXECUTE FUNCTION invalidate_connector_reviews();
CREATE OR REPLACE TRIGGER mcp_tool_review_reset
AFTER UPDATE OF approval_mode ON mcp_tool FOR EACH ROW
EXECUTE FUNCTION invalidate_connector_reviews();
CREATE OR REPLACE TRIGGER mcp_connection_review_reset
AFTER UPDATE OF connection_config ON mcp_server FOR EACH ROW
WHEN (OLD.connection_config IS DISTINCT FROM NEW.connection_config)
EXECUTE FUNCTION invalidate_connector_reviews();
