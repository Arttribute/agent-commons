const VERSION = (process.env.COMMONS_AUTH_SESSION_VERSION ?? "v2").replace(/[^a-zA-Z0-9_-]/g, "-");
export const SESSION_COOKIE = `authjs.agent-commons.session-token.${VERSION}`;

const nameOf = (cookie: string) => cookie.slice(0, cookie.indexOf("=")).trim();
/** A long session is split over cookies named `….0`, `….1`. */
export const isSession = (cookie: string) => {
  const name = nameOf(cookie);
  return name === SESSION_COOKIE || name.startsWith(`${SESSION_COOKIE}.`);
};

/** The `cookie` header as the browser would send it after storing `set`. */
export function afterStoring(cookie: string | null, set: string[]) {
  const values = set.map((one) => one.split(";")[0]!.trim());
  const names = new Set(values.map(nameOf));
  return [
    ...(cookie ?? "").split(";").map((one) => one.trim()).filter((one) => one && !names.has(nameOf(one))),
    ...values.filter((one) => one.length > nameOf(one).length + 1),
  ].join("; ");
}

/**
 * Auth.js writes the session cookie on every answer, changed or not. A slow
 * answer then puts an old session back over a newer one. This keeps the cookie
 * only when the session changed.
 */
export function saveSession(headers: Headers, changed: boolean) {
  const cookies = headers.getSetCookie();
  if (changed || !cookies.some(isSession)) return headers;
  headers.delete("set-cookie");
  for (const cookie of cookies) if (!isSession(cookie)) headers.append("set-cookie", cookie);
  return headers;
}
