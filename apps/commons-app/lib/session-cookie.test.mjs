import assert from "node:assert/strict";
import test from "node:test";
import { SESSION_COOKIE as name, afterStoring, saveSession } from "./session-cookie.ts";

const answer = (...cookies) => {
  const headers = new Headers({ "x-kept": "1" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return headers;
};

test("an answer that did not change the session never writes it back", () => {
  const headers = saveSession(answer(`${name}=old; Path=/; HttpOnly`, "theme=dark; Path=/"), false);
  assert.deepEqual(headers.getSetCookie(), ["theme=dark; Path=/"]);
  assert.equal(headers.get("x-kept"), "1");
});

test("a renewed session is saved, in one cookie or in parts", () => {
  for (const cookies of [[`${name}=new; Path=/`], [`${name}.0=a; Path=/`, `${name}.1=b; Path=/`]])
    assert.deepEqual(saveSession(answer(...cookies), true).getSetCookie(), cookies);
  assert.deepEqual(saveSession(answer(`${name}.0=a`, `${name}.1=b`), false).getSetCookie(), []);
});

test("the route behind sees the renewed cookie in place of the one that was sent", () => {
  assert.equal(
    afterStoring(`theme=dark; ${name}=old; lang=en`, [`${name}=new; Path=/; HttpOnly`]),
    `theme=dark; lang=en; ${name}=new`,
  );
  assert.equal(
    afterStoring(`${name}=old`, [`${name}=; Max-Age=0`, `${name}.0=a; Path=/`, `${name}.1=b; Path=/`]),
    `${name}.0=a; ${name}.1=b`,
  );
  assert.equal(afterStoring(null, [`${name}=new`]), `${name}=new`);
});
