"use client";
import {
  useImperativeHandle,
  useCallback,
  useEffect,
  useRef,
  useState,
  useMemo,
} from "react";

import {
  Box,
  ChevronDown,
  Download,
  Focus,
  Grid2X2,
  Layers,
  Magnet,
  Move3D,
  Plus,
  Rotate3D,
  Scaling,
  Upload,
} from "lucide-react";
import { MenuItem, Popover } from "../ui/popover";
import { IconButton } from "../copilot/copilot-chrome";
import {
  kits,
  modelSchema,
  newItem,
  shapes,
  suggestedKit,
  template,
  maxShapes,
  type Model3D,
  type ModelItem,
  type Kit,
  type Shape,
} from "../../lib/code-lab/model";
import { colors, type Wire, type Project } from "../../lib/code-lab/project";
import { Assembly } from "./model-assembly";
import {
  copyObject,
  deleteBranch,
  editableCopy,
  editObject,
  insertModel,
  extractPart,
} from "../../lib/code-lab/assembly";
import { Properties } from "./model-properties";
import { terminalOwner } from "./model-harness";
import { createScene, type Tool, type View } from "./model-scene";
import "./model-studio.css";

const tools = [
  ["translate", "Move", Move3D],
  ["rotate", "Rotate", Rotate3D],
  ["scale", "Resize", Scaling],
] as const;

export type ModelReview = ReturnType<typeof createScene>["review"];
export type ModelControls = {
  camera: (name: View) => void;
  save: (format: "model" | "glb" | "stl") => Promise<void>;
};

export default function ModelStudio({
  controls,
  review,
  project,
  change,
  values,
  active,
  frozen,
  paused,
  ask,
}: {
  controls?: React.Ref<ModelControls>;
  review?: (view: ModelReview | null) => void;
  project: Project;
  change: (p: Project) => void;
  values: number[];
  active: boolean;
  frozen: boolean;
  paused: boolean;
  ask?: (target: string) => void;
}) {
  useImperativeHandle(controls, () => ({
    camera: (view) => {
      if (!scene.current) throw Error("Open the workplane first.");
      scene.current.fit(view);
    },
    save: async (format) => {
      if (format === "model") {
        download();
        return;
      }
      if (!scene.current || !model.items.length)
        throw Error("Open a model with at least one shape.");
      await scene.current.exportFile(format);
    },
  }));
  const standalone = project.board === "model";
  const kit = suggestedKit(project.components);
  const model = useMemo(
    () => project.model ?? template(kit),
    [kit, project.model],
  );
  const [selected, select] = useState(-1);
  const part = model.items[selected];
  const [picked, setPicked] = useState<{
    index: number;
    at: ModelItem["position"];
  }>();
  const [inside, setInside] = useState(false);
  const [section, setSection] = useState<number>();
  const owner = terminalOwner(model, project, selected);
  const terminalPart = model.items[owner];
  const ports = terminalPart?.contacts;
  const [lead, isolate] = useState<Wire>();
  const trace = useMemo(() => {
    if (!inside || !ports) return;
    const mapped = new Set(
      model.items.flatMap((p) => p.contacts?.map((c) => c.id) ?? []),
    );
    return project.wires
      ?.filter((w) => ports.some((c) => c.id === w.from || c.id === w.to))
      .map((w) => ({ wire: w, ready: mapped.has(w.from) && mapped.has(w.to) }));
  }, [model, inside, ports, project.wires]);
  const activeLead = trace?.find((t) => t.ready && t.wire === lead)?.wire;
  useEffect(() => isolate(undefined), [inside, selected]);
  const mountIndex = (part?.parent ?? 0) - 1;
  const mount = model.items[mountIndex];
  const inspecting = inside || section !== undefined;
  const contactLabel = (id: string) => {
    const [idx, port] = id.split(".");
    const c = project.components[Number(idx)];
    if (!c || !port) return id;
    const name = model.items
      .find((p) => p.contacts?.some((pin) => pin.id === id))
      ?.name.split(" · ")[0];
    return (name || String(Number(idx) + 1)) + "." + port;
  };
  const [tool, setTool] = useState<Tool>("translate");
  const [snap, setSnap] = useState(false);
  const [grid, setGrid] = useState(true);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const insertFile = useRef(false);
  const file = useRef<HTMLInputElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const unavailable = useRef<HTMLDivElement>(null);
  const commit = useCallback(
    (next: Model3D) => {
      if (paused) return false;
      const parsed = modelSchema.safeParse(next);
      if (!parsed.success) {
        setError("Check the measurements, part count or connection depth.");
        return false;
      }
      setError("");
      change({ ...project, model: next });
      return true;
    },
    [paused, project, change],
  );
  const edit = useCallback(
    (index: number, patch: Partial<ModelItem>) => {
      if (!model.items[index]) return;
      commit(editObject(model, index, patch));
    },
    [model, commit],
  );
  function insert(item: ModelItem) {
    if (model.items.length >= maxShapes) return;
    if (!commit({ ...model, items: [...model.items, item] })) return;
    setTool("translate");
    select(model.items.length);
  }
  function duplicate() {
    if (!part) return;
    if (commit(copyObject(model, selected))) select(model.items.length);
  }
  function remove() {
    commit(deleteBranch(model, selected));
    select(-1);
  }
  function replace(next: Model3D) {
    commit(next);
    select(-1);
    requestAnimationFrame(() => scene.current?.fit());
  }

  useEffect(() => {
    const el = canvas.current!;
    const failed = unavailable.current!;
    function lost() {
      failed.hidden = false;
    }
    el.addEventListener("webglcontextlost", lost);
    try {
      scene.current = createScene(el);
      failed.hidden = true;
    } catch {
      lost();
    }
    return () => {
      el.removeEventListener("webglcontextlost", lost);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);
  useEffect(() => {
    review?.(scene.current?.review ?? null);
    return () => review?.(null);
  }, [review]);
  useEffect(() => {
    scene.current?.update({
      reviewed: !!review,
      inside,
      inspect: (enabled, depth) => {
        setInside(enabled);
        setSection(depth);
      },
      point: (index, at) => setPicked({ index, at }),
      section,
      owner,
      wires: project.wires,
      trace: activeLead,
      model,
      selected,
      tool,
      snap,
      grid,
      active,
      preview: standalone,
      frozen,
      locked: paused,
      components: project.components,
      values,
      select,
      edit,
    });
  }, [
    model,
    review,
    inside,
    section,
    owner,
    project.wires,
    activeLead,
    selected,
    tool,
    snap,
    grid,
    active,
    standalone,
    frozen,
    paused,
    project.components,
    values,
    edit,
  ]);
  async function load(input: File) {
    try {
      if (input.size > 150000) throw Error();
      const data = JSON.parse(await input.text());
      const extra = modelSchema.parse(
        data.kind === "model"
          ? { name: data.name, items: data.items }
          : (data.model ?? data),
      );
      if (insertFile.current) {
        const index = extra.items.findIndex((i) => !i.parent);
        if (commit(insertModel(model, extra)) && index >= 0) {
          select(model.items.length + index);
          requestAnimationFrame(() => scene.current?.fit());
        }
      } else replace(extra);
    } catch {
      setError(
        "Open a CommonLab model JSON file or a project containing a model.",
      );
    }
  }
  function download(doc = model) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            review
              ? { kind: "model", version: 1, ...editableCopy(doc) }
              : editableCopy(doc),
          ),
        ],
        {
          type: "application/json",
        },
      ),
    );
    link.href = url;
    link.download = review
      ? doc.name.replace(/[^a-zA-Z0-9 -]/g, "") + ".model.json"
      : doc === model
        ? "commonlab-model.json"
        : "commonlab-part.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function exportFile(type: "stl" | "glb") {
    if (!scene.current || !model.items.length) return;
    try {
      await scene.current.exportFile(type);
      setError("");
    } catch {
      setError(
        "The 3D file could not be exported. Save an editable model and try again.",
      );
    }
  }
  return (
    <div
      className="model-studio"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !(e.target instanceof HTMLInputElement))
          select(-1);
      }}
    >
      <div className="model-toolbar">
        <Popover
          className="w-48 p-1"
          trigger={({ toggle }) => (
            <button
              className="model-control"
              title="Choose a model"
              aria-label="Choose a model"
              onClick={toggle}
            >
              <Box size={15} />
              <span className="max-w-24 truncate">{model.name}</span>
              <ChevronDown size={12} />
            </button>
          )}
        >
          {({ close }) => (
            <>
              <label className="block px-2 py-1 text-[11px] text-stone-600">
                Model name
                <input
                  className="model-field"
                  key={model.name}
                  defaultValue={model.name}
                  maxLength={50}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (name && name !== model.name) commit({ ...model, name });
                    else e.target.value = model.name;
                  }}
                />
              </label>
              <p className="px-2 py-1.5 text-[11px] font-semibold text-stone-500">
                Start with a model
              </p>
              {(Object.keys(kits) as Kit[]).map((k) => (
                <MenuItem
                  key={k}
                  onClick={() => {
                    close();
                    replace(template(k));
                  }}
                >
                  {kits[k]}
                </MenuItem>
              ))}
              <div className="border-t border-stone-100 pt-1">
                <MenuItem
                  icon={Upload}
                  onClick={() => {
                    close();
                    insertFile.current = false;
                    file.current?.click();
                  }}
                >
                  Load model
                </MenuItem>
                <MenuItem
                  icon={Plus}
                  onClick={() => {
                    close();
                    insertFile.current = true;
                    file.current?.click();
                  }}
                >
                  Insert model
                </MenuItem>
                {!standalone && !review && (
                  <a
                    className="block rounded-lg px-2.5 py-2 text-sm hover:bg-stone-100"
                    href="/labs?lesson=studio"
                    target="_blank"
                    rel="noopener"
                  >
                    Open 3D studio ↗
                  </a>
                )}
              </div>
            </>
          )}
        </Popover>
        <input
          ref={file}
          hidden
          type="file"
          accept=".json"
          aria-label="Open editable model"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
            e.target.value = "";
          }}
        />
        <Popover
          className="w-[min(19rem,94vw)] p-1.5"
          trigger={({ toggle }) => (
            <button
              className="model-control model-add"
              disabled={model.items.length >= maxShapes}
              onClick={toggle}
            >
              <Plus size={15} />
              Add shape
            </button>
          )}
        >
          {({ close }) => (
            <div className="grid grid-cols-2 gap-0.5">
              {(Object.keys(shapes) as Shape[]).map((shape, i) => (
                <div
                  key={shape}
                  className={
                    i === 8
                      ? "col-span-2 grid grid-cols-2 border-t border-stone-200 pt-1"
                      : ""
                  }
                >
                  <MenuItem
                    onClick={() => {
                      close();
                      insert(newItem(shape));
                    }}
                  >
                    {shapes[shape]}
                  </MenuItem>
                </div>
              ))}
            </div>
          )}
        </Popover>
        {review && (
          <>
            <button
              className={"model-control " + (inside ? "model-add" : "")}
              data-commons-details=""
              aria-label="Inside"
              aria-pressed={inside}
              title="See inside and trace wiring"
              onClick={() => {
                setInside(!inside);
                select(-1);
                if (!inside && project.wires?.length)
                  scene.current?.fit("Back");
                else scene.current?.fit();
              }}
            >
              Inside
            </button>
            <button
              data-commons-details=""
              aria-pressed={section !== undefined}
              className={
                "model-control " + (section !== undefined ? "model-add" : "")
              }
              onClick={() => setSection(section === undefined ? 50 : undefined)}
            >
              Section
            </button>
          </>
        )}
        <div className="ml-auto flex items-center">
          <IconButton
            label="Show grid"
            active={grid}
            onClick={() => setGrid(!grid)}
          >
            <Grid2X2 size={14} />
          </IconButton>
          <IconButton
            label="Snap to 1 mm and 15°"
            active={snap}
            onClick={() => setSnap(!snap)}
          >
            <Magnet size={15} />
          </IconButton>
          <Popover
            align="end"
            className="w-64 p-1"
            trigger={({ toggle }) => (
              <button
                onClick={toggle}
                className="model-control"
                aria-label="Export model"
                title="Export model"
              >
                <Download size={15} />
                <span className="model-wide">Export</span>
              </button>
            )}
          >
            {({ close }) => (
              <>
                <MenuItem
                  onClick={() => {
                    close();
                    download();
                  }}
                  description="Reopen in the studio or a circuit."
                >
                  Editable model · JSON
                </MenuItem>
                {part && (
                  <MenuItem
                    onClick={() => {
                      close();
                      download(extractPart(model, selected));
                    }}
                    description="Include its attached pieces and motion."
                  >
                    Selected part · JSON
                  </MenuItem>
                )}
                {model.items.length > 0 && (
                  <>
                    <MenuItem
                      onClick={() => {
                        close();
                        void exportFile("glb");
                      }}
                      description="Current pose and colors."
                    >
                      3D scene · GLB
                    </MenuItem>
                    <MenuItem
                      onClick={() => {
                        close();
                        void exportFile("stl");
                      }}
                      description="Check the shells and dimensions in your slicer before printing."
                    >
                      Print mesh · STL (mm)
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Popover>
        </div>
      </div>
      {error && (
        <p role="alert" className="bg-amber-50 px-3 py-2 text-amber-900">
          {error}
        </p>
      )}
      {review && inspecting && (
        <div className="design-bar design-trace border-t">
          {section !== undefined && (
            <>
              <span>Cut</span>
              <input
                aria-label="Section depth"
                className="w-28"
                type="range"
                value={section}
                min={0}
                max={100}
                onChange={(e) => setSection(Number(e.target.value))}
              />
              <span>{section}%</span>
            </>
          )}
          {inside && model.items.some((p) => p.contacts?.length) && (
            <>
              <select
                aria-label="Trace connections"
                value={owner}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  select(i);
                  scene.current?.fit(
                    model.items[i]?.contacts?.some((c) => c.id.endsWith(".SIG"))
                      ? "Harness"
                      : "Back",
                  );
                }}
              >
                <option value={-1}>All connections</option>
                {model.items.map((p, i) =>
                  p.contacts?.length ? (
                    <option key={i} value={i}>
                      {p.name}
                    </option>
                  ) : null,
                )}
              </select>
              {trace?.length ? (
                trace.map(({ wire: w, ready }, i) => {
                  const ends =
                    contactLabel(w.from) + " ↔ " + contactLabel(w.to);
                  return (
                    <button
                      key={i}
                      data-commons-details=""
                      aria-label={ready ? "Trace " + ends : "Unmapped " + ends}
                      aria-pressed={activeLead === w}
                      disabled={!ready}
                      title={
                        ready
                          ? "Isolate this wire and both terminals"
                          : "Assign both wiring points in Assembly"
                      }
                      onClick={() => isolate(activeLead === w ? undefined : w)}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: colors[w.color ?? "yellow"] }}
                      />
                      <span className="font-mono">{ends}</span>
                      {!ready && " · Unmapped"}
                    </button>
                  );
                })
              ) : (
                <span>
                  {ports
                    ? "No wires attached"
                    : "Wire guides · select a part to trace"}
                </span>
              )}
            </>
          )}
          {mount && (
            <button
              data-commons-details=""
              onClick={() => {
                scene.current?.fit("Home", true, mountIndex);
                select(mountIndex);
              }}
            >
              {part.layer === "fixture" ? "Parent" : "Mounted on"} {mount.name}
            </button>
          )}
          {part && (
            <button
              data-commons-details=""
              onClick={() => scene.current?.review.focus(selected)}
            >
              Focus
            </button>
          )}
          <button
            className="ml-auto"
            onClick={() => {
              setInside(false);
              setSection(undefined);
              select(-1);
              scene.current?.fit();
            }}
          >
            Done
          </button>
        </div>
      )}
      <div className="model-workplane">
        <div className="model-viewport">
          <canvas
            ref={canvas}
            tabIndex={0}
            aria-label="3D workplane"
            className="absolute inset-0 block h-full w-full touch-none outline-none"
          />
          <div
            ref={unavailable}
            hidden
            className="absolute inset-0 z-10 bg-stone-50 p-8 text-center text-sm"
          >
            This workplane needs WebGL 2. Open it in a browser with graphics
            acceleration enabled.
          </div>
          <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start justify-between gap-1">
            <label className="model-float pointer-events-auto relative flex max-w-[53%] items-center gap-1.5 px-2.5 text-xs font-medium">
              <Layers size={14} className="shrink-0" />
              <span className="truncate">
                {part?.name ?? model.items.length + " shapes"}
              </span>
              <ChevronDown size={12} />
              <select
                className="absolute inset-0 w-full opacity-0"
                aria-label="Select shape"
                value={part ? selected : -1}
                onChange={(e) => select(Number(e.target.value))}
              >
                <option value={-1}>All shapes</option>
                {model.items.map((p, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {p.name}
                  </option>
                ))}
              </select>
            </label>
            {part && !inspecting && (
              <div className="model-float pointer-events-auto flex">
                {tools.map(([id, title, Icon]) => (
                  <IconButton
                    key={id}
                    label={title}
                    active={tool === id}
                    onClick={() => setTool(id)}
                  >
                    <Icon size={16} />
                  </IconButton>
                ))}
              </div>
            )}
          </div>
          {!model.items.length && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
              <Box size={30} strokeWidth={1.3} className="text-teal-800" />
              <strong className="text-base font-semibold text-slate-900">
                Start with a shape
              </strong>
              <p className="max-w-52 text-xs leading-5 text-slate-700">
                Add a box, or pick a model from the Blank grid menu.
              </p>
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-end justify-between gap-2">
            <span className="max-w-[58%] rounded-lg bg-white/80 px-2 py-1.5 text-[11px] text-stone-600">
              {inspecting
                ? part
                  ? part.size.join(" × ") + " mm"
                  : "Drag to orbit"
                : active
                  ? standalone
                    ? "Preview · sample signals"
                    : frozen
                      ? "Paused"
                      : "Live circuit"
                  : part
                    ? "Drag the handles to edit"
                    : model.items.length
                      ? "Select a shape to edit"
                      : "Drag to orbit · Scroll to zoom"}
            </span>
            <div className="model-float pointer-events-auto flex items-center">
              <select
                className="h-8 bg-transparent pl-1.5 text-xs"
                aria-label="Camera view"
                value=""
                onChange={(e) => scene.current?.fit(e.target.value as View)}
              >
                <option disabled value="">
                  View
                </option>
                {["Home", "Top", "Front", "Right", "Back"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <IconButton
                label="Fit model"
                onClick={() => scene.current?.fit()}
              >
                <Focus size={14} />
              </IconButton>
            </div>
          </div>
        </div>
        {part && !inspecting && (
          <Properties
            key={selected}
            part={part}
            mount={
              review
                ? { offset: picked?.index === selected ? picked.at : undefined }
                : undefined
            }
            assembly={
              <Assembly
                model={model}
                index={selected}
                select={select}
                commit={commit}
              />
            }
            project={project}
            values={values}
            edit={(p) => edit(selected, p)}
            duplicate={model.items.length < maxShapes ? duplicate : undefined}
            remove={remove}
            drop={() => scene.current?.drop(selected)}
            close={() => select(-1)}
            tool={tool}
            ask={
              ask
                ? () => ask("3D shape " + (selected + 1) + " · " + part.name)
                : undefined
            }
          />
        )}
      </div>
    </div>
  );
}
