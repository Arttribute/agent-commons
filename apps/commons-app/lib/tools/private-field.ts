// Only the mask is rendered. Keep a single code unit per character so
// selection ranges still work on masked fields.
export function replaceSecret(secret: string, start: number, end: number, insert: string, limit: number) {
  if (insert.includes("•") || /[\r\n\0]/.test(insert) || start < 0 || end < start || end > secret.length) return;
  const value = secret.slice(0, start) + insert + secret.slice(end);
  if (value.length > limit) return;
  return { value, caret: start + insert.length };
}

// Accessibility tools, autofill and Playwright may send input without
// beforeinput. Never treat a run of displayed bullets as part of the secret.
export function reconcileSecret(secret: string, edited: string, caret: number, limit: number) {
  const suffix = edited.length - caret;
  if (caret < 0 || suffix < 0 || suffix > secret.length || edited.slice(caret) !== "•".repeat(suffix)) return;
  const prefix = /^•*/.exec(edited.slice(0, caret))![0].length;
  return replaceSecret(secret, prefix, secret.length - suffix, edited.slice(prefix, caret), limit);
}
