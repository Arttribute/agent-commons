import { chatSettings } from "./chat-settings.ts";
import assert from "node:assert/strict";
import test from "node:test";

const user = content => ({ role: "user", content });
test("offers one relevant control for an explicit request, including a follow-up", () => {
  for (const [content, area] of [
    ["Present the deck in Meet without me", "meetings"], ["Present from your own computer", "meetings"],
    ["Invite my agent to every meeting I create", "meetings"], ["Join my Zoom call later", "meetings"],
    ["Present the Excel sheet in my meeting", "present"], ["Share your browser screen", "present"],
    ["Change the meeting avatar", "meetings"], ["Set up permissions for Slack", "tools"],
    ["Configure computer access", "computer"], ["Edit your avatar", "appearance"],
    ["Create a recurring task", "routines"], ["Open agent settings", "settings"],
  ]) assert.equal(chatSettings([user(content)])?.area, area, content);
  assert.equal(chatSettings([user("Our next meeting is at nine."), { role: "ai", content: "Connect Gmail" },
    user("Change that to listen only")])?.area, "meetings");
});

test("does not repeat an approval, infer settings from an AI, or trigger on incidental mentions", () => {
  for (const content of ["Summarize my last meeting", "Do not invite anyone to Zoom", "Present without permission", "Do not present without me", "Read Slack",
    "Join https://meet.google.com/abc-defg-hij", "What happened in my meeting?", "Show me my GitHub issues", "Thanks"]) {
    assert.equal(chatSettings([user(content)]), undefined);
  }
  assert.equal(chatSettings([{ role: "ai", content: "Connect my calendar" }]), undefined);
  for (const content of ["connectorSetup", "connectorReviewId"]) {
    assert.equal(chatSettings([user("Invite the agent to the meeting"), { role: "tool", content }]), undefined);
  }
});
