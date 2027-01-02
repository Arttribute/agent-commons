export type SourceLine = { start: number; end: number };
export type CodeDisplay = { text: string; source: SourceLine[] };

const languages: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", mts: "typescript", cts: "typescript",
  htm: "html", markup: "html", md: "markdown", yml: "yaml", py: "python", sh: "bash", rb: "ruby",
  rs: "rust", gql: "graphql", jsonc: "json", mdx: "markdown",
};
export function codeLanguage(language: string, path?: string) {
  const extension = path?.split(".").at(-1)?.toLowerCase();
  const name = (extension && /^(xml|svg|mdx|mmd|mermaid|jsonc?|m?[jt]sx?|c[jt]s|h[tm]+l?|s?css|less|vue|yaml|yml|md)$/.test(extension)
    ? extension : language).toLowerCase();
  return Object.hasOwn(languages, name) ? languages[name] : name;
}

export function canFormat(language: string, code: string) {
  return code.length > 0 && code.length <= 220_000 &&
    /^(?:javascript|jsx|tsx|typescript|html|json|json5|css|scss|less|markdown|graphql|yaml|vue)$/.test(language);
}

// A section hides its more deeply indented lines. Keep the matching closing
// delimiter visible. The stack also covers indentation-based languages, and
// treats braces in a string or a comment as ordinary text.
export function foldRanges(text: string) {
  const lines = text.split("\n");
  const ranges = new Map<number, number>();
  const stack: { line: number; indent: number }[] = [];
  let previous = 0;
  for (let i = 0; i <= lines.length; i++) {
    const row = lines[i];
    if (row !== undefined && !row.trim()) continue;
    const indent = row === undefined ? -1 : (row.match(/^[\t ]*/)?.[0] ?? "").replace(/\t/g, "  ").length;
    while (stack.length && stack[stack.length - 1].indent >= indent) {
      const section = stack.pop()!;
      if (section.line < previous) ranges.set(section.line, previous);
    }
    if (row === undefined) break;
    previous = i + 1;
    stack.push({ line: previous, indent });
  }
  return ranges;
}

export function lineForSource(source: SourceLine[], line: number) {
  if (!source.length) return line;
  const i = source.findIndex(range => range.end >= line);
  return i < 0 ? source.length : i + 1;
}

export function revealLine(folded: Set<number>, ranges: Map<number, number>, line: number) {
  const next = new Set(folded);
  for (const start of folded) {
    if (line > start && line <= (ranges.get(start) ?? start)) next.delete(start);
  }
  return next.size === folded.size ? folded : next;
}
