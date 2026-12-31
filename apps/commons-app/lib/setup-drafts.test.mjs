import assert from "node:assert/strict";
import { test } from "node:test";
import { nextSetupStep, purposeDraft, readReplies } from "./agent-setup.ts";
import { rankApps, routineLabel, setupDraft } from "./setup-drafts.ts";

const plain = "I’ll help you keep track of unread mail.";
const proposal = {
  description: "Finds time-sensitive mail.",
  instructions: "Flag important messages.\nAsk before acting.",
  apps: ["Gmail"],
  tasks: [{ id: "mail", title: "Check email", description: "Summarize urgent messages", cadence: "weekdays" }],
};
const content = plain + "\n\n```commons-setup\n" + JSON.stringify(proposal) + "\n```";

test("streaming form fields never appear in the summary or become actionable early", () => {
  for (let end = plain.length + 3; end <= content.length; end++) {
    const draft = setupDraft(content.slice(0, end), true);
    assert.equal(draft.summary, plain);
    assert.equal(draft.profile, undefined);
    assert.equal(draft.tasks, undefined);
  }
  const ready = setupDraft(content, false);
  assert.equal(ready.summary, plain);
  assert.deepEqual(ready.profile, { description: proposal.description, instructions: proposal.instructions });
  assert.deepEqual(ready.apps, ["Gmail"]);
  assert.equal(ready.tasks.length, 1);
  assert.equal(routineLabel(ready.tasks[0], false), undefined);
});

test("legacy instructions stay collapsed, plain follow-ups pass through, and partial data cannot be applied", () => {
  const old = "## Description\nI help you organize mail.\n\n## System prompt\nAsk permission first.";
  const parsed = setupDraft(old, false, purposeDraft({ role: "ai", content: old }));
  assert.equal(parsed.summary, "I’ll organize mail.");
  assert.equal(parsed.profile.instructions, "Ask permission first.");
  assert.equal(setupDraft("When should I check?", false), undefined);
  assert.equal(setupDraft(content.slice(0, -10), false).profile, undefined);
  assert.equal(setupDraft('{"description":"only partial"}', false).profile, undefined);
});

test("routine revisions support multiple suggestions, rejection of malformed fields and withdrawing all", () => {
  const task = { ...proposal.tasks[0], time: "12:10", extra: { execute: true } };
  const draft = setupDraft(JSON.stringify({ tasks: [task, task, null, {}, { ...task, id: "weekly", cadence: "weekly", day: 8 }] }), false);
  assert.equal(draft.tasks.length, 2);
  assert.equal(draft.tasks[0].extra, undefined);
  assert.match(routineLabel(draft.tasks[0], false), /Weekdays/);
  assert.equal(routineLabel(draft.tasks[0], true), undefined);
  assert.equal(routineLabel(draft.tasks[1], false), undefined);
  assert.equal(routineLabel({ ...task, time: "25:80" }, false), undefined);
  assert.deepEqual(setupDraft('{"tasks":[]}', false).tasks, []);
});

test("rank actual catalog entries from the conversation without granting access", () => {
  const items = ["Gmail", "Slack", "GitHub", "Google Drive"].map((displayName, i) =>
    ({ id: ["google:gmail", "oauth:slack", "oauth:github", "google:drive"][i], displayName }));
  const ids = (apps, goal) => rankApps(items, apps, goal).map(({ item }) => item.displayName);
  assert.deepEqual(ids(["missing", "GitHub", "Slack"], "Check my PRs").slice(0, 2), ["GitHub", "Slack"]);
  assert.equal(ids([], "summarize open pull requests")[0], "GitHub");
  assert.equal(ids([], "organize my inbox")[0], "Gmail");
  assert.equal(items[0].displayName, "Gmail");
});

test("an old completed chat stays closed, and pending review survives a reload", () => {
  const saved = ["purpose", "appearance", "tools", "routines", "computer"].map((step) => ({ step, answer: "Not now", after: 4 }));
  assert.equal(nextSetupStep(readReplies(JSON.stringify(saved))), undefined);
  saved[4].review = true;
  assert.equal(nextSetupStep(readReplies(JSON.stringify(saved))), "review");
  saved.push({ step: "review", answer: "Keep my settings.", after: 6 });
  assert.equal(nextSetupStep(readReplies(JSON.stringify(saved))), undefined);
});

test("suggests room controls for smart notes and a live connection for attendance", () => {
  const items = [
    { id: "meeting:recall", displayName: "Recall.ai" },
    { id: "google:meet", displayName: "Google Meet" },
  ];
  assert.equal(rankApps(items, [], "Configure smart notes")[0].item.id, "google:meet");
  assert.equal(rankApps(items, [], "Join my Zoom meetings")[0].item.id, "meeting:recall");
});

test("distinguish a direct Zoom meeting from a request to attend a call", () => {
  const items = [{ id: "oauth:zoom", displayName: "Zoom" }, { id: "oauth:teams", displayName: "Microsoft Teams" },
    { id: "meeting:recall", displayName: "Recall.ai" }];
  assert.equal(rankApps(items, [], "Schedule a Zoom meeting")[0].item.id, "oauth:zoom");
  assert.equal(rankApps(items, [], "Read a Microsoft Teams transcript")[0].item.id, "oauth:teams");
  assert.equal(rankApps(items, [], "Join my Zoom meeting")[0].item.id, "meeting:recall");
});
