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
  ArrowDown,
  ArrowUp,
  Download,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  boards,
  generateSketch,
  pinName,
  type Block,
  type Project,
} from "@/lib/code-lab/project";
import { download } from "./circuit";

const labels: Record<Block["action"], string> = {
  high: "Set high",
  low: "Set low",
  wait: "Wait (ms)",
  pwm: "PWM",
  read: "Print input",
  print: "Print",
  tone: "Tone (Hz)",
  quiet: "Silence",
};
function Blocks({
  blocks,
  write,
}: {
  blocks: Block[];
  write: (b: Block[]) => void;
}) {
  const [action, setAction] = useState<Block["action"]>("wait");
  function move(i: number, j: number) {
    const next = [...blocks];
    next.splice(j, 0, ...next.splice(i, 1));
    write(next);
  }
  return (
    <div className="min-h-36 flex-1 overflow-y-auto bg-[#f4f5f2] p-3 text-xs text-stone-900">
      <div className="mb-3 flex items-center gap-2">
        <select
          className="rounded-md border border-stone-300 bg-white p-1.5"
          value={action}
          aria-label="Block type"
          onChange={(e) => setAction(e.target.value as Block["action"])}
        >
          {Object.entries(labels).map(([a, v]) => (
            <option value={a} key={a}>
              {v}
            </option>
          ))}
        </select>
        <button
          className="flex items-center gap-1 rounded-md bg-stone-900 px-2 py-1.5 text-white"
          disabled={blocks.length >= 60}
          onClick={() =>
            write([
              ...blocks,
              {
                action,
                value: action === "wait" ? 500 : action === "tone" ? 440 : 1,
                pin: action === "pwm" ? 9 : 13,
              },
            ])
          }
        >
          <Plus size={13} />
          Add block
        </button>
      </div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-600">
        Repeat forever
      </p>
      {blocks.map((b, i) => {
        function patch(p: Partial<Block>) {
          write(blocks.map((item, j) => (i === j ? { ...item, ...p } : item)));
        }
        return (
          <div
            key={i}
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData("application/x-block", String(i))
            }
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const from = e.dataTransfer.getData("application/x-block");
              if (from && blocks[Number(from)]) move(Number(from), i);
            }}
            className={
              "mb-1 flex cursor-grab flex-wrap items-center gap-1.5 rounded-lg border border-black/5 p-1.5 " +
              (b.action === "wait"
                ? "bg-[#ffe397]"
                : b.action === "print" || b.action === "read"
                  ? "bg-[#cebff4]"
                  : "bg-[#9ce5dc]")
            }
          >
            <strong className="min-w-16">{labels[b.action]}</strong>
            {!["wait", "print"].includes(b.action) && (
              <select
                aria-label={"Pin for block " + (i + 1)}
                className="rounded bg-white/80 p-1"
                value={b.pin}
                onChange={(e) => patch({ pin: Number(e.target.value) })}
              >
                {boards.uno.pins.map((n) => (
                  <option key={n} value={n}>
                    {pinName("uno", n)}
                  </option>
                ))}
              </select>
            )}
            {["wait", "print", "pwm", "tone"].includes(b.action) && (
              <input
                className="w-16 rounded bg-white/80 p-1"
                type="number"
                aria-label={labels[b.action] + " " + (i + 1)}
                value={b.value}
                min={0}
                max={b.action === "pwm" ? 255 : 60000}
                onChange={(e) =>
                  patch({
                    value: Math.max(
                      0,
                      Math.min(
                        b.action === "pwm" ? 255 : 60000,
                        Math.trunc(Number(e.target.value)),
                      ),
                    ),
                  })
                }
              />
            )}
            <button
              className="ml-auto p-1"
              disabled={!i}
              aria-label="Move up"
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp size={13} />
            </button>
            <button
              className="p-1"
              disabled={i === blocks.length - 1}
              aria-label="Move down"
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown size={13} />
            </button>
            <button
              className="p-1"
              aria-label="Delete block"
              onClick={() => write(blocks.filter((_, j) => j !== i))}
            >
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function highlight(code: string, python: boolean) {
  const tokens = code.split(
    python
      ? /(#[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:from|import|print|async|def|await|for|in|while|True|False|return|if|else|None|class|try|except)\b|\b\d+(?:\.\d+)?\b)/g
      : /(\/\/[^\n]*|#[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:function|const|let|var|void|int|float|bool|long|return|if|else|for|of|while|true|false|HIGH|LOW|INPUT|OUTPUT|pinMode|digitalWrite|delay|analogWrite|Serial|console)\b|\b\d+(?:\.\d+)?\b)/g,
  );
  return tokens.map((s, i) =>
    i % 2 === 0 ? (
      s
    ) : (
      <span
        key={i}
        style={{
          color: /^(#|\/\/)/.test(s)
            ? "#9aa9b7"
            : /^["']/.test(s)
              ? "#bbea92"
              : /^\d/.test(s)
                ? "#ffca85"
                : /^[A-Z]/.test(s)
                  ? "#83e2ed"
                  : "#c5acf9",
        }}
      >
        {s}
      </span>
    ),
  );
}
function TextEditor({
  code,
  python,
  write,
}: {
  code: string;
  python: boolean;
  write?: (code: string) => void;
}) {
  const mirror = useRef<HTMLPreElement>(null);
  const numbers = useRef<HTMLPreElement>(null);
  return (
    <div className="relative min-h-36 flex-1 overflow-hidden bg-[#18212a]">
      <pre
        aria-hidden
        ref={numbers}
        className="lab-source absolute inset-y-0 left-0 w-10 overflow-hidden pr-2 text-right text-[#8594a0]"
      >
        {code
          .split("\n")
          .map((_, i) => i + 1)
          .join("\n")}
      </pre>
      <div className="absolute inset-y-0 right-0 left-10">
        <pre
          ref={mirror}
          aria-hidden
          className="lab-source pointer-events-none absolute inset-0 overflow-hidden text-[#e6eff5]"
        >
          {highlight(code, python)}
          {"\n"}
        </pre>
        <textarea
          wrap="off"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          maxLength={24000}
          readOnly={!write}
          aria-label={write ? "Source code" : "Generated C++"}
          value={code}
          onChange={(e) => write?.(e.target.value)}
          className="lab-source absolute inset-0 h-full w-full resize-none overflow-auto border-0 bg-transparent text-transparent caret-white outline-none selection:bg-cyan-400/30"
          onScroll={(e) => {
            mirror.current?.scrollTo(
              e.currentTarget.scrollLeft,
              e.currentTarget.scrollTop,
            );
            numbers.current?.scrollTo(0, e.currentTarget.scrollTop);
          }}
          onKeyDown={(e) => {
            if (
              !write ||
              e.key !== "Tab" ||
              e.shiftKey ||
              e.ctrlKey ||
              e.altKey ||
              code.length > 23995
            )
              return;
            e.preventDefault();
            const el = e.currentTarget,
              a = el.selectionStart,
              b = el.selectionEnd,
              space = python ? "    " : "  ";
            write(code.slice(0, a) + space + code.slice(b));
            requestAnimationFrame(() =>
              el.setSelectionRange(a + space.length, a + space.length),
            );
          }}
        />
      </div>
    </div>
  );
}

export function Editor({
  project,
  change,
}: {
  project: Project;
  change: (p: Project) => void;
}) {
  const [mode, setMode] = useState("Text");
  const { code, board, blocks } = project;
  const language = languageOf(project);
  const view = blocks ? mode : "Text";
  function write(next: Block[]) {
    change({ ...project, blocks: next, code: generateSketch(next) });
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#202b36] px-3 py-2 text-xs text-white">
        <span className="flex gap-1" aria-hidden>
          {["#fd6a61", "#ffc548", "#59d78e"].map((c) => (
            <i
              key={c}
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: c }}
            />
          ))}
        </span>
        <select
          aria-label="Programming language"
          title={languageHelp(project)}
          className="mr-auto max-w-36 rounded-md bg-[#344554] p-1 text-xs"
          value={language}
          onChange={(e) => {
            const next = switchLanguage(project, e.target.value as Language);
            setMode(next.blocks ? "Blocks + Text" : "Text");
            change(next);
          }}
        >
          {choices(board).map((lang) => (
            <option key={lang} value={lang}>
              {languageInfo[lang].name}
            </option>
          ))}
        </select>
        {language === "cpp" ? (
          <select
            value={view}
            aria-label="Code mode"
            className="max-w-36 rounded-md bg-[#344554] p-1 text-xs"
            onChange={(e) => {
              if (!blocks && e.target.value !== "Text") {
                if (
                  !window.confirm(
                    "Start a fresh block program? This replaces the text sketch. You can undo this change.",
                  )
                )
                  return;
                write([]);
              }
              setMode(e.target.value);
            }}
          >
            {["Blocks", "Blocks + Text", "Text"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        ) : null}
        <button
          className="p-1"
          aria-label="Download source"
          title="Download source"
          onClick={() => download(languageInfo[language].file, code)}
        >
          <Download size={15} />
        </button>
      </div>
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
      {view !== "Text" && blocks && <Blocks blocks={blocks} write={write} />}
      {view === "Blocks + Text" && (
        <span className="bg-[#26323e] px-3 py-1.5 text-xs text-stone-300">
          Generated C++ · edit the blocks above
        </span>
      )}
      {view !== "Blocks" && (
        <TextEditor
          python={language === "python"}
          code={code}
          write={
            view === "Text"
              ? (next) => change({ ...project, code: next, blocks: undefined })
              : undefined
          }
        />
      )}
    </div>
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
