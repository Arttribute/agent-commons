import assert from "node:assert/strict";
import { test } from "node:test";
import { isWriteAction, effectiveActionMode, canUseAction, purposeDraft, readReplies, setupForSession, taskSchedule } from "./agent-setup.ts";

test("only a matching agent, session and owner get setup, including when returning on another device", () => {
  const agent = { agentId: "alpha", owner: "owner" };
  const replies = [{ step: "purpose", answer: "Not now", after: 2 }];
  const session = {
    agentId: "alpha",
    sessionId: "one",
    initiator: "owner",
    query: { metadata: { agentSetup: replies } },
  };
  assert.deepEqual(setupForSession(agent, session, "one", "owner", false)?.replies, replies);
  assert.equal(setupForSession(agent, session, "two", "owner", false), undefined);
  assert.equal(setupForSession(agent, session, "one", "someone", false), undefined);
  assert.equal(setupForSession(agent, { ...session, initiator: "another" }, "one", "owner", false), undefined);
  assert.equal(setupForSession({ ...agent, agentId: "beta" }, session, "one", "owner", false), undefined);
});

test("a partial or malformed draft never skips a required question", () => {
  const first = { step: "purpose", answer: "Not now", after: 4 };
  assert.deepEqual(readReplies("{bad"), []);
  assert.deepEqual(readReplies(JSON.stringify([{ ...first, step: "computer" }])), []);
  assert.deepEqual(readReplies(JSON.stringify([first, { ...first, step: "appearance", after: 3 }])), [first]);
  assert.deepEqual(readReplies(JSON.stringify([first, { ...first, step: "appearance", answer: "" }])), [first]);
});

test("one-time tasks require an explicit future instant, with no fallback to an immediate run", () => {
  const now = new Date(2030, 4, 2, 12);
  for (const [date, time] of [
    ["2030-05-01", "14:00"],
    ["2030-06-31", "14:00"],
    ["2030-05-03", ""],
    ["", "10:00"],
    ["2030-05-02", "12:00"],
  ]) {
    assert.throws(() => taskSchedule("once", time, date, 1, false, now));
  }
  const result = taskSchedule("once", "09:15", "2030-05-03", 1, false, now);
  assert.equal(result.scheduledFor, new Date(2030, 4, 3, 9, 15).toISOString());
  assert.equal(result.isRecurring, false);
});

test("repeat days shift across midnight in both directions for UTC scheduling", () => {
  const before = process.env.TZ;
  try {
    const now = new Date("2030-02-01T01:30:00Z");
    process.env.TZ = "Africa/Nairobi";
    assert.equal(taskSchedule("weekdays", "01:15", "", 1, false, now).cronExpression, "15 22 * * 0,1,2,3,4");
    assert.equal(taskSchedule("weekly", "01:15", "", 0, false, now).cronExpression, "15 22 * * 6");
    process.env.TZ = "America/New_York";
    assert.equal(taskSchedule("weekly", "23:30", "", 6, false, now).cronExpression, "30 4 * * 0");
    process.env.TZ = "Asia/Kolkata";
    assert.equal(taskSchedule("daily", "09:00", "", 1, false, now).cronExpression, "30 3 * * *");
  } finally {
    if (before !== undefined) process.env.TZ = before;
    else delete process.env.TZ;
  }
});

test("a local recurring task uses Desktop's date and repeat fields", () => {
  const now = new Date(2030, 2, 1, 12);
  const daily = taskSchedule("daily", "09:15", "", 1, true, now);
  assert.deepEqual(daily, { scheduledFor: new Date(2030, 2, 2, 9, 15).toISOString(), repeat: "daily" });
  const weekly = taskSchedule("weekly", "09:15", "", 0, true, now);
  assert.equal(new Date(weekly.scheduledFor).getDay(), 0);
  assert.throws(() => taskSchedule("weekdays", "09:15", "", 0, true, now));
});

test("a read-only connection cannot enable sending mail or creating events", () => {
  const root = "https://www.googleapis.com/auth/";
  const item = {
    id: "google:gmail",
    category: "google_workspace",
    connectionMode: "oauth",
    status: "connected",
    grantedScopes: [root + "gmail.readonly", root + "calendar.readonly"],
  };
  const send = { name: "google_gmail_send_message" };
  assert.equal(canUseAction(item, { name: "google_gmail_search_messages" }), true);
  assert.equal(canUseAction(item, send), false);
  assert.equal(canUseAction({ ...item, grantedScopes: [root + "gmail.send"] }, send), true);
  assert.equal(canUseAction({ ...item, id: "google:calendar" }, { name: "google_calendar_create_event" }), false);
  assert.equal(canUseAction({ ...item, status: "available" }, { name: "google_gmail_get_message" }), false);
  assert.equal(canUseAction(item, { name: "custom", apiSpec: { oauthScopes: [root + "gmail.send"] } }), false);
});

test("a missing local time at the spring clock change cannot silently move a task", () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const now = new Date(2030, 2, 9, 12);
    assert.throws(() => taskSchedule("once", "02:30", "2030-03-10", 1, false, now));
    assert.throws(() => taskSchedule("daily", "02:30", "", 1, false, now));
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("drafts require a complete agent response and keep description and instructions separate", () => {
  const draft = {
    role: "ai",
    content: "## Description\nDrafts email replies.\n\n## System prompt\nYou draft replies.\nAsk before sending.",
  };
  assert.deepEqual(purposeDraft(draft), {
    description: "Drafts email replies.",
    instructions: "You draft replies.\nAsk before sending.",
  });
  assert.deepEqual(
    purposeDraft({ ...draft, content: "**Description:**\r\nEmail.\r\n**Instructions**\r\nAsk first." }),
    { description: "Email.", instructions: "Ask first." }
  );
  assert.equal(purposeDraft({ ...draft, isStreaming: true }), undefined);
  assert.equal(purposeDraft({ ...draft, role: "user" }), undefined);
  assert.equal(purposeDraft({ ...draft, content: "What should I focus on?" }), undefined);
  assert.equal(
    purposeDraft({ ...draft, content: "## Description\nDrafts email replies.\n## System prompt\n" }),
    undefined
  );
});

test("Workspace approvals preserve Never and require review even for previously automatic reads", () => {
  assert.equal(effectiveActionMode(false, "automatic", false, true), "never");
  assert.equal(effectiveActionMode(true, "never", false, true), "never");
  assert.equal(effectiveActionMode(true, undefined, false, true), "request");
  assert.equal(effectiveActionMode(true, "automatic", true, true), "request");
  assert.equal(effectiveActionMode(true, "automatic", false, false), "automatic");
  assert.equal(effectiveActionMode(true, null, true, false), "request");
});

test("approval groups separate reads from writes and treat unrecognized methods cautiously", () => {
  assert.equal(isWriteAction({ apiSpec: { method: "get" } }), false);
  assert.equal(isWriteAction({ apiSpec: { method: "GET", requiresConfirmation: true } }), true);
  assert.equal(isWriteAction({ apiSpec: { method: "DELETE" } }), true);
  assert.equal(isWriteAction({ apiSpec: {} }), true);
  assert.equal(isWriteAction({ name: "hubspot_search_contacts", apiSpec: { method: "POST", oauthProviderKey: "hubspot" } }), false);
  assert.equal(isWriteAction({ name: "hubspot_search_contacts", apiSpec: { method: "DELETE", oauthProviderKey: "hubspot" } }), true);
});
