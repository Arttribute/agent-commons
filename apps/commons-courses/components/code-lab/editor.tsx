import {
  choices,
  languageInfo,
  languageOf,
  languageHelp,
  switchLanguage,
  type Language,
} from "@/lib/code-lab/languages";
import { useState, useRef, useEffect } from "react";
import {
  ChevronDown,
  ChevronUp,
  MessageCircle,
  Download,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { type Project } from "@/lib/code-lab/project";
import { withCode } from "@/lib/code-lab/code-blocks";
import { BlockEditor } from "./block-editor";
import { download } from "./circuit";

export function Editor({
  project,
  starter,
  disabled,
  change,
  ask,
}: {
  project: Project;
  starter: Project;
  disabled: boolean;
  change: (p: Project) => void;
  ask?: (s: string) => void;
}) {
  const { code, board } = project;
  const language = languageOf(project);
  const canRestore =
    starter.board === board &&
    languageOf(starter) === language &&
    starter.code.trim() &&
    code !== starter.code;
  return (
    <BlockEditor
      disabled={disabled}
      key={language}
      syntax={language}
      board={board}
      code={code}
      label="Source code"
      ask={ask}
      write={(next, viaBlocks) => change(withCode(project, next, viaBlocks))}
      footer={
        <details className="border-b border-white/10 bg-[#202b36] px-3 py-1 text-[11px] leading-5 text-slate-300">
          <summary className="cursor-pointer">
            {languageInfo[language].file} ·{" "}
            {language === "cpp"
              ? "AVR compiler"
              : board === "uno" || board === "pico"
                ? "Simulated GPIO"
                : "Playground"}
          </summary>
          <p className="mb-2">
            {languageHelp(project)} Each language keeps its own draft.
          </p>
        </details>
      }
    >
      <select
        aria-label="Programming language"
        title={languageHelp(project)}
        className="max-w-36 rounded-md bg-[#344554] p-1 text-xs"
        value={language}
        onChange={(e) =>
          change(switchLanguage(project, e.target.value as Language))
        }
      >
        {choices(board).map((lang) => (
          <option key={lang} value={lang}>
            {languageInfo[lang].name}
          </option>
        ))}
      </select>
      {canRestore && (
        <button
          type="button"
          className="flex items-center gap-1 p-1 text-xs"
          aria-label="Restore starter code"
          title="Restore starter code without changing wiring or artwork"
          onClick={() => {
            if (
              code.trim() &&
              !window.confirm(
                "Restore the starter code for this language? Your parts, wiring and artwork will stay in place. You can undo this change.",
              )
            )
              return;
            change({ ...project, code: starter.code, blocks: starter.blocks });
          }}
        >
          <RotateCcw size={14} />
          {(!code.trim() || project.blocks?.length === 0) &&
            "Restore starter code"}
        </button>
      )}
      <button
        className="p-1"
        aria-label="Download source"
        title="Download source"
        onClick={() => download(languageInfo[language].file, code)}
      >
        <Download size={15} />
      </button>
    </BlockEditor>
  );
}

export function Monitor({
  output,
  clear,
  error,
  serial,
  ask,
}: {
  output: string;
  clear: () => void;
  error: boolean;
  serial: boolean;
  ask?: (subject: string) => void;
}) {
  const [plot, setPlot] = useState(false);
  const [closed, collapse] = useState(false);
  const hidden = closed && !error;
  const log = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [output, hidden]);
  const values = plot
    ? output
        .split(/\r?\n/)
        .slice(-81)
        .map((line) => Number.parseFloat(line))
        .filter(Number.isFinite)
    : [];
  const max = Math.max(1, ...values),
    min = Math.min(0, ...values);
  return (
    <div
      className={
        "flex flex-col border-t border-white/15 bg-[#11191f] text-xs " +
        (hidden ? "shrink-0" : "h-[25%] min-h-32")
      }
    >
      <div className="flex items-center gap-3 border-b border-white/10 px-3 py-2 text-stone-300">
        <button
          className={"mr-auto " + (!plot ? "text-white" : "")}
          onClick={() => {
            setPlot(false);
            if (!plot || hidden) collapse(!hidden);
          }}
        >
          {serial ? "Serial monitor" : "Console"}
        </button>
        <button
          className={plot ? "text-teal-300" : ""}
          onClick={() => {
            setPlot(!plot || hidden);
            collapse(false);
          }}
        >
          Plot
        </button>
        {ask && output && (
          <button
            aria-label="Ask about output"
            title="Ask about output"
            onClick={() =>
              ask(
                error
                  ? "Latest error"
                  : serial
                    ? "Serial monitor"
                    : "Console output",
              )
            }
          >
            <MessageCircle size={15} />
          </button>
        )}
        <button aria-label="Clear output" onClick={clear}>
          <Trash2 size={14} />
        </button>
        {!error && (
          <button
            aria-label={hidden ? "Expand monitor" : "Collapse monitor"}
            onClick={() => collapse(!hidden)}
          >
            {hidden ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        )}
      </div>
      {hidden ? null : plot && !error && values.length >= 2 ? (
        <svg
          className="h-full w-full"
          viewBox="0 0 300 90"
          preserveAspectRatio="none"
        >
          <polyline
            points={values
              .map(
                (v, i) =>
                  `${10 + (i * 280) / (values.length - 1)},${80 - ((v - min) / (max - min)) * 70}`,
              )
              .join(" ")}
            fill="none"
            stroke="#65dece"
            strokeWidth={2}
          />
        </svg>
      ) : (
        <pre
          className={
            "min-h-0 flex-1 overflow-auto p-3 leading-5 whitespace-pre-wrap break-words " +
            (error ? "text-red-300" : "text-teal-200")
          }
          ref={log}
        >
          {output ||
            (plot
              ? "Print two or more numeric lines to draw a graph."
              : "Run your program to see output here.")}
        </pre>
      )}
    </div>
  );
}
