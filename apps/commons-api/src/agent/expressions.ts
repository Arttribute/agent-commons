import { z } from 'zod';

// An app names the expressions its character, avatar or voice can show. The
// model marks where each one belongs. The marks leave here as data, so the
// answer itself stays plain text that can be checked, stored and read aloud.
const name = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
export const expressionList = z
  .array(
    z.union([
      name.transform((n) => ({ name: n, when: undefined })),
      z
        .object({ name, when: z.string().trim().min(1).max(160).optional() })
        .strict(),
    ]),
  )
  .min(2)
  .max(16)
  .refine((list) => new Set(list.map((e) => e.name)).size === list.length, {
    message: 'Use each expression once',
  });
export type ExpressionList = z.infer<typeof expressionList>;

/** `at` is the position in the answer where the expression starts. */
export type ExpressionMark = { name: string; at: number };
export type ExpressionPart =
  | { type: 'text'; text: string }
  | ({ type: 'expression' } & ExpressionMark);

const described = (list: ExpressionList) =>
  list.map((e) => (e.when ? `${e.name} (${e.when})` : e.name)).join(', ');

export function expressionGuide(list: ExpressionList) {
  return `Expressions: a character performs your words. It can show ${described(list)}. Mark one by writing its name in double square brackets right before the words it belongs to, like [[${list[0].name}]]. Start with the one that fits best, and add another only when the feeling changes. Use at most three in an answer. Use no other marks and never mention them.`;
}
/** The same choice for a live call, asked as the voice speaks. */
export function expressionQuestion(list: ExpressionList) {
  return {
    name: 'expression',
    ask: `Which expression fits the newest words best? ${described(list)}`.slice(
      0,
      600,
    ),
    choices: list.map((e) => e.name),
  };
}

const mark = /^\[\[\s*([a-z][a-z0-9_-]{0,31})\s*\]\]/i;
const partial = /^\[(\[\s*([a-z][a-z0-9_-]{0,31})?\s*\]?)?$/i;

/** Separates marks from words, also when a mark arrives in two pieces. */
export class ExpressionReader {
  text = '';
  readonly marks: ExpressionMark[] = [];
  private waiting = '';
  private removed = false;
  private readonly known: Set<string>;
  constructor(list: ExpressionList) {
    this.known = new Set(list.map((e) => e.name));
  }
  push(delta: string) {
    this.waiting += delta;
    return this.read(false);
  }
  end() {
    return this.read(true);
  }
  private read(done: boolean) {
    const parts: ExpressionPart[] = [];
    const say = (words: string) => {
      // Removing a mark can leave two spaces, or one at the start.
      const kept = !this.text
        ? words.trimStart()
        : this.removed && /\s$/.test(this.text)
          ? words.replace(/^[^\S\n]+/, '')
          : words;
      if (!kept) return;
      this.removed = false;
      this.text += kept;
      const last = parts.at(-1);
      if (last?.type === 'text') last.text += kept;
      else parts.push({ type: 'text', text: kept });
    };
    while (this.waiting) {
      const open = this.waiting.indexOf('[');
      if (open < 0) {
        say(this.waiting);
        this.waiting = '';
        break;
      }
      if (open > 0) {
        say(this.waiting.slice(0, open));
        this.waiting = this.waiting.slice(open);
      }
      const found = mark.exec(this.waiting);
      if (found) {
        const named = found[1].toLowerCase();
        // An invented name is dropped. It is an instruction, not part of the answer.
        if (this.known.has(named)) {
          const at = { name: named, at: this.text.length };
          this.marks.push(at);
          parts.push({ type: 'expression', ...at });
        }
        this.waiting = this.waiting.slice(found[0].length);
        this.removed = true;
        continue;
      }
      if (!done && partial.test(this.waiting)) break;
      say('[');
      this.waiting = this.waiting.slice(1);
    }
    return parts;
  }
}
export function readExpressions(answer: string, list: ExpressionList) {
  const reader = new ExpressionReader(list);
  reader.push(answer);
  reader.end();
  const text = reader.text.trimEnd();
  return {
    text,
    marks: reader.marks.map((m) => ({ ...m, at: Math.min(m.at, text.length) })),
  };
}
