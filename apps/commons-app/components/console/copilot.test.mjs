import test from "node:test";
import assert from "node:assert/strict";
import { developerCopilot } from "./copilot.ts";

const workspace = { name: "Team A", permissions: ["keys.create", "projects.manage", "logs.read"], role: "admin" };
const project = { name: "Weather", environment: "production" };
const page = (path, options = {}) => developerCopilot({
  pathname: "/developers" + path, view: null, moving: false, workspace, project, ...options,
});
const labels = (result) => result.welcome.conversationStarters.map(({ label }) => label);

test("developer sections have short, actionable prompts and a matching route", () => {
  const pages = ["", "/start", "/models", "/models/a/b", "/keys", "/logs", "/usage", "/limits", "/projects", "/team", "/credits", "/billing", "/settings"];
  const greetings = new Set();
  for (const path of pages) {
    const result = page(path);
    const { greeting, conversationStarters } = result.welcome;
    greetings.add(greeting);
    assert.match(result.context.routeName, /^Developers · /);
    assert.ok(conversationStarters.length >= 2 && conversationStarters.length <= 4);
    assert.equal(new Set(labels(result)).size, conversationStarters.length);
    for (const { label, prompt } of conversationStarters) {
      assert.ok(label.length <= 32 && prompt.length > label.length, label);
    }
  }
  assert.equal(greetings.size, pages.length);
  assert.ok(labels(page("")).includes("Make my first API call"));
  assert.ok(labels(page("/logs")).includes("Fix a 401 error"));
  assert.ok(labels(page("/billing")).includes("Compare credits and money"));
  assert.ok(labels(page("/credits")).includes("Explain refills"));
});

test("playground suggestions follow the current tool", () => {
  const kinds = ["chat", "images", "video", "speech", "live", "presence", "agents", "storage", "computers", "checks"];
  const suggestions = kinds.map(kind => labels(page("/play/" + kind))[0]);
  assert.equal(new Set(suggestions).size, kinds.length);
  assert.equal(labels(page("/play/chat"))[0], "Compare two models");
  assert.equal(labels(page("/play/storage"))[0], "Upload a private file");
});

test("workspace views omit the project and switches update the selection", () => {
  const billing = page("/billing");
  assert.equal(billing.subtitle, "Billing · Team A");
  assert.equal(billing.context.developer.project, undefined);
  assert.equal(billing.context.developer.environment, undefined);
  assert.equal(page("/billing", {view: "prices"}).context.routeName, "Developers · Billing · Prices");
  assert.equal(page("/usage", {view: "spending"}).context.routeName, "Developers · Usage · Spending");
  assert.equal(page("/settings", {moving: true}).context.routeName, "Developers · Move project");
  const switched = page("/logs", { project: { name: "Rain", environment: "staging" } });
  assert.deepEqual(switched.context.developer, { workspace: "Team A", role: "admin", project: "Rain", environment: "staging" });
  assert.doesNotMatch(JSON.stringify(switched), /Weather|production/);
});

test("empty and restricted workspaces offer an accessible next step", () => {
  const viewer = { ...workspace, permissions: [], role: "viewer" };
  assert.equal(labels(page("", { workspace: viewer, project: undefined }))[0], "Get project access");
  assert.equal(labels(page("/keys", { workspace: viewer }))[0], "Request key access");
  assert.equal(labels(page("/keys"))[0], "Create an API key");
  assert.doesNotMatch(page("/settings", { moving: true, workspace: viewer }).context.routeName, /Move project/);
});

test("the page context excludes account records and arbitrary filter values", () => {
  const result = page("/logs", {
    workspace: { ...workspace, id: "private-id", billing: "private-balance" },
    project: { ...project, description: "private-description" },
    view: "private-search", request: "private-request", key: "private-key",
  });
  assert.doesNotMatch(JSON.stringify(result), /private-/);
});

test("Logs keeps project API requests separate from workspace agent and workflow activity", () => {
  assert.equal(page("/logs").context.routeName, "Developers · Logs · API requests");
  for (const [view, title, starter] of [
    ["agents", "Agents", "Trace an agent session"],
    ["workflows", "Workflows", "Find a failed step"],
  ]) {
    const logs = page("/logs", { view });
    assert.equal(logs.subtitle, "Logs · " + title + " · Team A");
    assert.equal(logs.context.routeName, "Developers · Logs · " + title);
    assert.equal(logs.context.developer.workspace, "Team A");
    assert.equal(logs.context.developer.role, "admin");
    assert.equal(logs.context.developer.project, undefined);
    assert.equal(logs.context.developer.environment, undefined);
    const changed = page("/logs", { view, workspace: { ...workspace, name: "Team B" } });
    assert.equal(changed.context.developer.workspace, "Team B");
    assert.doesNotMatch(JSON.stringify(changed), /Team A|Weather|production/);
    const denied = page("/logs", { view, workspace: { ...workspace, permissions: [] } });
    assert.equal(labels(denied)[0], "Request log access");
    assert.equal(labels(logs)[0], starter);
    assert.equal(labels(logs).includes("Fix a 401 error"), false);
  }
});
