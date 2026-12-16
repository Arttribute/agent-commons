import {
  codeCards,
  type CodeCard,
  type Syntax,
  type Recipe,
} from "./code-blocks.ts";

// Source positions (including the closing braces) stay attached to the stack
// that owns them. A connection is a statement boundary, never a pixel offset.
export type Stack = {
  header?: CodeCard;
  items: Piece[];
  end: number;
  pad: string;
  closed: boolean;
};
export type Piece = {
  card: CodeCard;
  body?: Stack;
  movable: boolean;
  end: number;
};
export type Socket = { stack: Stack; at: number };
const indent = (s: string) => s.match(/^[ \t]*/)![0];
const page = (syntax: Syntax) => syntax === "game" || syntax === "web";

export function programStacks(
  source: string,
  syntax: Syntax,
  cards = codeCards(source, syntax),
) {
  const lines = source.split("\n");
  const python = syntax === "python";
  const root: Stack = {
    items: [],
    end: lines.at(-1) === "" ? lines.length - 1 : lines.length,
    pad: "",
    closed: true,
  };
  const parents = [root];
  let current = root;
  const close = (line: number, closed = true) => {
    if (!current.header) return;
    current.closed = closed;
    current.end = line;
    parents.pop();
    current = parents.at(-1)!;
    const group = current.items.at(-1)!;
    group.end = python ? line : line + 1;
    // Move only complete control groups. When an else is present, keep
    // both branches attached and allow edits inside either of them.
    group.movable =
      closed &&
      group.card.category === "Control" &&
      group.card.label !== "Otherwise" &&
      !/^(?:}\s*)?(?:else|elif)\b/.test(lines[line]?.trim() ?? "") &&
      group.body!.items.every((p) => p.card.category !== "Code");
  };
  let index = 0;
  for (let line = 0; line < lines.length; line++) {
    const raw = lines[line],
      text = raw.trim();
    if (!text) continue;
    const card = cards[index]?.line === line ? cards[index++] : undefined;
    if (python) {
      while (
        current.header &&
        indent(raw).length <= current.header.indent &&
        !text.startsWith("#")
      )
        close(line);
    } else if (
      /^}(?:\s*;?|\s*else\s*\{|requestAnimationFrame\(\w+\);?)$/.test(text)
    ) {
      close(line);
    }
    if (!card) continue;
    const block =
      (card.category === "Start" || card.category === "Control") &&
      (python ? text.endsWith(":") : text.endsWith("{")) &&
      parents.length < 24;
    if (
      current.header &&
      !current.items.length &&
      card.indent > current.header.indent
    )
      current.pad = indent(raw);
    const piece: Piece = {
      card,
      end: card.last + 1,
      movable:
        card.action &&
        (!page(syntax) || !!current.header) &&
        (syntax !== "cpp" || !!current.header) &&
        !/^(\w+\s+)?(?:const|let|var|int|float|long|double|Servo)\s|\basyncio\.run\(/.test(
          text,
        ),
    };
    current.items.push(piece);
    if (block) {
      current = piece.body = {
        header: card,
        items: [],
        end: line + 1,
        closed: false,
        pad: indent(raw) + (python ? "    " : "  "),
      };
      parents.push(current);
    }
    line = card.last;
  }
  while (current.header) close(root.end, python);
  return root;
}

export function socketsFor(stack: Stack, syntax: Syntax) {
  if (!stack.closed || (!stack.header && (syntax === "cpp" || page(syntax))))
    return [];
  const out: Socket[] = [];
  for (const piece of stack.items) {
    if (piece.card.label === "Otherwise" || piece.card.category === "Code")
      continue;
    if (stack.header && piece.card.indent !== stack.pad.length) continue;
    if (!stack.header && piece.card.indent) continue;
    out.push({ stack, at: piece.card.line });
  }
  const last = stack.items.at(-1);
  if (
    !last ||
    (last.card.category !== "Code" &&
      (last.body || last.card.indent === stack.pad.length))
  ) {
    const at = last?.card.label.startsWith("Schedule ")
      ? last.card.line
      : stack.end;
    if (!out.some((s) => s.at === at)) out.push({ stack, at });
  }
  return out;
}

export type Join = { piece: Piece; from: Stack } | { recipe: Recipe };

export function accepts(join: Join, socket: Socket, syntax: Syntax) {
  const { at, stack } = socket;
  if (!stack.closed || !socketsFor(stack, syntax).some((s) => s.at === at))
    return false;
  if ("piece" in join) {
    const { piece, from } = join;
    if (
      !piece.movable ||
      !from.closed ||
      (at >= piece.card.line && at < piece.end)
    )
      return false;
    if (at === piece.end && from === stack) return false;
    if (page(syntax) && from !== stack) return false;
    return true;
  }
  const { recipe } = join;
  if (recipe.place === "frame") return stack.header?.label === "Every frame";
  if (recipe.place === "page" || recipe.place === "end") return false;
  if (recipe.place === "setup")
    return syntax === "cpp"
      ? stack.header?.label === "On start" && !recipe.code.startsWith("int ")
      : !stack.header;
  return true;
}

// Splice one complete statement or nested control structure. Retain every
// byte of unrelated source and use the target's actual whitespace convention.
export function connectBlock(
  source: string,
  syntax: Syntax,
  join: Join,
  socket: Socket,
) {
  if (!accepts(join, socket, syntax)) return;
  const lines = source.split("\n"),
    cr = source.includes("\r\n") ? "\r" : "";
  let at = socket.at;
  const stack = socket.stack;
  let payload: string[];
  if ("piece" in join) {
    const { piece, from } = join;
    const start = piece.card.line;
    const prefix = indent(lines[start]);
    const block = lines.slice(start, piece.end);
    while (block.length > 1 && !block.at(-1)?.trim()) block.pop();
    if (block.some((s) => s.trim() && !s.startsWith(prefix))) return;
    payload = block.map((s) => s.slice(prefix.length).replace(/\r$/, ""));
    if (
      syntax === "python" &&
      payload.some((s) => /\bawait\b/.test(s)) &&
      !stack.header
    )
      return;
    const empty =
      syntax === "python" &&
      from.header &&
      !from.items.some((p) => p !== piece && p.card.category !== "Code");
    const filler = empty ? [from.pad + "pass" + cr] : [];
    lines.splice(start, block.length, ...filler);
    if (at > start) at += filler.length - block.length;
  } else {
    payload = join.recipe.code.split("\n");
  }
  if (
    syntax === "python" &&
    stack.items.length === 1 &&
    stack.items[0].card.label === "Do nothing"
  ) {
    if (lines[at - 1]?.trim() === "pass") at--;
    if (lines[at]?.trim() === "pass") lines.splice(at, 1);
  }
  if (
    syntax === "cpp" &&
    stack.items.length === 0 &&
    at > 0 &&
    !lines[at - 1]?.trim()
  )
    lines.splice(--at, 1);
  lines.splice(at, 0, ...payload.map((s) => stack.pad + s + cr));
  return { code: lines.join("\n").replace(/\r$/, ""), line: at };
}

export function locatePiece(
  stack: Stack,
  card: CodeCard,
): { piece: Piece; from: Stack } | undefined {
  for (const piece of stack.items) {
    if (piece.card === card) return { piece, from: stack };
    if (piece.body && card.line > piece.card.line && card.line < piece.end)
      return locatePiece(piece.body, card);
  }
}

// Duplicate/delete use the same boundaries as drag, so a repeat and its
// closing delimiter cannot be separated by any of the editing controls.
export function changePiece(
  source: string,
  piece: Piece,
  action: "delete" | "duplicate",
  syntax: Syntax,
) {
  if (!piece.movable) return source;
  const lines = source.split("\n");
  const start = piece.card.line;
  const block = lines.slice(start, piece.end);
  while (block.length > 1 && !block.at(-1)?.trim()) block.pop();
  if (action === "duplicate") lines.splice(start, 0, ...block);
  else {
    const next = lines
      .slice(piece.end)
      .find((l) => l.trim() && !l.trim().startsWith("#"));
    const prev = lines
      .slice(0, start)
      .reverse()
      .find((l) => l.trim() && !l.trim().startsWith("#"));
    const needsPass =
      syntax === "python" &&
      prev?.trim().endsWith(":") &&
      (!next || indent(next).length < piece.card.indent);
    lines.splice(
      start,
      block.length,
      ...(needsPass
        ? [
            indent(lines[start]) +
              "pass" +
              (source.includes("\r\n") ? "\r" : ""),
          ]
        : []),
    );
  }
  return lines.join("\n");
}
