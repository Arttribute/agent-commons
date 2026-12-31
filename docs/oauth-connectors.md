# OAuth connectors

Agent Commons uses one platform OAuth app per provider and environment. Users
authorize that app in the browser; `commons-api` encrypts access, refresh, and
OIDC tokens with `TOOL_KEY_ENCRYPTION_MASTER`. Tool calls resolve the initiating
user's connection, refresh expiring tokens when possible, and inject the access
token only into the provider request.

## Supported providers

| Provider         | Runtime credentials                                    | Callback path                          | Notes                                                                                                         |
| ---------------- | ------------------------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Google Workspace | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | `/api/oauth/callback/google_workspace` | Request offline access. Sensitive Gmail and Workspace scopes may require Google verification.                 |
| HubSpot MCP      | `HUBSPOT_MCP_CLIENT_ID`, `HUBSPOT_MCP_CLIENT_SECRET` | `/api/oauth/callback/hubspot_mcp` | Register a HubSpot MCP connector, with PKCE; tools follow the account’s permissions. |
| HubSpot          | `HUBSPOT_OAUTH_CLIENT_ID`, `HUBSPOT_OAUTH_CLIENT_SECRET` | `/api/oauth/callback/hubspot` | Native CRM tools use OAuth, refresh expiring tokens, and require confirmation for writes. |
| GitHub           | `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | `/api/oauth/callback/github`           | Uses a GitHub OAuth App. Its normal access token has no refresh token and is tested directly against `/user`. Native tools cover profiles, repositories, issues, and pull requests. |
| Slack            | `SLACK_OAUTH_CLIENT_ID`, `SLACK_OAUTH_CLIENT_SECRET`   | `/api/oauth/callback/slack`            | Configure bot scopes and the redirect URL in the Slack app. Token rotation is supported.                      |
| Canva            | `CANVA_OAUTH_CLIENT_ID`, `CANVA_OAUTH_CLIENT_SECRET`   | `/api/oauth/callback/canva`            | Enable Authorization Code with PKCE.                                                                          |
| Zoom | `ZOOM_OAUTH_CLIENT_ID`, `ZOOM_OAUTH_CLIENT_SECRET` | `/api/oauth/callback/zoom` | User-managed Zoom General App. Separate development and release grants. |
| Microsoft Teams | `TEAMS_OAUTH_CLIENT_ID`, `TEAMS_OAUTH_CLIENT_SECRET` | `/api/oauth/callback/teams` | Entra web app, organizational accounts, delegated Graph permissions. |
| Instagram        | `INSTAGRAM_OAUTH_CLIENT_ID`, `INSTAGRAM_OAUTH_CLIENT_SECRET` | `/api/oauth/callback/instagram` | Use Instagram Login with a Professional account and reviewed content publishing access. |
| X                | `X_OAUTH_CLIENT_ID`, `X_OAUTH_CLIENT_SECRET`           | `/api/oauth/callback/x`                | Enable OAuth 2.0 Authorization Code with PKCE and offline access.                                             |

Use separate provider apps for staging and production. Register the exact HTTPS
callback on each app:

```text
https://staging.agentcommons.io/api/oauth/callback/github
https://www.agentcommons.io/api/oauth/callback/github
```

Replace `github` with the callback path in the table for other providers.
Localhost may use HTTP:

```text
http://localhost:3000/api/oauth/callback/github
```

## Local setup

1. Set `TOOL_KEY_ENCRYPTION_MASTER` to a stable 32-byte key. Changing it makes
   existing encrypted provider secrets and user tokens unreadable.
2. Set both credential variables for every provider being enabled. A
   half-configured provider is ignored.
3. Set `APP_ORIGIN` to the web origin.
4. Apply `pnpm --filter commons-api migrate`.
5. Start the API. Startup creates or updates provider records and encrypts
   their client secrets.

## AWS setup

Add the provider credentials to the environment's runtime secret, then set the
matching CodeBuild flag:

```text
GOOGLE_OAUTH_ENABLED=true
HUBSPOT_MCP_ENABLED=true
HUBSPOT_OAUTH_ENABLED=true
GITHUB_OAUTH_ENABLED=true
SLACK_OAUTH_ENABLED=true
CANVA_OAUTH_ENABLED=true
X_OAUTH_ENABLED=false
INSTAGRAM_OAUTH_ENABLED=false
```

Flags default to `false` so environments without an optional provider key still
deploy. Storing credentials alone does not register a new HubSpot app in the API.
For an existing installation, disabling credentials on a new task does not revoke
previous grants. Disable the saved provider and revoke those grants as well. `APP_ORIGIN` defaults to the production or staging web domain and can
be overridden in CodeBuild.

## Google verification

Google warns against requesting new unverified scopes on a public site.
The API uses its configured app origin to enforce the production scope list
in `src/oauth/connector-policy.ts`. Sign-in and listing calendar names are
available. Existing grants can still be used and disconnected. New sensitive
and restricted grants are available for the staged verification walkthrough.
After Google approves specific permissions, add those exact scopes to
`publicWorkspaceScopes` through staging, update the policy tests and verify
the provider's `pendingScopes` field in production after promotion.
See [Google's guidance for changed scopes](https://support.google.com/cloud/answer/13464018).

### Workspace results during processor review

Google Workspace requires a one-use decision in a private agent chat.
Disabled actions stay off. Earlier automatic grants and enabled assignments
without a saved mode resolve to Request. The API rejects new automatic
assignments. The separate local-model catalog and direct invocation route
exclude Workspace. Unattended workflows cannot run these actions.
The owner can open a read result locally in the chat component.
The original user prompt and tool inputs can still reach the model and history.

Keep the processing restriction independent of Google scope verification.
Before any future change, document permitted model routes, storage and
deletion, recheck the [Google AI guidance](https://support.google.com/cloud/answer/13463817?hl=en)
and require fresh opt-in for previously automatic assignments.

## Account and agent access

Select account permissions in Studio → Tools. Then enable individual actions in
agent setup or Studio. A connected account alone does not authorize an agent.
Provider data may reach the selected model and be retained in chat history.
Use only synthetic test data for demonstrations. The API skips the separate
tool execution log for connected actions.

- An OAuth agent action requires a private session owned by the agent owner
  and an enabled assignment. Never blocks the action. Request opens a one-time
  review in private chat, including for reads. Automatic permits execution
  without a prompt. Only choose it for trusted actions. An agent workflow
  cannot grant itself approval by setting `confirmed`. Requests expire in ten
  minutes and store encrypted inputs. Changing the assignment invalidates
  pending requests. Existing grants default to Request for writes and Automatic
  for reads. New OAuth assignments start off in the picker.
- GitHub profile access uses `read:user`. The optional `repo` permission gives
  broad read and write access to public and private repositories. Start with
  the profile and use an isolated test repository for the remaining checks.
- Gmail search and retrieval use `gmail.readonly` and sending uses `gmail.send`.
  Calendar uses `calendar.calendarlist.readonly`, `calendar.events.owned.readonly`
  and `calendar.events.owned`. Drive search uses `drive.metadata.readonly` and Sheets
  reads use `spreadsheets.readonly`. Google also supplies identity via `openid`
  and `email`. All four tools share one grant. Keep testing in a separate
  Google project. Review [restricted scope requirements](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification)
  before requesting public access.
- Cloud MCP presets connect the chosen agent to DeepWiki, Microsoft Learn,
  [AWS Knowledge](https://awslabs.github.io/mcp/servers/aws-knowledge-mcp-server)
  or [Cloudflare Docs](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/)
  using HTTPS. These presets need no account credentials. The host receives
  approved inputs. Keep private resource names and secrets out of queries.
  A custom endpoint should be trusted to receive tool arguments.
  Use its separate credential field. New or replaced configurations are
  encrypted. Re-save legacy configurations and rotate any old credentials.
  A remote MCP server controls what its tools do. Its actions default to
  Request. Expand Action approvals under the agent’s MCP server to change
  each action individually. Changing the server endpoint resets discovery.

## Channel connections and Linear

Use an agent’s Tools panel or Customize → Tools.

- **Discord** and **Slack channel** use an incoming webhook for a single destination.
  Follow the [Discord](https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks)
  or [Slack](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/)
  instructions. Use a text channel. Paste the URL only in the masked field and
  give each channel a distinct label. The label is for display. Check the actual
  destination in the provider before approving any message. The app validates
  the URL format locally and never sends a test message during setup.
- Each connection has two actions, post and reply in a thread. They start on
  Request. Test Decline first. Approval sends to that webhook. For replies,
  provide a Discord thread ID or a Slack parent message timestamp.
  Remove the connection and revoke the webhook in the provider when finished.
  No channel history, user login tokens or bot passwords are needed.
- **Linear** uses the [official remote server](https://linear.app/docs/mcp).
  Use a separate limited key per agent. Start with read permission and
  the smallest set of teams. Set unrelated actions to Never and revoke the
  key in Linear when decommissioning an agent.

The API binds MCP presets to exact endpoints. New and existing custom labels
cannot authenticate a preset. A channel uses a private, in-process MCP server
so discovery, encrypted storage and review are shared with other agent tools.
Only the posting action contacts the provider. Never paste a URL or key into
chat, logs or an issue.

The separate Slack OAuth connector lists public channels and can post via
the installed bot. It requests `channels:read` and `chat:write`. The Canva
connector requests profile, design metadata and design writing access for
searching owned designs and creating blank designs. Both require approved
provider applications and runtime credentials before they can be used.

## End-to-end smoke test

For each provider:

1. Open Studio → Tools and select the provider.
2. Review scopes, connect, approve consent, and verify the browser returns to
   Studio with the provider marked Connected.
3. Run `agc connections list`, then `agc connections test <connection-id>`, or
   execute a provider-backed tool.
4. For GitHub, list repositories with an agent, then verify that issue and pull
   request creation pauses for explicit confirmation. Export a code project and
   verify the repository and files were created. The requested `repo` scope is
   needed for the default private export.
5. Disconnect the account in the tool permission panel. Confirm the provider
   grant is revoked remotely when supported and the local encrypted tokens are
   deleted.

Also test a denied consent, an expired state (wait more than ten minutes), and a
reconnect that adds scopes. Previously granted scopes remain until the account
is disconnected because most providers do not support reducing an existing
grant through incremental authorization.

## HubSpot staging acceptance

The two options use separate platform applications. End users connect by approving
HubSpot's browser consent screen; they do not enter API keys.

For MCP, register an **Agent Commons Staging** connector in HubSpot Development →
MCP Connectors with the redirect URL
`https://staging.agentcommons.io/api/oauth/callback/hubspot_mcp`. Store its client
ID and secret under `HUBSPOT_MCP_CLIENT_ID` and `HUBSPOT_MCP_CLIENT_SECRET` in the
staging runtime secret, then set CodeBuild `HUBSPOT_MCP_ENABLED=true`. MCP requires
PKCE and uses its published authorization server metadata at
`https://mcp.hubspot.com/.well-known/oauth-authorization-server`.

For the managed MCP connector, authorize the HubSpot account in Tools. The
API checks both the HubSpot account and user IDs returned by the token endpoint.
It verifies the new grant with a read-only tool listing on HubSpot’s MCP server.
Only a successful response can establish the connection. No record is read.
The same account and user must match when refreshing the connection. Select
an agent under **Agent approvals** and choose **Add HubSpot to this agent**.
Discovery lists action definitions without calling a CRM operation. The
agent stores a private, encrypted reference to the owner’s connection. A new
transport resolves the current grant at invocation. Each action starts on Request.
Use Never to disable an action completely. Automatic lets the agent send inputs
and receive results without further approval. Tool changes require a new review.
Remove the old agent connection before attaching a different account.

For native CRM, register an OAuth app with redirect URL
`https://staging.agentcommons.io/api/oauth/callback/hubspot` and scopes `oauth`,
`crm.objects.contacts.read`, and `crm.objects.contacts.write`. Store the two
`HUBSPOT_OAUTH_*` credentials and enable its deployment flag.

Start in the staging web app. Connect, approve access to a test account, check
its connection status, and for MCP run `get_user_details` to discover account
permissions. Search an existing disposable test contact, create an approved
note, read it back, test expired-token refresh, then disconnect and verify that
further calls are blocked. Repeat with Desktop Private Local using its Connected
Apps selection. Only approved connector requests cross the network; local chat
inference remains local. Configure separate production apps after staging passes.

## Social account registration and release

Use [the Studio guide](https://docs.agentcommons.io/docs/guides/connections)
and [the API reference](https://docs.agentcommons.io/docs/connectors) for
end-user setup. A provider registration is separate from each agent’s grant.

1. Create separate staging and production registrations. Register exactly
   `https://staging.agentcommons.io/api/oauth/callback/instagram` and
   `https://www.agentcommons.io/api/oauth/callback/instagram` in their respective
   apps. Use the same paths ending in `/x` for X. Store only OAuth client
   credentials in the matching runtime secret. Leave the build flags off
   until the platform, privacy and billing requirements have been reviewed.
2. For [Instagram Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login/),
   have the business administrator configure an Instagram app with a test
   Professional profile, valid support, privacy and deletion details and
   the registered callback. Request `instagram_business_basic` and
   `instagram_business_content_publish`. Complete the required app review
   before external access. Use the short-lived token and reconnect at expiry.
   The application does not send a client secret in an exchange URL.
3. For [X OAuth](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token),
   configure a confidential web app with PKCE. Check the account’s pricing
   and spending controls before enabling it. A dedicated grant requests
   `users.read`, `tweet.read`, `tweet.write` and `offline.access`.
   The owner must set the automated label and link the managing account.
   Only the bio disclosure and profile identity are checked through the API.
4. With a consenting test operator, confirm that a missing bio label blocks
   Request, Automatic is unavailable and rejection makes no publishing call.
   For an authorized public test verify the prefix, target profile and exact
   content. Inspect a test post on the provider before attempting another
   publish after a timeout. Confirm that disabling or removing the connection
   cancels pending drafts.
5. Enable `INSTAGRAM_OAUTH_ENABLED` or `X_OAUTH_ENABLED` only for cleared
   environments. Check the API gateway with a signed-in owner after release.
   To shut down an existing provider, disable the stored provider and revoke
   grants as well as removing its build flag. A transfer or deletion removes
   local access. An operator can also revoke access at the provider.

## Commons Copilot

`prepareConnector` is restricted to private owner sessions with the default
system Copilot. It returns a built-in catalog ID, optional owned agent ID,
availability and a Studio link. Connection secrets, OAuth URLs, labels from
provider accounts and review decisions stay out of tool output. The web app
resolves setup controls from the signed-in catalog. Adding a connector means
updating the API’s `copilot-connectors.ts`, the web `connector-setup.ts`
allowlist, provider instructions and both test sets.

## Direct meeting clients

Use exact HTTPS callback URLs for staging and production. Store each client in
the matching environment’s AWS runtime secret. Enable only that environment’s
`ZOOM_OAUTH_ENABLED` or `TEAMS_OAUTH_ENABLED` CodeBuild variable after both
fields exist. Keep production disabled until the corresponding registration
and distribution approvals are in place. Never distribute a Zoom development
client to outside accounts.

- In Zoom Marketplace select user-managed, strict redirect validation and
  strict subdomain checks. Require `user:read:user` and make
  `meeting:read:meeting`, `meeting:write:meeting` and
  `cloud_recording:read:meeting_transcript` optional. Keep recording, SDK
  features and webhooks off. Test with the developer account first.
- Register a Microsoft Entra Web redirect with organizational accounts.
  Request `User.Read` and `offline_access` with PKCE. Add only delegated
  `Calendars.ReadWrite`, `OnlineMeetings.Read` and
  `OnlineMeetingTranscript.Read.All`. Check tenant approval and test calendar
  meeting support with a work or school organizer before enabling production.
  Disconnect locally and remove the consent in Microsoft when decommissioning.
- Use a private future event with no attendees to check creation and lookup.
  Do not enable recording for validation. Use only consented synthetic material
  for transcript tests. Verify that absent scopes, a different connection and
  an agent caller all fail closed.

## Per-agent sign-in for hosted services

The public website serves OAuth client metadata at
`/api/connections/{provider}/client` for `linear`, `granola`, `fireflies`
and `higgsfield`. Otter and tl;dv use separate registered public clients.
The callback is `/api/connections/{provider}/callback` on the same site
(`staging.agentcommons.io` or `www.agentcommons.io`). Keep these paths
and issuer settings aligned across the API, web app and provider.
A change of site requires an update to the registered Otter and tl;dv redirects.
Use the registration endpoints from each issuer’s OAuth metadata. Register
a separate public client per site, with `token_endpoint_auth_method: none`,
the exact callback, authorization code and refresh grants. Only public IDs
belong in `registered-clients.ts`. Keep any registration tokens out of source control.

Open the agent’s Tools page and choose Connect. The authenticated owner
starts OAuth with `POST /api/connections/{provider}/start`. Validate
PKCE, issuer, exact redirect, state, agent ownership and grant storage
on a dedicated test account. Verify that cancelling returns without a
connection, an alternate account cannot access its actions, and deleting
the connection removes its grant. Test only approved read operations on
synthetic data. Never log callbacks, access or refresh tokens, or tool
responses. When revocation is unavailable, remove access at the provider.
