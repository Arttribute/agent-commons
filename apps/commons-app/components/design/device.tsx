"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { strikerSketch } from "../../../commons-api/src/media/striker";
import { steps } from "@/lib/striker-guide";
import { FilePlus2, FolderOpen, Play, Square } from "lucide-react";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogContent,
} from "@/components/ui/dialog";
import { circuitProject } from "@/lib/circuit-design";
import {
  readDesign,
  saveDesign,
  type CircuitDesign,
  type Design,
} from "@/lib/designs";
import { desktopApiFetch } from "@/lib/desktop-api-fetch";
import { useToast } from "@/hooks/use-toast";
import { runProject } from "../../../commons-courses/lib/code-lab/runner";
import { resolveCircuit } from "../../../commons-courses/lib/code-lab/wiring";
import { type ModelReview } from "../../../commons-courses/components/code-lab/model-studio";
import Workshop from "./workshop";
import ModelStudio from "../../../commons-courses/components/code-lab/model-studio";
import type { Project } from "../../../commons-courses/lib/code-lab/project";

export function Program({
  board,
  code,
  change,
}: {
  board: "uno" | "pico";
  code: string;
  change: (code: string) => void;
}) {
  const [value, setValue] = useState(code);
  useEffect(() => setValue(code), [code]);
  return (
    <div className="min-h-0 flex flex-1 flex-col">
      <div className="flex justify-between bg-muted px-3 py-2 text-xs text-muted-foreground">
        <span>
          {board === "uno" ? "Arduino Uno · C++" : "Pico · MicroPython"}
        </span>
        <span>Review before running</span>
      </div>
      <textarea
        aria-label="Controller code"
        className="w-full min-h-0 flex-1 resize-none bg-background p-4 font-mono text-sm leading-6 outline-none [tab-size:4]"
        spellCheck={false}
        placeholder={
          board === "uno"
            ? "void setup() {}\nvoid loop() {}"
            : "from machine import Pin"
        }
        value={value}
        maxLength={20000}
        onChange={(e) => {
          setValue(e.target.value);
          change(e.target.value);
        }}
      />
    </div>
  );
}

export function Device({
  design,
  change,
  circuit,
  model,
  local,
  focusModel,
}: {
  design: CircuitDesign;
  change: (d: Design) => void;
  circuit: (
    p: ReturnType<typeof circuitProject>,
    values: number[],
    input: (i: number, value: number) => void,
    running: boolean,
  ) => React.ReactNode;
  model: (m: ModelReview | null) => void;
  local: boolean;
  focusModel?: boolean;
}) {
  const { toast } = useToast();
  const bench =
    design.kit === "striker-v1" && design.board === "uno" && !!design.model;
  const [tab, setTab] = useState(bench ? "3D" : "Wiring");
  // An assistant may drive only the bundled, virtual demo. Edited sketches
  // always require a person's explicit Run action.
  const demo = bench && design.code === strikerSketch;
  const [target, setTarget] = useState(false);
  const [guide, setGuide] = useState(false);
  const [link, setLink] = useState(false);
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);
  const [output, show] = useState<number[]>([]);
  const [consoleText, log] = useState("");
  const run = useRef<ReturnType<typeof runProject> | null>(null);
  const project = useMemo(() => circuitProject(design), [design]);
  const [inputs, setInputs] = useState(project.components);
  const simulation = useMemo(() => resolveCircuit(project), [project]);
  const stop = useCallback(() => {
    run.current?.stop();
    run.current = null;
    setRunning(false);
    setTarget(false);
    log("");
    show([]);
    setMessage("");
  }, []);
  useEffect(() => {
    stop();
    setInputs(project.components);
    return () => run.current?.stop();
  }, [stop, project]);
  useEffect(() => {
    if (focusModel) setTab("3D");
  }, [focusModel]);
  useEffect(() => {
    if (!bench || !running) return;
    const tick = setInterval(() => {
      run.current?.serial(".");
      if (target) run.current?.serial("t");
    }, 450);
    return () => clearInterval(tick);
  }, [bench, running, target]);
  function start() {
    if (!design.code?.trim()) {
      setTab("Code");
      setMessage("Add the controller code to run a simulation.");
      return;
    }
    if (simulation.issue) {
      setTab("Wiring");
      setMessage(simulation.issue);
      return;
    }
    stop();
    if (bench) setTab("3D");
    log("");
    setRunning(true);
    setMessage("Starting simulation…");
    run.current = runProject(
      { ...project, components: simulation.components },
      (event) => {
        if (event.type === "error" || event.type === "done") {
          stop();
          setMessage(event.type === "error" ? event.text : "Program finished.");
        } else if (event.type === "ready")
          setMessage("Running · " + event.info);
        else if (event.type === "frame") {
          show(event.values);
          if (event.text) log((s) => (s + event.text).slice(-1000));
        }
      },
    );
  }
  const updateModel = useCallback(
    (p: Project) => change({ ...design, model: p.model }),
    [change, design],
  );
  function input(i: number, value: number) {
    const next = inputs.map((c, j) => (i === j ? { ...c, value } : c));
    setInputs(next);
    if (running)
      run.current?.inputs(
        simulation.components.map((c, j) => ({ ...c, value: next[j].value })),
      );
    else
      change({
        ...design,
        components: design.components.map((c, j) =>
          i === j ? { ...c, value } : c,
        ),
      });
  }
  const values =
    running && output.length ? output : project.components.map((c) => c.value);
  const armed =
    consoleText.lastIndexOf("Armed") > consoleText.lastIndexOf("Disarmed");
  const reason = consoleText.trim().split("\n").at(-1);
  async function extract() {
    const part =
      tab === "Code" && design.code
        ? {
            kind: "firmware" as const,
            version: 1 as const,
            name: design.name,
            board: design.board,
            code: design.code,
          }
        : tab === "3D" && design.model
          ? { kind: "model" as const, version: 1 as const, ...design.model }
          : undefined;
    if (!part) return;
    try {
      const id = await saveDesign(part);
      toast({
        title: "Saved a separate Library asset",
        description: (
          <a className="underline" href={"/library/" + id}>
            Open {part.name}
          </a>
        ),
      });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn’t save a copy.");
    }
  }
  return (
    <>
      <div className="design-bar">
        {["Wiring", "Code", "3D"].map((t) => (
          <button
            key={t}
            data-commons-details=""
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
        {!local && (
          <button
            title="Attach a saved model or program"
            onClick={() => setLink(true)}
          >
            <FolderOpen size={15} />
            <span className="design-wide">Attach</span>
          </button>
        )}
        {!local &&
          ((tab === "Code" && design.code) ||
            (tab === "3D" && design.model)) && (
            <button title="Save separately in Library" onClick={extract}>
              <FilePlus2 size={15} />
              <span className="design-wide">Save copy</span>
            </button>
          )}
        <button
          className="ml-auto"
          data-commons-bench={demo ? "virtual" : undefined}
          aria-label={running ? "Stop simulation" : "Run simulation"}
          onClick={running ? stop : start}
        >
          {running ? <Square size={14} /> : <Play size={14} />}
          {running ? "Stop" : "Simulate"}
        </button>
      </div>
      {bench && running && (
        <div
          data-commons-bench={demo ? "virtual" : undefined}
          className="design-bar design-bench border-y"
          aria-label="Virtual controls"
        >
          <button
            disabled={!output.length}
            className="design-save"
            onClick={() => {
              setTarget(false);
              run.current?.serial(armed ? "x" : "a");
            }}
          >
            {armed ? "Disarm" : "Arm"}
          </button>
          <button
            aria-label="Target"
            title="Simulate a visible ball"
            disabled={!armed}
            aria-pressed={target}
            onClick={() => {
              run.current?.serial(target ? "n" : "t");
              setTarget(!target);
            }}
          >
            Target
          </button>
          {Object.entries({
            g: "Grip",
            l: "Lift",
            d: "Lower",
            r: "Release",
            k: "Kick",
            w: "Wave",
          }).map(([key, label]) => (
            <button
              key={key}
              disabled={!armed}
              onClick={() => run.current?.serial(key)}
            >
              {label}
            </button>
          ))}
          <label className="flex gap-2 items-center px-1">
            Range
            <input
              aria-label="Simulated range"
              type="range"
              min={2}
              max={200}
              value={inputs[4]?.value ?? 80}
              disabled={inputs[4]?.kind !== "sonar"}
              onChange={(e) => input(4, Number(e.target.value))}
            />
            {inputs[4]?.value} cm
          </label>
        </div>
      )}
      {tab === "Wiring" ? (
        circuit(
          { ...project, components: running ? inputs : project.components },
          values,
          input,
          running,
        )
      ) : tab === "Code" ? (
        <Program
          code={design.code ?? ""}
          board={design.board}
          change={(code) => change({ ...design, code })}
        />
      ) : design.model ? (
        <ModelStudio
          project={project}
          sonarInput={input}
          values={values}
          change={updateModel}
          active={running && (!bench || (armed && output.length > 0))}
          frozen={false}
          paused={false}
          review={model}
          workshop={
            design.model
              ? (props) => (
                  <Workshop
                    {...props}
                    design={{
                      ...props.model,
                      kind: "model",
                      version: 1,
                      links: design.wires,
                    }}
                  />
                )
              : undefined
          }
        />
      ) : (
        <div className="m-auto max-w-xs px-4 text-center text-sm text-muted-foreground">
          Attach a 3D model from your Library. In Motion, connect a part to an
          LED, motor, servo or other signal.
        </div>
      )}
      {bench ? (
        <div
          className="text-xs border-t px-3 py-2 leading-5 text-muted-foreground"
          role="status"
          data-commons-simulation={demo && running ? "virtual" : undefined}
        >
          {!running && (
            <button
              className="mr-2 font-medium text-foreground underline underline-offset-2"
              data-commons-details=""
              onClick={() => setGuide(true)}
            >
              Build guide
            </button>
          )}
          {running && output.length ? (
            <>
              <span className="font-medium">{reason || "Starting"}</span> ·{" "}
              {armed
                ? target
                  ? "Simulated target"
                  : "Select Target to simulate ball detection"
                : "Arm to begin"}{" "}
              ·{" "}
              <span className="tabular-nums">
                {["Lift", "Grip", "Kick", "Wave"]
                  .map((s, i) => s + " " + ((values[i] ?? 90) - 90) + "°")
                  .join(" · ")}
              </span>
            </>
          ) : (
            message || "Simulate the joints or export the build pack."
          )}
        </div>
      ) : (
        (message || consoleText) && (
          <div
            className="shrink-0 max-h-24 overflow-auto border-t p-2 text-xs"
            role="status"
          >
            {message}
            {running && (
              <span className="ml-2 inline-block font-mono">
                {project.components
                  .map((c, i) =>
                    c.kind !== "resistor" && c.kind !== "breadboard"
                      ? c.kind + " " + (values[i] ?? 0)
                      : "",
                  )
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
            {consoleText && (
              <pre className="whitespace-pre-wrap break-all">{consoleText}</pre>
            )}
          </div>
        )
      )}
      {guide && (
        <Dialog open onOpenChange={setGuide}>
          <DialogContent className="max-h-[80dvh] overflow-y-auto">
            <DialogTitle>Build Striker</DialogTitle>
            <DialogDescription>
              A supported bench prototype with four servos, a range sensor and a
              USB camera.
            </DialogDescription>
            {steps.map(([title, text]) => (
              <div key={title} className="space-y-1 text-sm">
                <strong>{title}</strong>
                <p className="text-muted-foreground">{text}</p>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              These steps and cut sheets describe the original robot. Recheck
              any changes before building.
            </p>
          </DialogContent>
        </Dialog>
      )}
      {link && (
        <Attach
          design={design}
          close={() => setLink(false)}
          apply={(d) => {
            change(d);
            setTab(design.model !== d.model ? "3D" : "Code");
            setLink(false);
          }}
        />
      )}
    </>
  );
}

function Attach({
  design,
  apply,
  close,
}: {
  design: CircuitDesign;
  apply: (next: CircuitDesign) => void;
  close: () => void;
}) {
  const [list, setList] = useState<{ itemId: string; name: string }[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    void desktopApiFetch("/api/library", {
      signal: c.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const a = await r.json();
        setList(
          (a.data ?? a).filter((f: { name: string }) =>
            /\.(model|firmware)\.json$/i.test(f.name),
          ),
        );
      })
      .catch(() => {
        if (!c.signal.aborted) setError("Couldn’t load the Library.");
      });
    return () => c.abort();
  }, []);
  async function attach(itemId: string) {
    setBusy(true);
    setError("");
    try {
      const result = await desktopApiFetch(
        "/api/library/" + encodeURIComponent(itemId) + "/preview",
        { cache: "no-store" },
      );
      const body = await result.json();
      const asset = readDesign((body.data ?? body).content);
      if (!result.ok || !asset) throw Error("This asset could not be loaded.");
      if (asset.kind === "model")
        apply({ ...design, model: { name: asset.name, items: asset.items } });
      else if (asset.kind === "firmware" && design.board === asset.board)
        apply({ ...design, code: asset.code });
      else throw Error("Choose controller code for the same board.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try a different file.");
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogTitle>Attach a model or program</DialogTitle>
        <DialogDescription>
          Choose a saved version to copy into this circuit. It replaces the
          current model or program here. The original stays in your Library.
        </DialogDescription>
        <div className="max-h-[48dvh] overflow-auto">
          {list
            ? list.length
              ? list.map((item) => (
                  <button
                    key={item.itemId}
                    className="block w-full text-left p-2 rounded-lg hover:bg-muted"
                    disabled={busy}
                    onClick={() => attach(item.itemId)}
                  >
                    {item.name}
                  </button>
                ))
              : "Save a 3D model or program to your Library first."
            : !error && "Loading…"}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
