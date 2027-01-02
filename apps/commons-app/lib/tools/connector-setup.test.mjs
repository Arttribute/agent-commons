import test from "node:test";
import assert from "node:assert/strict";
import { chatAccessTab, connectorSetups, customizeToolsUrl, setupNames } from "./connector-setup.ts";
import { buildToolCatalog } from "./catalog.ts";

test("Copilot can open only built-in catalog forms and cannot prefill secrets or grants", () => {
  const agentId = "66c15f4d-b8ff-4ec8-8bb3-52aa42062be2";
  const value = { connectorSetup: { catalogId: "channel:discord", agentId, url: "https://example.org", approvalMode: "automatic" } };
  assert.deepEqual(connectorSetups([
    value, { toolData: JSON.stringify(value) }, { connectorSetup: { catalogId: "constructor" } },
    { connectorSetup: { catalogId: "oauth:x", agentId: "../../agent" } }, "unrelated",
  ]), [{ catalogId: "channel:discord", agentId }]);
  const catalog = buildToolCatalog({ providers: [], connections: [], staticTools: [], userTools: [], mcpServers: [], agents: [], workflows: [] });
  for (const key of Object.keys(setupNames)) assert.ok(catalog.some(item => item.id === key), key);
});

test("in-chat access opens the specific agent after linking, without enabling any action", () => {
  const item = { connectionMode: "oauth", category: "google_workspace", tools: [{ name: "search" }], status: "available" };
  assert.equal(chatAccessTab(item, "agent-1"), "account");
  const identity = { ...item, oauthConnectionId: "google" };
  assert.equal(chatAccessTab(identity, "agent-1"), "account");
  assert.equal(chatAccessTab({ ...identity, pendingScopes: ["gmail.readonly"] }, "agent-1"), "agent");
  const linked = { ...identity, status: "connected" };
  assert.equal(chatAccessTab(linked), "account");
  assert.equal(chatAccessTab(linked, "agent-1"), "agent");
  assert.equal(chatAccessTab({ ...linked, category: "oauth" }, "agent-1"), "agent");
  assert.equal(chatAccessTab({ ...linked, tools: [] }, "agent-1"), "account");
  assert.equal(chatAccessTab({ ...linked, status: "needs_configuration" }, "agent-1"), "account");
  assert.deepEqual(item.tools, [{ name: "search" }]);
});

test("the Gmail card explains pending inbox access only when that permission is blocked", () => {
  const gmail = { connectorSetup: { catalogId: "google:gmail" } };
  const pendingPermissions = ["https://www.googleapis.com/auth/gmail.readonly"];
  assert.equal(connectorSetups([{ toolData: JSON.stringify({ ...gmail, pendingPermissions }) }])[0].inboxReadPending, true);
  assert.equal(connectorSetups([{ ...gmail, pendingPermissions: ["https://www.googleapis.com/auth/gmail.send"] }])[0].inboxReadPending, undefined);
  assert.equal(connectorSetups([{ connectorSetup: { catalogId: "google:calendar" }, pendingPermissions }])[0].inboxReadPending, undefined);
});

test("Studio redirects keep one supported setup and discard unrelated OAuth parameters", () => {
  const tools = "/studio/customize/tools";
  for (const id of Object.keys(setupNames)) {
    assert.equal(customizeToolsUrl(`?code=example&app=${id}&state=example`),
      `${tools}?app=${encodeURIComponent(id)}`);
  }
  for (const query of ["", "?app=constructor", "?app=//example.com", "?app=oauth:x&app=oauth:github"]) {
    assert.equal(customizeToolsUrl(query), tools);
  }
});

test("social profiles never reuse a personal X connection", () => {
  const catalog = buildToolCatalog({ providers: [{ providerKey: "x", isActive: true }],
    connections: [{ providerKey: "x", connectionId: "user", scopes: ["tweet.write"] }],
    staticTools: [], userTools: [], mcpServers: [], agents: [], workflows: [] });
  const x = catalog.find(item => item.id === "oauth:x");
  assert.equal(x.oauthConnectionId, undefined);
  assert.equal(x.connectUrl, undefined);
  assert.deepEqual(x.grantedScopes, []);
  assert.deepEqual(x.tools, []);
});
