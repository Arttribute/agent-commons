import diff from "fast-diff";
import { format } from "prettier/standalone";
import type { Plugin } from "prettier";
import type { CodeDisplay, SourceLine } from "./code-display";

// Match the non-layout characters of each rendered row to the actual file.
// Formatting may combine lines, split them, or add punctuation. Notes always
// use the original file's coordinates and quote the original text.
function lineMap(original: string, formatted: string): SourceLine[] {
  const compact = (text: string) => {
    const indexes: number[] = [];
    const chars = text.split("\n").map((line, i) => {
      const part = line.replace(/[\s'",;]/g, "");
      for (let c = 0; c < part.length; c++) indexes.push(i);
      return part;
    }).join("");
    return { chars, indexes };
  };
  const before = compact(original);
  const after = compact(formatted);
  const lines: SourceLine[] = new Array(formatted.split("\n").length);
  let a = 0, b = 0;
  for (const [op, value] of diff(before.chars, after.chars)) {
    if (op === 0) {
      for (let j = 0; j < value.length; j++) {
        const from = before.indexes[a + j] + 1;
        const to = after.indexes[b + j];
        if (!lines[to]) lines[to] = { start: from, end: from };
        else lines[to].end = from;
      }
    }
    if (op !== 1) a += value.length;
    if (op !== -1) b += value.length;
  }
  for (let i = 0; i < lines.length; i++) {
    const prev = lines[i - 1]?.end ?? 1;
    lines[i] ??= { start: prev, end: prev };
  }
  return lines;
}

export async function formatCode(code: string, language: string): Promise<CodeDisplay | null> {
  const plugins: Plugin[] = [];
  let parser = language;
  switch (language) {
    case "typescript": case "tsx":
      parser = "typescript";
      plugins.push(await import("prettier/plugins/typescript"), await import("prettier/plugins/estree"));
      break;
    case "javascript": case "jsx": case "json": case "json5":
      if (language === "javascript" || language === "jsx") parser = "babel";
      plugins.push(await import("prettier/plugins/babel"), await import("prettier/plugins/estree"));
      break;
    case "html": case "vue":
      plugins.push(await import("prettier/plugins/html"), await import("prettier/plugins/postcss"),
        await import("prettier/plugins/babel"), await import("prettier/plugins/estree"));
      break;
    case "css": case "scss": case "less": plugins.push(await import("prettier/plugins/postcss")); break;
    case "markdown": plugins.push(await import("prettier/plugins/markdown")); break;
    case "yaml": plugins.push(await import("prettier/plugins/yaml")); break;
    case "graphql": plugins.push(await import("prettier/plugins/graphql")); break;
    default: return null;
  }
  const text = (await format(code, { parser, plugins, printWidth: 84, tabWidth: 2, endOfLine: "lf" })).replace(/\n$/, "");
  if (text === code.replace(/\r\n/g, "\n").replace(/\n$/, "") || text.length > 480_000) return null;
  return { text, source: lineMap(code, text) };
}
