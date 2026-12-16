import { BlockEditor, CodeViewSwitch } from "./block-editor";
import { useImperativeHandle, useState, useRef, useEffect } from "react";
import {
  ArrowUp,
  ArrowDown,
  Download,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import type { Project } from "@/lib/code-lab/project";
import {
  splitCells,
  packCells,
  notebookFile,
  readNotebook,
  type CellResult,
  type Cell,
} from "@/lib/code-lab/notebook";
import { runProject } from "@/lib/code-lab/runner";
import { download } from "./circuit";

function Plot({ values }: { values: number[] }) {
  const min = Math.min(...values),
    max = Math.max(...values);
  return (
    <figure className="mt-2 max-w-xl rounded-lg border border-stone-200 bg-white p-2">
      <svg
        viewBox="0 0 460 126"
        className="w-full"
        role="img"
        aria-label={
          "Plot of " + values.length + " values, " + min + " to " + max
        }
      >
        {[0, 1, 2].map((y) => (
          <g key={y}>
            <text x="4" y={17 + y * 48} fontSize="10" fill="#56605f">
              {Number((max - ((max - min) * y) / 2).toPrecision(3))}
            </text>
            <path
              d={"M54 " + (14 + y * 48) + "h395"}
              stroke="#dee5e2"
              strokeDasharray="3 4"
            />
          </g>
        ))}
        <polyline
          points={values
            .map(
              (v, i) =>
                `${54 + (395 * i) / (values.length - 1)},${110 - (96 * (v - min)) / (max - min || 1)}`,
            )
            .join(" ")}
          stroke="#087867"
          strokeWidth={2}
          fill="none"
        />
      </svg>
      <figcaption className="text-[11px] text-stone-500">
        {values.length} values · First {values[0].toPrecision(4)} · Last{" "}
        {values[values.length - 1].toPrecision(4)}
      </figcaption>
    </figure>
  );
}

export type NotebookControls = {
  run: (index: number) => void;
  stop: () => void;
  clear: () => void;
};
export function Notebook({
  controls,
  ask,
  project,
  change,
  report,
  autoRun,
  paused,
}: {
  project: Project;
  change: (next: Project) => void;
  report: (text: string) => void;
  autoRun: boolean;
  controls: React.Ref<NotebookControls>;
  ask?: (s: string) => void;
  paused: boolean;
}) {
  const [results, setResults] = useState<Record<number, CellResult>>({});
  const [running, setRunning] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(-1);
  const kernel = useRef<ReturnType<typeof runProject> | null>(null);
  const queue = useRef<{ index: number; source: string }[]>([]);
  const logs = useRef("");
  const cells = splitCells(project.code);
  const file = useRef<HTMLInputElement>(null);
  function stop() {
    kernel.current?.stop();
    kernel.current = null;
    queue.current = [];
    setRunning(null);
  }
  useImperativeHandle(controls, () => ({
    run,
    stop,
    clear: () => {
      logs.current = "";
      setMessage("");
      setResults({});
      report("");
    },
  }));
  function next() {
    const item = queue.current.shift();
    if (!item) {
      setRunning(null);
      return;
    }
    setRunning(item.index);
    kernel.current?.cell(item.index, item.source);
  }
  function run(index?: number) {
    if (paused) return;
    if (index === undefined) {
      stop();
      setResults({});
      logs.current = "";
      report("");
    }
    setMessage("");
    queue.current = cells
      .map((cell, i) => ({ ...cell, index: i }))
      .filter((c) => !c.markdown && (index === undefined || index === c.index));
    if (!queue.current.length) return;
    setRunning(queue.current[0].index);
    if (kernel.current) {
      next();
      return;
    }
    kernel.current = runProject(project, (event) => {
      if (event.type === "ready") next();
      if (event.type === "error") {
        setMessage(event.text);
        report(event.text);
        stop();
      }
      if (event.type === "cell") {
        setResults((prev) => ({ ...prev, [event.index]: event }));
        logs.current = (
          logs.current +
          "\nCell " +
          (event.index + 1) +
          "\n" +
          event.text +
          (event.error || "")
        ).slice(-2000);
        report(logs.current);
        if (event.error) {
          queue.current = [];
          setRunning(null);
        } else next();
      }
    });
  }
  useEffect(() => {
    if (autoRun) {
      const t = setTimeout(() => run(), 0);
      return () => clearTimeout(t);
    }
    // Only the explicitly approved project may trigger a run on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => kernel.current?.stop(), []);
  useEffect(() => {
    if (paused) {
      const t = setTimeout(stop, 0);
      return () => clearTimeout(t);
    }
  }, [paused]);

  function write(nextCells: Cell[], from = 0) {
    const code = packCells(nextCells);
    if (code.length > 24000 || nextCells.length > 40) {
      setMessage("Keep the notebook within 40 cells and 24,000 characters.");
      return;
    }
    setResults((prev) =>
      Object.fromEntries(
        Object.entries(prev).filter(([i]) => Number(i) < from),
      ),
    );
    change({ ...project, code });
    setMessage("");
    report("");
    logs.current = "";
  }
  function move(i: number, j: number) {
    const next = [...cells];
    next.splice(j, 0, ...next.splice(i, 1));
    write(next, Math.min(i, j));
    setEditing(-1);
  }
  async function read(f?: File) {
    if (!f) return;
    try {
      if (f.size > 300000) throw Error();
      const raw = await f.text();
      if (f.name.toLowerCase().endsWith(".csv")) {
        write([
          {
            title: "Imported CSV",
            markdown: false,
            source:
              "csv_data = " + JSON.stringify(raw) + "\nprint(csv_data[:250])",
          },
          ...cells,
        ]);
        return;
      }
      const code = readNotebook(JSON.parse(raw));
      if (code.length > 24000 || splitCells(code).length > 40) throw Error();
      if (
        window.confirm(
          "Replace the current notebook? Imported cells stay idle until you run them.",
        )
      ) {
        stop();
        setResults({});
        change({ ...project, code });
        report("");
      }
    } catch {
      setMessage(
        "Choose a small CSV or a Python notebook with up to 40 cells and 24,000 characters.",
      );
    } finally {
      if (file.current) file.current.value = "";
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#f6f7f5]">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white p-3">
        {running === null ? (
          <Button
            size="sm"
            variant="primary"
            icon={Play}
            disabled={paused}
            onClick={() => run()}
          >
            Run all
          </Button>
        ) : (
          <Button size="sm" icon={Square} onClick={stop}>
            Stop
          </Button>
        )}
        <Button
          size="sm"
          icon={RotateCcw}
          disabled={paused}
          onClick={() => {
            stop();
            setResults({});
            logs.current = "";
            report("");
            setMessage("Python session restarted.");
          }}
        >
          Restart
        </Button>
        <Button
          size="sm"
          icon={Upload}
          disabled={paused || running !== null}
          onClick={() => file.current?.click()}
        >
          Import
        </Button>
        <input
          className="hidden"
          type="file"
          accept=".ipynb,.csv"
          ref={file}
          onChange={(e) => void read(e.target.files?.[0])}
        />
        <Button
          size="sm"
          icon={Download}
          onClick={() => download("model.ipynb", notebookFile(project.code))}
        >
          .ipynb
        </Button>
        <CodeViewSwitch />
      </div>
      <div className="flex-1 overflow-auto p-3 sm:p-6">
        <div className="mx-auto max-w-4xl space-y-4">
          <p className="text-xs leading-5 text-stone-600">
            Cells share variables until you restart. Run all starts fresh.
            Import a small CSV or a Python notebook. Use{" "}
            <code>plot(values)</code> to graph a list.
          </p>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
          {cells.map((c, i) => {
            const result = results[i];
            function patch(changes: Partial<Cell>) {
              write(
                cells.map((item, j) =>
                  i === j ? { ...item, ...changes } : item,
                ),
                i,
              );
            }
            return (
              <article
                key={i}
                className={
                  "rounded-xl border bg-white shadow-sm " +
                  (running === i ? "border-teal-600" : "border-stone-200")
                }
              >
                <div className="flex items-center gap-2 p-3 text-xs">
                  {!c.markdown && (
                    <button
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-800 text-white"
                      disabled={running !== null || paused}
                      aria-label={"Run cell " + (i + 1)}
                      onClick={() => run(i)}
                    >
                      {running === i ? (
                        "…"
                      ) : (
                        <Play size={12} fill="currentColor" />
                      )}
                    </button>
                  )}
                  <span className="text-stone-400">{i + 1}</span>
                  <input
                    className="min-w-0 flex-1 font-semibold"
                    aria-label={"Cell " + (i + 1) + " title"}
                    maxLength={120}
                    value={c.title}
                    onChange={(e) => patch({ title: e.target.value })}
                    disabled={running !== null || paused}
                  />
                  {c.markdown && (
                    <button onClick={() => setEditing(editing === i ? -1 : i)}>
                      {editing === i ? "Preview" : "Edit"}
                    </button>
                  )}
                  <button
                    aria-label="Move cell up"
                    disabled={paused || i === 0 || running !== null}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    aria-label="Move cell down"
                    disabled={
                      paused || i === cells.length - 1 || running !== null
                    }
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    aria-label="Delete cell"
                    disabled={paused || cells.length <= 1 || running !== null}
                    onClick={() =>
                      write(
                        cells.filter((_, j) => j !== i),
                        i,
                      )
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                {c.markdown && editing !== i ? (
                  <div className="lab-reply p-4">
                    <ReactMarkdown
                      allowedElements={[
                        "p",
                        "em",
                        "strong",
                        "ol",
                        "ul",
                        "li",
                        "code",
                        "pre",
                        "br",
                      ]}
                      unwrapDisallowed
                    >
                      {c.source}
                    </ReactMarkdown>
                  </div>
                ) : !c.markdown ? (
                  <div
                    className="cell-code"
                    style={
                      {
                        "--cell-height":
                          Math.max(
                            160,
                            Math.min(
                              510,
                              82 + 21 * c.source.split("\n").length,
                            ),
                          ) + "px",
                      } as React.CSSProperties
                    }
                  >
                    <BlockEditor
                      syntax="python"
                      board="notebook"
                      code={c.source}
                      label={"Cell " + (i + 1) + " source"}
                      ask={ask}
                      disabled={paused || running !== null}
                      run={() => run(i)}
                      write={(source) => patch({ source })}
                    />
                  </div>
                ) : (
                  <textarea
                    className="lab-source block w-full resize-y rounded-b-xl bg-[#19232d] px-4 text-[#dbf4ec]"
                    value={c.source}
                    aria-label={"Cell " + (i + 1) + " source"}
                    spellCheck={false}
                    readOnly={paused || running !== null}
                    rows={Math.min(
                      22,
                      Math.max(3, c.source.split("\n").length),
                    )}
                    onChange={(e) => patch({ source: e.target.value })}
                  />
                )}
                {result && (
                  <div className="p-4">
                    <pre
                      className={
                        "overflow-auto text-xs leading-5 whitespace-pre-wrap " +
                        (result.error ? "text-red-700" : "text-stone-700")
                      }
                    >
                      {result.text || (!result.error ? "Done" : "")}
                      {result.error}
                    </pre>
                    {result.plot.length > 1 && <Plot values={result.plot} />}
                  </div>
                )}
              </article>
            );
          })}
          <div className="flex gap-2 pb-6">
            {[false, true].map((markdown) => (
              <Button
                key={String(markdown)}
                icon={Plus}
                disabled={paused || running !== null}
                onClick={() => {
                  if (markdown) setEditing(cells.length);
                  write(
                    [
                      ...cells,
                      {
                        title: markdown ? "Notes" : "Python",
                        markdown,
                        source: "",
                      },
                    ],
                    cells.length,
                  );
                }}
              >
                {markdown ? "Text" : "Code"}
              </Button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
