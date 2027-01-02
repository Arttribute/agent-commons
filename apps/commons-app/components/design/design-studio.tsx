"use client";
import { useCallback, useMemo, useState, useEffect, useRef } from "react";
import { SketchEditor } from "./sketch-editor";
import { Device, Program } from "./device";
import {
  Box,
  PenLine,
  Cpu,
  CircuitBoard,
  DraftingCompass,
  Download,
  Pause,
  Play,
  Undo2,
  Redo2,
  ChevronDown,
  Loader2,
  ChartSpline,
  Wind,
  ArrowLeft,
} from "lucide-react";
import EngineeringStudio from "./engineering-studio";
import WindTunnel from "./wind-tunnel";
import ModelWiring from "./model-wiring";
import StrideField from "./stride-field";
import FlightStudio from "./flight-studio";
import Workshop from "./workshop";
import ModelStudio, {
  type ModelReview,
  type ModelControls,
} from "../../../commons-courses/components/code-lab/model-studio";
import { Circuit } from "../../../commons-courses/components/code-lab/circuit";
import {
  parts,
  type Kind,
  type Project,
  type Point,
} from "../../../commons-courses/lib/code-lab/project";
import {
  addPart,
  resolveCircuit,
} from "../../../commons-courses/lib/code-lab/wiring";
import { circuitProject, updateCircuit } from "@/lib/circuit-design";
import {
  designSchema,
  exportFormats,
  formatLabels,
  readDesign,
  saveDesign,
  type Design,
  type CircuitDesign,
} from "@/lib/designs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { useCanvasStore } from "@/stores/canvas-store";
import type { StageProps } from "@/components/canvas/stages/stage-kit";
import { TextStage } from "@/components/canvas/stages/text-stage";
import { CadEditor } from "./cad-editor";
import { DesignNotes, type SheetReview } from "./design-notes";
import { downloadDesign } from "./export";

const names = {
  sketch: "Sketchbook",
  firmware: "Controller",
  model: "3D model",
  circuit: "Circuit",
  cad: "CAD drawing",
};
const empty: number[] = [];
// Keep a bounded, in-memory draft per file for in-app navigation and history.
const drafts = new Map<string, Design>();
const remember = (id: string, d?: Design) => {
  drafts.delete(id);
  if (d) drafts.set(id, d);
  if (drafts.size > 10) drafts.delete(drafts.keys().next().value!);
};

function CircuitEditor({
  design,
  change,
  review,
  p,
  values,
  input,
  running,
}: {
  p: ReturnType<typeof circuitProject>;
  values: number[];
  input: (i: number, value: number) => void;
  running: boolean;
  design: CircuitDesign;
  change: (d: Design) => void;
  review: (r: SheetReview | null) => void;
}) {
  const [mode, setMode] = useState("Circuit");
  const [selected, select] = useState(-1);
  const controls = useRef<ModelControls>(null);

  const { issue } = resolveCircuit(p);
  const part = design.components[selected];
  const register = useCallback(
    (
      r: {
        svg: SVGSVGElement;
        selected: number;
        wireIndex: number;
        selectWire: (i: number) => void;
      } | null,
    ) => {
      review(
        r && {
          ...r,
          focus: (index, wire) => {
            select(wire == null ? index : -1);
            r.selectWire(wire ?? -1);
          },
        },
      );
    },
    [review],
  );
  function add(kind: Kind, at?: Point) {
    const next = addPart(p, kind, at);
    if (next === p) return;
    change(updateCircuit(design, next));
    select(p.components.length);
    if (mode === "Parts list") setMode("Circuit");
  }
  return (
    <>
      <div className="min-h-0 flex-1">
        <Circuit
          project={p}
          values={values}
          selected={selected}
          select={select}
          change={(next) => change(updateCircuit(design, next))}
          input={input}
          add={add}
          definitions={[]}
          focus={false}
          toggleFocus={() => {}}
          mode={mode}
          setMode={setMode}
          toolbar={
            <>
              <select
                aria-label="Board"
                value={design.board}
                title={
                  design.code
                    ? "Remove the program before changing boards"
                    : design.wires.length
                      ? "Remove the wires before changing boards"
                      : "Board"
                }
                disabled={!!design.wires.length || !!design.code}
                onChange={(e) =>
                  change({
                    ...design,
                    board: e.target.value as CircuitDesign["board"],
                  })
                }
              >
                <option value="uno">Arduino Uno</option>
                <option
                  value="pico"
                  disabled={design.components.some((c) => c.kind === "sonar")}
                >
                  Pico
                </option>
              </select>
              <select
                aria-label="Add part"
                value=""
                disabled={design.components.length >= 16}
                onChange={(e) => add(e.target.value as Kind)}
              >
                <option value="" disabled>
                  + Add part
                </option>
                {(Object.keys(parts) as Kind[]).map((k) => (
                  <option
                    key={k}
                    value={k}
                    disabled={k === "sonar" && design.board === "pico"}
                  >
                    {parts[k].name}
                  </option>
                ))}
              </select>
              {part?.kind === "resistor" && (
                <label key={selected + "-" + part.ohms}>
                  Resistance{" "}
                  <input
                    aria-label="Resistance"
                    type="number"
                    min={1}
                    className="w-20"
                    defaultValue={part.ohms ?? 220}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      const ohms = e.currentTarget.valueAsNumber;
                      if (ohms !== (part.ohms ?? 220))
                        change({
                          ...design,
                          components: design.components.map((c, i) =>
                            i === selected ? { ...c, ohms } : c,
                          ),
                        });
                    }}
                  />{" "}
                  Ω
                </label>
              )}
              <span className="design-wide truncate text-stone-500">
                {issue ||
                  "Concept wiring · Check values and pinouts before building."}
              </span>
            </>
          }
          controls={controls}
          review={register}
          paused={false}
          active={running}
          frozen={false}
        />
      </div>
    </>
  );
}

function Editor({
  stage,
  original,
  local,
}: {
  stage: StageProps;
  original: Design;
  local: boolean;
}) {
  const id = stage.preview.itemId;
  const [history, setHistory] = useState(() => {
    const draft = drafts.get(id);
    return {
      past: draft ? [original] : ([] as Design[]),
      design: draft ?? original,
      future: [] as Design[],
    };
  });
  const { past, design, future } = history;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signals, showSignals] = useState(false);
  const [mode, setMode] = useState<
    "editor" | "studies" | "wind" | "flight" | "pitch" | "wiring"
  >("editor");
  const [studySeed, seed] =
    useState<import("../../../commons-api/src/media/engineering").Study>();
  const showEditor = () => {
    showSignals(false);
    seed(undefined);
    setMode("editor");
  };
  const [playing, play] = useState(false);
  const [model, setModel] = useState<ModelReview | null>(null);
  const [sheet, setSheet] = useState<SheetReview | null>(null);
  const dirty = JSON.stringify(design) !== JSON.stringify(original);
  useEffect(() => {
    remember(id, dirty ? design : undefined);
    if (!dirty) return;
    const leave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [id, design, dirty]);
  const change = useCallback((next: Design) => {
    const result = designSchema.safeParse(next);
    if (!result.success) {
      setError("Check this change. " + result.error.issues[0].message);
      return;
    }
    setError("");
    setHistory((h) =>
      JSON.stringify(h.design) === JSON.stringify(result.data)
        ? h
        : {
            past: [...h.past.slice(-49), h.design],
            design: result.data,
            future: [],
          },
    );
  }, []);
  const modelProject = useMemo<Project | undefined>(
    () =>
      design.kind !== "model"
        ? undefined
        : {
            board: "model",
            code: "",
            components: [],
            model: { name: design.name, items: design.items },
            wires: design.links,
          },
    [design],
  );
  const updateModel = useCallback(
    (p: Project) => {
      if (!p.model || design.kind !== "model") return;
      const ids = new Set(
        p.model.items.flatMap((part) => part.contacts?.map((t) => t.id) ?? []),
      );
      change({
        kind: "model",
        version: 1,
        ...p.model,
        study: design.study,
        flight: p.model.items.some((part) => part.flightRole)
          ? design.flight
          : undefined,
        rig: p.model.items.some((part) => part.hinge) ? design.rig : undefined,
        links: design.links?.filter((l) => ids.has(l.from) && ids.has(l.to)),
      });
    },
    [change, design],
  );
  async function save() {
    if (busy || !dirty || local) return;
    setBusy(true);
    setError("");
    try {
      await saveDesign(design, id);
      window.dispatchEvent(new CustomEvent("library-changed"));
      remember(id);
      useCanvasStore.getState().bumpRevision();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save the design.");
      setBusy(false);
    }
  }
  const focus = stage.notes.find((n) => n.annotationId === stage.focusedNoteId);
  const focusModel = (
    focus?.metadata as { target?: { design?: { assembly?: boolean } } }
  )?.target?.design?.assembly;
  const Icon =
    design.kind === "sketch"
      ? PenLine
      : design.kind === "firmware"
        ? Cpu
        : design.kind === "model"
          ? Box
          : design.kind === "cad"
            ? DraftingCompass
            : CircuitBoard;
  return (
    <section
      className="design-studio code-lab relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-xl border border-stone-200 bg-white text-stone-800 shadow-sm"
      aria-label={names[design.kind]}
    >
      <div className="design-bar border-b border-stone-200">
        <Icon className="shrink-0" size={16} />
        <strong className="design-type font-medium">
          {names[design.kind]}
        </strong>
        {dirty && (
          <span className="design-wide truncate text-stone-500">
            Unsaved changes
          </span>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {mode !== "editor" && mode !== "flight" && (
            <button data-commons-details="" onClick={showEditor}>
              <ArrowLeft size={14} />
              Editor
            </button>
          )}
          {mode === "wiring" &&
            design.kind === "model" &&
            design.rig === "stride-v1" && (
              <button
                data-commons-details=""
                onClick={() => {
                  showSignals(true);
                  setMode("editor");
                }}
              >
                Test in 3D
              </button>
            )}
          {design.kind === "model" && design.items.length > 0 && (
            <button
              data-commons-details=""
              aria-label="Wind tunnel"
              title="Wind tunnel"
              aria-pressed={mode === "wind"}
              onClick={() => {
                play(false);
                setMode(mode === "wind" ? "editor" : "wind");
              }}
            >
              <Wind size={15} />
              <span className="design-wide">Wind tunnel</span>
            </button>
          )}
          <button
            data-commons-details=""
            title="Studies"
            aria-label="Studies"
            aria-pressed={mode === "studies"}
            onClick={() => {
              play(false);
              seed(undefined);
              setMode(mode === "studies" ? "editor" : "studies");
            }}
          >
            <ChartSpline size={15} />
            <span className="design-wide">Studies</span>
          </button>
          {mode === "editor" && design.kind === "model" && !design.rig && (
            <button
              data-commons-details=""
              aria-label={playing ? "Pause motion" : "Preview motion"}
              title={playing ? "Pause motion" : "Preview motion"}
              aria-pressed={playing}
              onClick={() => play(!playing)}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
          )}
          <button
            disabled={!past.length || busy}
            title="Undo"
            aria-label="Undo"
            onClick={() => {
              setHistory({
                past: past.slice(0, -1),
                design: past.at(-1)!,
                future: [design, ...future],
              });
              setError("");
            }}
          >
            <Undo2 size={15} />
          </button>
          <button
            disabled={!future.length || busy}
            aria-label="Redo"
            title="Redo"
            onClick={() => {
              setHistory({
                past: [...past, design],
                design: future[0],
                future: future.slice(1),
              });
              setError("");
            }}
          >
            <Redo2 size={15} />
          </button>
        </div>
        {
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button aria-label="Export design">
                <Download size={14} /> Export <ChevronDown size={12} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {exportFormats(design).map((f) => (
                <DropdownMenuItem
                  key={f}
                  onSelect={() =>
                    void downloadDesign(design, f).catch(() =>
                      setError("Couldn’t export this design."),
                    )
                  }
                >
                  {f === "zip" && design.kind === "model"
                    ? "Build files · ZIP"
                    : formatLabels[f]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        }
        {!local && (
          <button
            className="design-save"
            disabled={busy || !dirty}
            onClick={() => void save()}
          >
            {busy && <Loader2 className="animate-spin" size={14} />}Save version
          </button>
        )}
      </div>
      {(error || (dirty && stage.tool !== "interact")) && (
        <p
          role="status"
          className="px-3 py-1 text-xs text-amber-800 bg-amber-50"
        >
          {error || "Save or undo your changes to mark this version."}
        </p>
      )}
      <div className="relative flex flex-col flex-1 min-h-0" inert={busy}>
        {mode === "wiring" && design.kind === "model" ? (
          <ModelWiring design={design} change={change} />
        ) : mode === "pitch" &&
          design.kind === "model" &&
          design.rig === "stride-v1" ? (
          <StrideField design={design} />
        ) : mode === "studies" ? (
          <EngineeringStudio
            initial={studySeed}
            key={JSON.stringify(design.study)}
            design={design}
            change={change}
          />
        ) : mode === "wind" &&
          design.kind === "model" &&
          design.items.length ? (
          <WindTunnel
            design={design}
            study={(v) => {
              seed(v);
              setMode("studies");
            }}
          />
        ) : design.kind === "model" && design.flight && mode === "flight" ? (
          <FlightStudio design={design} change={change} exit={showEditor} />
        ) : modelProject ? (
          <ModelStudio
            project={modelProject}
            initialSignals={signals}
            wiring={
              modelProject.model?.items.length
                ? () => {
                    play(false);
                    setMode("wiring");
                  }
                : undefined
            }
            pitch={
              design.kind === "model" && design.rig === "stride-v1"
                ? () => setMode("pitch")
                : undefined
            }
            stride={design.kind === "model" && design.rig === "stride-v1"}
            flight={
              design.kind === "model" && design.flight
                ? () => setMode("flight")
                : undefined
            }
            workshop={
              design.kind === "model"
                ? (props) => <Workshop {...props} design={design} />
                : undefined
            }
            change={updateModel}
            values={empty}
            active={playing}
            playMotion={play}
            paused={false}
            frozen={false}
            review={setModel}
          />
        ) : design.kind === "sketch" ? (
          <SketchEditor design={design} change={change} review={setSheet} />
        ) : design.kind === "firmware" ? (
          <Program
            code={design.code}
            board={design.board}
            change={(code) => change({ ...design, code })}
          />
        ) : design.kind === "circuit" ? (
          <Device
            design={design}
            local={local}
            change={change}
            model={setModel}
            focusModel={focusModel}
            circuit={(p, values, input, running) => (
              <CircuitEditor
                p={p}
                values={values}
                input={input}
                running={running}
                design={design}
                change={change}
                review={setSheet}
              />
            )}
          />
        ) : design.kind === "cad" ? (
          <CadEditor design={design} change={change} review={setSheet} />
        ) : null}
      </div>
      <DesignNotes
        stage={stage}
        design={design}
        dirty={dirty}
        model={model}
        sheet={sheet}
      />
    </section>
  );
}

export default function DesignStudio({
  local = false,
  ...stage
}: StageProps & { local?: boolean }) {
  const original = useMemo(
    () => readDesign(stage.preview.content),
    [stage.preview.content],
  );
  if (!original) return <TextStage {...stage} />;
  return (
    <div className="absolute inset-x-2 top-[64px] bottom-[82px] sm:inset-x-3">
      <Editor
        key={stage.preview.itemId}
        stage={stage}
        original={original}
        local={local}
      />
    </div>
  );
}
