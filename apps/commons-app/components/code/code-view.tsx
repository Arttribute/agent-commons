"use client";

import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Ellipsis } from "lucide-react";
import { Prism, createElement } from "react-syntax-highlighter";
import { oneLight, oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { canFormat, codeLanguage, foldRanges, lineForSource, revealLine, type CodeDisplay, type SourceLine } from "@/lib/code-display";
import { requestFormat } from "@/lib/code-format-client";
import { cn } from "@/lib/utils";

type Props = {
  code: string;
  language: string;
  path?: string;
  dark?: boolean;
  numbers?: boolean;
  className?: string;
  source?: boolean;
  focusedLine?: number;
  lineColor?: (range: SourceLine) => string | undefined;
};

const control = "inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 hover:bg-current/10 focus-visible:outline focus-visible:outline-2 disabled:opacity-40";

// Keep presentation separate from the file, clipboard and runtime. A late
// format response must never replace a newly selected file.
export const CodeView = memo(function CodeView(props: Props) {
  const { code, language, path } = props;
  const lang = codeLanguage(language, path);
  const [result, setResult] = useState<{ input: string; lang: string; display: CodeDisplay }>();
  useEffect(() => {
    setResult(undefined);
    if (!canFormat(lang, code)) return;
    return requestFormat(code, lang, display => {
      if (display) setResult({ input: code, lang, display });
    });
  }, [code, lang]);
  const formatted = result?.input === code && result.lang === lang ? result.display : undefined;
  return <Sheet key={path ?? lang} {...props} language={lang} formatted={formatted} />;
});

function Sheet({ code, language, dark, numbers = true, className, source, focusedLine, lineColor, formatted }: Props & { formatted?: CodeDisplay }) {
  const [original, setOriginal] = useState(false);
  const display = original ? undefined : formatted;
  const text = display?.text ?? code.replace(/\r\n/g, "\n").replace(/\n$/, "");
  const rows = useMemo(() => text.split("\n"), [text]);
  const ranges = useMemo(() => foldRanges(text), [text]);
  const [folded, setFolded] = useState<Set<number>>(() => new Set());
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => setFolded(prev => prev.size ? new Set() : prev), [text]);

  useEffect(() => {
    if (!source || !sheet.current) return;
    const node = sheet.current;
    const reveal = (event: Event) => {
      const line = (event as CustomEvent<number>).detail;
      setFolded(prev => revealLine(prev, ranges, line));
    };
    node.addEventListener("commons:reveal-line", reveal);
    return () => node.removeEventListener("commons:reveal-line", reveal);
  }, [ranges, source]);

  useEffect(() => {
    if (!focusedLine) return;
    const line = lineForSource(display?.source ?? [], focusedLine);
    setFolded(prev => revealLine(prev, ranges, line));
    const frame = requestAnimationFrame(() =>
      sheet.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: "center" }));
    return () => cancelAnimationFrame(frame);
  }, [focusedLine, ranges, display]);

  const toggle = (line: number) => setFolded(prev => {
    const next = new Set(prev);
    if (next.has(line)) next.delete(line);
    else next.add(line);
    return next;
  });
  const render = (tokens?: ReactNode[]) => {
    const elements: ReactNode[] = [];
    for (let i = 0; i < rows.length; i++) {
      const line = i + 1;
      const end = ranges.get(line);
      const closed = end !== undefined && folded.has(line);
      const originalRange = display?.source[i] ?? { start: line, end: line };
      const label = (closed ? "Expand" : "Collapse") + ` lines ${line}–${end}`;
      elements.push(
        <span key={line} className="flex min-w-0 items-start hover:bg-current/[.035]"
          data-line={source ? line : undefined}
          data-source-start={source ? originalRange.start : undefined}
          data-source-end={source ? originalRange.end : undefined}
          style={{ background: lineColor?.(originalRange) }}>
          {numbers && <span aria-hidden data-number={line}
            className="shrink-0 select-none text-right tabular-nums opacity-55 before:content-[attr(data-number)]"
            style={{ width: Math.max(2, String(rows.length).length) + "ch" }} />}
          {(ranges.size > 0 || numbers) && <span className="flex w-6 shrink-0 select-none justify-center">
            {end && <button type="button" data-code-fold title={label} aria-label={label} aria-expanded={!closed}
              onClick={() => toggle(line)} className="flex size-5 items-center justify-center rounded opacity-70 hover:bg-current/10 hover:opacity-100">
              {closed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>}
          </span>}
          <span className="min-h-5 min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{tokens?.[i] ?? rows[i]}</span>
          {closed && <button type="button" data-code-fold onClick={() => toggle(line)} title={label} aria-label={`Show ${end - line} hidden lines`}
            className="ml-2 flex h-5 shrink-0 items-center gap-1 rounded bg-indigo-500/10 px-1.5 text-[11px] font-medium hover:bg-indigo-500/20">
            <Ellipsis className="size-3" /><span className="select-none">{end - line}</span>
          </button>}
        </span>,
      );
      if (closed) i = end - 1;
    }
    return elements;
  };

  return (
    <div ref={sheet} data-code-sheet="" data-code-lines={source ? rows.length : undefined}
      data-formatted={!!display}
      className={cn("not-prose relative min-w-0 max-w-full text-left text-xs leading-5",
        dark ? "text-zinc-200" : "text-zinc-800", className)}>
      {(formatted || ranges.size > 0) && (
        <div className={cn("sticky top-0 z-[1] flex min-h-9 flex-wrap items-center gap-1 border-b px-2 py-1 text-[11px] font-medium",
          dark ? "border-white/10 bg-zinc-900 text-zinc-300" : "border-black/10 bg-stone-50 text-zinc-600")}>
          {formatted && <div role="group" aria-label="Code display" className="flex gap-0.5">
            {["Formatted", "Original"].map((label, i) => (
              <button key={label} type="button" data-commons-details aria-label={label} aria-pressed={original === (i === 1)}
                title={i ? "Show original file" : "Format for reading only"}
                className={cn(control, dark ? "aria-pressed:bg-white/15" : "aria-pressed:bg-black/[.07]")}
                onClick={() => setOriginal(i === 1)}>{label}</button>
            ))}
          </div>}
          {ranges.size > 0 && <div className="ml-auto flex items-center">
            <button type="button" data-commons-details title="Collapse all" aria-label="Collapse all" className={control} disabled={folded.size === ranges.size}
              onClick={() => setFolded(new Set(ranges.keys()))}><ChevronsDownUp size={15} /></button>
            <button type="button" data-commons-details title="Expand all" aria-label="Expand all" className={control} disabled={!folded.size}
              onClick={() => setFolded(new Set())}><ChevronsUpDown size={15} /></button>
          </div>}
        </div>
      )}
      <div className={cn("py-3 pl-3", source ? "pr-9" : "pr-3")}>
        {text.length > 180_000 || rows.length > 5000
          ? <code className="block font-mono">{render()}</code>
          : <Prism language={language} style={dark ? oneDark : oneLight} wrapLines PreTag="div"
              customStyle={{ margin: 0, padding: 0, background: "transparent", overflow: "visible",
                whiteSpace: "normal", fontSize: "inherit", lineHeight: "inherit", tabSize: 2 }}
              codeTagProps={{ style: { display: "block", whiteSpace: "normal", fontFamily: "var(--font-geist-mono, ui-monospace), monospace" } }}
              renderer={({ rows, stylesheet, useInlineStyles }) => render(rows.map((node, key) =>
                createElement({ node, stylesheet, useInlineStyles, key })))}>
              {text || " "}
            </Prism>}
      </div>
    </div>
  );
}
