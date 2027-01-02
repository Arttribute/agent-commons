import test from "node:test";
import assert from "node:assert/strict";
import { allowed, routeFor } from "./commons-screen.ts";
import { operate } from "./screen-surface.ts";

test("limits screen navigation to supported internal pages and canonical identifiers", () => {
  const id = "d94d0724-43c6-4d8d-9e96-235d4763a4e0";
  const open = (destination, id) => routeFor({ action: "open", destination, id });
  assert.equal(open("artifact", id), "/library/" + id);
  assert.equal(open("tasks"), "/studio/tasks");
  assert.equal(open("tools"), "/studio/customize/tools");
  for (const path of ["https://example.org", "/oauth/connect", "/api/auth/session", "/login", "/settings/api-keys", "/library/../login"]) {
    assert.equal(allowed(path), false);
    assert.equal(open(path), undefined);
    assert.equal(open("agent", path), undefined);
  }
  for (const dest of ["__proto__", "constructor", "artifact", "project", "agent"]) assert.equal(open(dest), undefined);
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
  el.innerText = "Delete";
  assert.equal(click(true).ok, false);
  el.innerText = "Next";
  doc.querySelectorAll = () => [el,el];
  assert.equal(click(true).ok,false);
  doc.querySelectorAll = () => [el];
  doc.elementFromPoint = () => null;
  assert.equal(click(true).ok,false);
  assert.equal(clicks,1);
});
