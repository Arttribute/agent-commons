import test from "node:test";
import assert from "node:assert/strict";
import { buildToolCatalog } from "./catalog.ts";
import { canUseAction } from "../agent-setup.ts";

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
    "drive.metadata.readonly", "calendar.events.owned.readonly", "calendar.calendarlist.readonly", "calendar.events.owned"]
    .map((key) => google + key).sort());
  assert.deepEqual(items.find((item) => item.id === "oauth:github").oauthScopes, ["read:user", "repo"]);
  assert.ok(items.filter((item) => item.mcpTemplate).every(({ mcpTemplate }) =>
    mcpTemplate.connectionType === "streamable-http" && mcpTemplate.url.startsWith("https://")));
});
