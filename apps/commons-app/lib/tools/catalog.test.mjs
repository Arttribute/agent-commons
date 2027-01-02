import test from "node:test";
import assert from "node:assert/strict";
import { buildToolCatalog, setupItem } from "./catalog.ts";
import { canRequestInboxSummary, canUseAction } from "../agent-setup.ts";

const google = "https://www.googleapis.com/auth/";
const connection = (scope, connectionId = "first") => ({
  providerKey: "google_workspace", connectionId, scopes: [google + scope],
});
function catalog(...connections) {
  return buildToolCatalog({
    providers: ["google_workspace", "github"].map((providerKey) => ({ providerKey, isActive: true })),
    connections, staticTools: [], userTools: [], mcpServers: [], agents: [], workflows: [],
  });
}

test("a send-only account cannot read messages or grant access to other Google products", () => {
  const items = catalog(connection("gmail.send"));
  const gmail = items.find((item) => item.id === "google:gmail");
  assert.equal(gmail.status, "connected");
  assert.equal(canUseAction(gmail, { name: "google_gmail_search_messages" }), false);
  assert.equal(canUseAction(gmail, { name: "google_gmail_send_message" }), true);
  assert.equal(items.find((item) => item.id === "google:drive").status, "available");
});

test("returning to chat requires both enabled inbox actions before offering summaries", () => {
  const gmail = catalog(connection("gmail.readonly")).find(item => item.id === "google:gmail");
  const names = ["google_gmail_search_messages", "google_gmail_get_message", "google_gmail_send_message"];
  gmail.tools = names.map(name => ({ toolId: name, name }));
  const assignments = names.map(toolId => ({ toolId, isEnabled: true }));
  assert.equal(canRequestInboxSummary(gmail, assignments), true);
  assert.equal(canRequestInboxSummary(gmail, assignments.slice(1)), false);
  assignments[1].isEnabled = false;
  assert.equal(canRequestInboxSummary(gmail, assignments), false);
  assignments[1].isEnabled = true;
  assert.equal(canRequestInboxSummary({ ...gmail, pendingScopes: [google + "gmail.readonly"] }, assignments), false);
});

test("permissions follow one account and exclude revoked access", () => {
  const items = catalog({ ...connection("gmail.modify"), status: "revoked" },
    connection("gmail.readonly"), connection("gmail.send", "second"));
  const gmail = items.find((item) => item.id === "google:gmail");
  assert.equal(gmail.oauthConnectionId, "first");
  assert.deepEqual(gmail.grantedScopes, [google + "gmail.readonly"]);
});

test("available scopes cover implemented actions without asking for full Drive or Gmail access", () => {
  const items = catalog();
  const scopes = items.filter((item) => item.category === "google_workspace").flatMap((item) => item.oauthScopes);
  assert.deepEqual(scopes.sort(), ["gmail.send", "gmail.readonly", "spreadsheets.readonly",
    "meetings.space.settings", "meetings.space.created", "meetings.space.readonly",
    "drive.metadata.readonly", "calendar.events.owned.readonly", "calendar.calendarlist.readonly", "calendar.events.owned"]
    .map((key) => google + key).sort());
  assert.deepEqual(items.find((item) => item.id === "oauth:github").oauthScopes, ["read:user", "repo"]);
  assert.ok(items.filter((item) => item.id.startsWith("mcp:") && item.mcpTemplate).every(({ mcpTemplate }) =>
    mcpTemplate.connectionType === "streamable-http" && mcpTemplate.url.startsWith("https://")));
});

test("unlinked Workspace products can start identity-only and local blocks override legacy scopes", () => {
  const pendingScopes = [google + "gmail.send", google + "gmail.readonly"];
  const base = { providers: [{ providerKey: "google_workspace", isActive: true, pendingScopes }],
    connections: [], staticTools: [], userTools: [], mcpServers: [], agents: [], workflows: [] };
  const gmail = buildToolCatalog(base).find(item => item.id === "google:gmail");
  assert.equal(gmail.supportsWorkspacePermissions, false);
  assert.equal(gmail.actionLabel, "Connect Google");
  assert.equal(new URL(gmail.connectUrl, "https://www.agentcommons.io").searchParams.get("scopes"), "openid email");
  const account = { ...connection("gmail.modify"), disabledScopes: [google + "gmail.readonly"], coveredScopes: pendingScopes };
  const updated = buildToolCatalog({ ...base, providers: [{ ...base.providers[0], supportsWorkspacePermissions: true, pendingScopes: [] }], connections: [account] })
    .find(item => item.id === "google:gmail");
  assert.equal(updated.supportsWorkspacePermissions, true);
  assert.equal(canUseAction(updated, { name: "google_gmail_send_message" }), true);
  assert.equal(canUseAction(updated, { name: "google_gmail_get_message" }), false);
  assert.equal(canUseAction(updated, { name: "google_gmail_search_messages" }), false);
});

test("pending scopes stay out of connect links and pause actions even on older grants", () => {
  const pendingScopes = ["gmail.send", "gmail.readonly", "drive.metadata.readonly", "spreadsheets.readonly",
    "meetings.space.created", "meetings.space.readonly", "calendar.events.owned", "calendar.events.owned.readonly"].map((key) => google + key);
  const items = buildToolCatalog({
    providers: [{ providerKey: "google_workspace", isActive: true, pendingScopes }],
    connections: [connection("gmail.send")], staticTools: [], userTools: [], mcpServers: [], agents: [], workflows: [],
  });
  const gmail = items.find((i) => i.id === "google:gmail");
  assert.equal(gmail.status, "connected");
  assert.equal(gmail.statusLabel, "Google linked");
  assert.equal(canUseAction(gmail, { name: "google_gmail_send_message" }), false);
  assert.equal(canUseAction(gmail, { name: "google_gmail_get_message" }), false);
  assert.equal(canUseAction({ ...gmail, grantedScopes: ["https://mail.google.com/"] },
    { name: "google_gmail_get_message" }), false);
  const drive = items.find((i) => i.id === "google:drive");
  assert.equal(new URL(drive.connectUrl, "https://www.agentcommons.io").searchParams.get("scopes"), "openid email");
  assert.equal(drive.statusLabel, "Google linked");
  const meet = items.find((i) => i.id === "google:meet");
  assert.equal(new URL(meet.connectUrl, "https://www.agentcommons.io").searchParams.get("scopes"), google + "meetings.space.settings");
  assert.deepEqual(meet.pendingScopes, [google + "meetings.space.created", google + "meetings.space.readonly"]);
  const cal = items.find((i) => i.id === "google:calendar");
  const existing = { ...cal, status: "connected", grantedScopes: [google + "calendar"] };
  assert.equal(canUseAction(existing, { name: "google_calendar_list_calendars" }), true);
  assert.equal(canUseAction(existing, { name: "google_calendar_list_events" }), false);
  assert.equal(canUseAction(existing, { name: "google_calendar_create_event" }), false);
  assert.equal(new URL(cal.connectUrl, "https://www.agentcommons.io").searchParams.get("scopes"),
    google + "calendar.calendarlist.readonly");
});

test("documentation presets point to public discovery endpoints without credentials or account scopes", () => {
  const items = catalog();
  for (const [id, url] of Object.entries({
    "mcp:deepwiki": "https://mcp.deepwiki.com/mcp",
    "mcp:microsoft-learn": "https://learn.microsoft.com/api/mcp",
    "mcp:aws-knowledge": "https://knowledge-mcp.global.api.aws",
    "mcp:cloudflare-docs": "https://docs.mcp.cloudflare.com/mcp",
  })) {
    const item = items.find((item) => item.id === id);
    assert.equal(item.status, "available");
    assert.equal(item.connectionMode, "mcp");
    assert.deepEqual(item.mcpTemplate, { connectionType: "streamable-http", url });
    assert.equal(item.oauthScopes, undefined);
    assert.equal(item.connectUrl, undefined);
    assert.match(item.description, /receives/);
  }
});

test("Linear is bound to its credential field and official endpoint, regardless of custom labels", () => {
  const linear = (server) => buildToolCatalog({
    providers: [], connections: [], staticTools: [], userTools: [], agents: [], workflows: [],
    mcpServers: [{ name: "Linear", status: "connected", toolsCount: 2, ...server }],
  }).find((item) => item.id === "mcp:linear");
  assert.equal(linear({}).status, "available");
  assert.equal(linear({ presetId: "mcp:linear" }).status, "connected");
  assert.deepEqual(linear({}).mcpTemplate, {
    connectionType: "streamable-http", url: "https://mcp.linear.app/mcp", credential: "linear",
  });
});

test("Slack and Canva only offer the scopes used by the account and implemented actions", () => {
  const items = catalog();
  assert.deepEqual(items.find((i) => i.id === "oauth:slack").oauthScopes, ["channels:read", "chat:write"]);
  assert.deepEqual(items.find((i) => i.id === "oauth:canva").oauthScopes, ["profile:read", "design:meta:read", "design:content:write"]);
});

test("meeting setup stays distinct from remote MCP and a display name cannot spoof access", () => {
  const inputs = { providers: [], connections: [], staticTools: [], userTools: [], agents: [], workflows: [] };
  for (const provider of ["fireflies", "otter", "tldv", "granola", "recall"]) {
    const id = "meeting:" + provider;
    const server = { name: provider, status: "connected", toolsCount: 2 };
    const item = buildToolCatalog({ ...inputs, mcpServers: [server] }).find(i => i.id === id);
    assert.equal(item.status, "available");
    assert.equal(item.mcpTemplate.connectionType, "meeting-api");
    assert.equal(item.mcpTemplate.meetingProvider, provider);
    assert.equal(item.mcpTemplate.apiKey, undefined);
    const linked = buildToolCatalog({ ...inputs, mcpServers: [{ ...server, presetId: id }] });
    assert.equal(linked.find(i => i.id === id).status, "connected");
  }
});

test("channel presets are private, do not contain webhook secrets, and have no broad workspace scopes", () => {
  for (const [service, url] of [["slack", "https://hooks.slack.com"], ["discord", "https://discord.com"]]) {
    const entry = catalog().find((item) => item.id === `channel:${service}`);
    assert.deepEqual(entry.mcpTemplate, { connectionType: "channel-webhook", url, credential: service });
    assert.equal(entry.connectUrl, undefined);
    assert.equal(entry.oauthScopes, undefined);
  }
});

test("old links offer the working HubSpot and Slack routes without faking permissions", () => {
  const available = (...names) => buildToolCatalog({
    providers: names.map(providerKey => ({ providerKey, isActive: true })),
    connections: [], mcpServers: [], agents: [], workflows: [], staticTools: [], userTools: [],
  });
  const limited = available("hubspot_mcp");
  assert.equal(setupItem(limited, "oauth:slack").id, "channel:slack");
  assert.equal(setupItem(limited, "oauth:hubspot").id, "oauth:hubspot-mcp");
  for (const id of ["oauth:instagram", "oauth:canva", "oauth:x", "oauth:slack", "oauth:hubspot"]) {
    const disabled = limited.find(i => i.id === id);
    assert.equal(disabled.status, "needs_configuration");
    assert.notEqual(disabled.statusLabel, "Needs setup");
    assert.equal(disabled.connectUrl, undefined);
    assert.equal(disabled.verified, false);
  }
  const native = available("slack", "hubspot", "hubspot_mcp");
  assert.equal(setupItem(native, "oauth:slack").id, "oauth:slack");
  assert.equal(setupItem(native, "oauth:hubspot").id, "oauth:hubspot");
  assert.equal(setupItem(available(), "oauth:hubspot").status, "needs_configuration");
});

test("Higgsfield uses only the dedicated private API connection", () => {
  const entry = catalog().find(i => i.id === "media:higgsfield");
  assert.equal(entry.mcpTemplate.connectionType, "higgsfield-api");
  assert.equal(entry.connectUrl, undefined);
  assert.equal(entry.status, "available");
});

test("direct meeting setup never requests every grant by default or mistakes a disabled account for an available one", () => {
  for (const key of ["zoom", "teams"]) {
    const id = "oauth:" + key;
    const disabled = catalog().find(i => i.id === id);
    assert.equal(disabled.status, "needs_configuration");
    assert.match(disabled.statusLabel, /pending/);
    const item = buildToolCatalog({
      providers: [{ providerKey: key, isActive: true }], connections: [], staticTools: [], userTools: [],
      mcpServers: [], agents: [], workflows: [],
    }).find(i => i.id === id);
    assert.equal(item.status, "available");
    assert.equal(item.oauthScopes.length, 3);
    assert.equal(item.connectUrl, undefined);
  }
});
