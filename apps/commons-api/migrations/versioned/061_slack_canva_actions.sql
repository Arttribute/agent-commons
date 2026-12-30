-- Owner-scoped OAuth actions. Neither connector is enabled without its own
-- environment credentials. Use the standard single-use action review path.
INSERT INTO tool (tool_id, name, display_name, description, schema, api_spec, visibility, owner_type, category, tags, icon, version)
VALUES
(
  '9cbb0fbc-b1cd-44b7-ac3e-9d1dc436acf0',
  'slack_list_channels', 'Slack: List public channels',
  'List up to 50 public Slack channel names and IDs without reading messages.',
  '{
    "type": "function",
    "function": {
      "name": "slack_list_channels",
      "description": "List up to 50 public Slack channel names and IDs without reading messages.",
      "parameters": {
        "type": "object",
        "properties": {},
        "required": [],
        "additionalProperties": false
      }
    }
  }'::jsonb,
  '{
    "authType": "oauth2",
    "oauthProviderKey": "slack",
    "oauthScopes": [
      "channels:read"
    ],
    "baseUrl": "https://slack.com",
    "method": "GET",
    "path": "/api/conversations.list",
    "queryParams": {
      "types": "public_channel",
      "exclude_archived": "true",
      "limit": "50"
    }
  }'::jsonb,
  'platform', 'platform', 'productivity', '["slack","oauth2","read"]'::jsonb, 'message-square', '1.0.0'
),
(
  '9cbb0fbc-b1cd-44b7-ac3e-9d1dc436acf1',
  'slack_post_message', 'Slack: Post a message',
  'Post plain text to one Slack channel the bot has joined. Use a channel ID and review the exact message.',
  '{
    "type": "function",
    "function": {
      "name": "slack_post_message",
      "description": "Post plain text to one Slack channel the bot has joined. Use a channel ID and review the exact message.",
      "parameters": {
        "type": "object",
        "properties": {
          "channel": {
            "type": "string",
            "pattern": "^C[A-Z0-9]{8,31}$",
            "description": "The selected Slack channel ID"
          },
          "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          }
        },
        "required": [
          "channel",
          "text"
        ],
        "additionalProperties": false
      }
    }
  }'::jsonb,
  '{
    "authType": "oauth2",
    "oauthProviderKey": "slack",
    "oauthScopes": [
      "chat:write"
    ],
    "baseUrl": "https://slack.com",
    "method": "POST",
    "path": "/api/chat.postMessage",
    "bodyTransform": "slackChannelMessage",
    "requiresConfirmation": true
  }'::jsonb,
  'platform', 'platform', 'productivity', '["slack","oauth2","write"]'::jsonb, 'message-square', '1.0.0'
),
(
  '9cbb0fbc-b1cd-44b7-ac3e-9d1dc436acf2',
  'canva_search_designs', 'Canva: Search my designs',
  'Find your own Canva designs by a search term. Returns titles and IDs only.',
  '{
    "type": "function",
    "function": {
      "name": "canva_search_designs",
      "description": "Find your own Canva designs by a search term. Returns titles and IDs only.",
      "parameters": {
        "type": "object",
        "properties": {
          "query": {
            "type": "string",
            "minLength": 1,
            "maxLength": 255
          }
        },
        "required": [
          "query"
        ],
        "additionalProperties": false
      }
    }
  }'::jsonb,
  '{
    "authType": "oauth2",
    "oauthProviderKey": "canva",
    "oauthScopes": [
      "design:meta:read"
    ],
    "baseUrl": "https://api.canva.com",
    "method": "GET",
    "path": "/rest/v1/designs",
    "queryParams": {
      "query": "{query}",
      "ownership": "owned"
    }
  }'::jsonb,
  'platform', 'platform', 'productivity', '["canva","oauth2","read"]'::jsonb, 'palette', '1.0.0'
),
(
  '9cbb0fbc-b1cd-44b7-ac3e-9d1dc436acf3',
  'canva_create_design', 'Canva: Create a design',
  'Create a blank Canva design with the selected preset and title.',
  '{
    "type": "function",
    "function": {
      "name": "canva_create_design",
      "description": "Create a blank Canva design with the selected preset and title.",
      "parameters": {
        "type": "object",
        "properties": {
          "preset": {
            "type": "string",
            "enum": [
              "doc",
              "presentation",
              "whiteboard"
            ]
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 255
          }
        },
        "required": [
          "preset",
          "title"
        ],
        "additionalProperties": false
      }
    }
  }'::jsonb,
  '{
    "authType": "oauth2",
    "oauthProviderKey": "canva",
    "oauthScopes": [
      "design:content:write"
    ],
    "baseUrl": "https://api.canva.com",
    "method": "POST",
    "path": "/rest/v1/designs",
    "bodyTransform": "canvaBlankDesign",
    "requiresConfirmation": true
  }'::jsonb,
  'platform', 'platform', 'productivity', '["canva","oauth2","write"]'::jsonb, 'palette', '1.0.0'
);
