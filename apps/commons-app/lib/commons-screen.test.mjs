import test from "node:test";
import assert from "node:assert/strict";
import { allowed, interact, pageMatches, routeFor } from "./commons-screen.ts";
import { operate } from "./screen-surface.ts";

test("limits screen navigation to supported internal pages and canonical identifiers", () => {
  const id = "d94d0724-43c6-4d8d-9e96-235d4763a4e0";
  const open = (destination, id) => routeFor({ action: "open", destination, id });
  assert.equal(open("artifact", id), "/library/" + id);
  assert.equal(open("tasks"), "/studio/tasks");
  assert.equal(open("app", "team-planner"), "/apps/team-planner");
  assert.equal(open("app", "../oauth"), undefined);
  assert.equal(open("app", "other?code=123"), undefined);
  assert.equal(open("tools"), "/studio/customize/tools");
  for (const path of ["https://example.org", "/oauth/connect", "/api/auth/session", "/login", "/settings/api-keys", "/library/../login"]) {
    assert.equal(allowed(path), false);
    assert.equal(open(path), undefined);
    assert.equal(open("agent", path), undefined);
  }
  for (const dest of ["__proto__", "constructor", "artifact", "project", "agent"]) assert.equal(open(dest), undefined);
});

test("recognizes only the Agents index redirect and internal app links", () => {
  assert.equal(allowed("/apps/my-camp"), true);
  assert.equal(allowed("/apps/../../oauth"), false);
  assert.equal(pageMatches("/studio/agents", "/studio/agents/agent-1"), true);
  assert.equal(pageMatches("/studio/agents", "/studio/agents/create"), false);
  assert.equal(pageMatches("/studio/agents/1", "/studio/agents/2"), false);
  assert.equal(pageMatches("/library", "/login"), false);
});

test("checks the enabled app handshake without reading an isolated frame", async () => {
  const doc = { location: { pathname: "/apps/team-planner" }, title: "Planner", defaultView: {},
    querySelector: () => null, querySelectorAll: () => [] };
  const inspect = () => interact(doc, { action: "open" }, () => {}, () => true);
  assert.equal((await inspect()).ok, false);
  doc.querySelector = s => s.startsWith("iframe") ? { isConnected: true, dataset: { commonsReady: "true" },
    get contentDocument() { throw new Error("Private"); } } : null;
  assert.match((await inspect()).message, /open and responding/);
});

test("opening a file never claims its unavailable preview is working", async () => {
  const doc = { location: { pathname: "/library/d94d0724-43c6-4d8d-9e96-235d4763a4e0" },
    title: "Counter", defaultView: {}, querySelector: s => s === "[data-commons-preview-error]" ? {} : null,
    querySelectorAll: () => [] };
  const reply = await interact(doc, { action: "open" }, () => {}, () => true);
  assert.equal(reply.page, "Counter");
  assert.match(reply.message, /preview is unavailable/);
  assert.equal((await interact(doc, { action: "inspect" }, () => {}, () => false)).ok, false);
});

test("requires one visible, uncovered control and leaves sensitive changes to the owner", () => {
  let clicks = 0;
  const el = {
    getClientRects: () => [{}], closest: () => null, matches: () => false,
    getAttribute: () => null, innerText: "Add one", click: () => clicks++, contains: e => e === el,
    scrollIntoView() {}, getBoundingClientRect: () => ({ x: 5, y: 5, width: 30, height: 20 }),
  };
  const doc = { defaultView: { getComputedStyle: () => ({ visibility: "visible" }) },
    querySelector: () => null, querySelectorAll: () => [el], elementFromPoint: () => el };
  const click = (commit, sandbox = true) => operate(doc, { action: "click", target: el.innerText }, commit, sandbox);
  assert.equal(click(false).box.width, 30);
  assert.equal(click(true,false).ok,false);
  assert.equal(clicks,0);
  assert.equal(click(true).ok,true);
  el.innerText = "Camera Module 3";
  assert.equal(click(true,false).ok, false);
  el.matches = selector => selector.includes("data-commons-module")||selector.includes("data-commons-details");
  assert.equal(click(true,true).ok, false);
  assert.equal(click(true,false).ok, true);
  el.innerText = "Enable camera";
  assert.equal(click(true,false).ok, false);
  el.matches = () => false;
  assert.equal(clicks,2);
  el.innerText = "Delete";
  assert.equal(click(true).ok, false);
  el.innerText = "Next";
  doc.querySelectorAll = () => [el,el];
  assert.equal(click(true).ok,false);
  doc.querySelectorAll = () => [el];
  doc.elementFromPoint = () => null;
  assert.equal(click(true).ok,false);
  assert.equal(clicks,2);
  doc.elementFromPoint = () => el;
  el.innerText = "Calendar view";
  assert.equal(operate(doc, { action: "click", target: "Calendar" }, true, false).ok, true);
  el.innerText = "Approve";
  assert.equal(click(true,false).ok, false);
  assert.equal(clicks,3);
  el.innerText = "Show source";
  assert.equal(click(true,false).ok, true);
  el.innerText = "Show preview";
  assert.equal(click(true,false).ok, true);
  el.innerText = "Publish";
  assert.equal(click(true,false).ok, false);
  el.dataset = { line: "14" };
  doc.querySelectorAll = s => s === "[data-line]" ? [el] : [];
  assert.equal(operate(doc, { action: "highlight", target: "Line 14" }, false, false).ok, true);
  assert.equal(operate(doc, { action: "click", target: "Line 14" }, true, false).ok, false);
  assert.equal(clicks,5);
});

test("points to a readable caption when a duplicate icon exists without guessing for clicks", () => {
  const button = (text, x) => ({
    getClientRects: () => [{}], closest: () => null, innerText: text,
    getAttribute: key => key === "aria-label" ? "New project" : null,
    scrollIntoView() {}, getBoundingClientRect: () => ({ x, y: 10, width: 90, height: 35 }),
  });
  const items = [button("", 500), button("New project", 200)];
  const doc = { defaultView: { getComputedStyle: () => ({ visibility: "visible" }) },
    querySelector: () => null, querySelectorAll: () => items };
  const find = action => operate(doc, { action, target: "New project" }, false, false);
  assert.equal(find("highlight").box.x, 200);
  assert.equal(find("click").ok, false);
  items.push(button("New project", 100));
  assert.equal(find("point").ok, false);
});

test("reports the current named result only in an isolated preview, excluding private and editable text", () => {
  const result = (name, text, editable = false) => ({
    getClientRects: () => [{}], childElementCount: 0, tagName: "OUTPUT", innerText: text,
    getAttribute: k => k === "aria-label" ? name : null,
    closest: s => editable && s.includes("[contenteditable]") ? {} : null,
    get value() { throw new Error("Do not inspect form values"); },
  });
  const counter = result("Count", "0");
  const results = [counter, result("Address", "private@example.org"), result("Secret", "hidden"),
    result("Payment", "1234567890123456"), result("Draft", "private", true)];
  const doc = { defaultView: { getComputedStyle: () => ({ visibility: "visible" }) },
    querySelector: () => null, querySelectorAll: s => s.startsWith("output,") ? results : [] };
  const inspect = sandbox => operate(doc, { action: "inspect" }, false, sandbox).controls;
  assert.deepEqual(inspect(false), []);
  assert.deepEqual(inspect(true), ["Count: 0"]);
  counter.innerText = "1";
  assert.deepEqual(inspect(true), ["Count: 1"]);
});

test("describes the available source lines without including source contents", () => {
  const doc = { defaultView: {}, querySelector: () => null,
    querySelectorAll: s => s === "[data-line]" ? [{ innerText: "code" }, {}] : [] };
  const result = operate(doc, { action: "inspect" }, false, false);
  assert.deepEqual(result.controls, ["Source view, 2 lines. Highlight by number, e.g. Line 1."]);
});

test("the Studio trace selector exposes eligible terminal names and the active choice only", () => {
  const label = "Trace connections";
  const select = {
    getClientRects: () => [{}], closest: () => null, tagName: "SELECT",
    getAttribute: key => key === "aria-label" ? label : null,
    matches: s => s.startsWith(".design-studio select"),
    options: ["A1 · Uno", "M2 · Grip", "test@example.org", "Private", "123456789012"].map(
      (textContent, i) => ({ textContent, selected: i === 1, closest: () => i === 3 ? {} : null })),
  };
  const doc = { defaultView: { getComputedStyle: () => ({ visibility: "visible" }) },
    querySelector: () => null, querySelectorAll: s => s.startsWith("button,") ? [select] : [] };
  const inspect = sandbox => operate(doc, { action: "inspect" }, false, sandbox).controls;
  assert.deepEqual(inspect(false), ["Tracing M2 · Grip", "Trace option A1 · Uno", label]);
  assert.deepEqual(inspect(true), [label]);
  select.matches = () => false;
  assert.deepEqual(inspect(false), [label]);
});
