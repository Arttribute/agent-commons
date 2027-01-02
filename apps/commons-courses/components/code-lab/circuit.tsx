import type { ModelControls } from "./model-studio";
import dynamic from "next/dynamic";
import {
  useState,
  useRef,
  useEffect,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  Download,
  Plus,
  Search,
  Trash2,
  RotateCw,
  Maximize,
  Minus,
  Focus,
  Minimize,
  X,
  Unplug,
  CornerDownRight,
  MousePointer2,
  MessageCircle,
} from "lucide-react";
import {
  parts,
  pinName,
  colors,
  terminalIds,
  partName,
  strips,
  maxParts,
  maxWires,
  plane,
  type Component,
  type Point,
  type Wire,
  type Kind,
  type Project,
} from "../../lib/code-lab/project";
import {
  position,
  clampPoint,
  placed,
  removePart,
  terminalName,
  withWiring,
  wireColor,
  type CircuitProject,
} from "../../lib/code-lab/wiring";
import { PartSymbol, PartDesigner } from "./part-designer";
import {
  baseKind,
  type PartDefinition,
} from "../../lib/code-lab/part-definition";
import { HardwareDefs, PartArt, BoardArt } from "./hardware";
import {
  boardCenter,
  route,
  pathFor,
  sockets,
  closestEdge,
  type Socket,
} from "./geometry";
export const ModelStudio = dynamic(() => import("./model-studio"), {
  ssr: false,
  loading: () => (
    <p role="status" className="m-auto p-5 text-xs text-stone-500">
      Opening the 3D workplane…
    </p>
  ),
});

export function download(name: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Palette({
  project,
  add,
  definitions,
  change,
  editable,
  classroom,
}: {
  project: Project;
  definitions: PartDefinition[];
  change: (p: Project) => void;
  editable: boolean;
  classroom: boolean;
  add: (kind: Kind, at?: Point, definition?: PartDefinition) => void;
}) {
  const [search, setSearch] = useState("");
  const matches = (Object.keys(parts) as Kind[]).filter(
    (k) =>
      !(project.board === "pico" && k === "sonar") &&
      (k + " " + parts[k].name)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <div className="">
      <label className="mb-2 flex items-center gap-1 rounded-lg border border-stone-200 px-2 text-xs">
        <Search size={14} />
        <input
          type="search"
          className="w-full py-2 outline-none"
          placeholder="Find a part"
          aria-label="Find a part"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <PartDesigner
        project={project}
        definitions={definitions}
        add={add}
        editable={editable}
        classroom={classroom}
        change={change}
        search={search}
      />
      <div className="grid grid-cols-2 gap-1.5">
        {matches.map((kind) => (
          <button
            key={kind}
            title={parts[kind].help}
            draggable={project.components.length < maxParts}
            onDragStart={(e) => {
              e.dataTransfer.setData("application/x-commonlab-part", kind);
              e.dataTransfer.effectAllowed = "copy";
            }}
            disabled={project.components.length >= maxParts}
            onClick={() => add(kind)}
            className="group relative flex min-h-[72px] flex-col items-center justify-center rounded-lg border border-transparent p-1 text-[11px] leading-4 hover:border-teal-500 hover:bg-teal-50 disabled:opacity-50"
          >
            <Plus
              className="absolute right-1 top-1 text-stone-400 group-hover:text-teal-700"
              size={12}
            />
            <svg
              viewBox={
                kind === "breadboard" ? "-145 -120 290 240" : "-80 -55 160 121"
              }
              className="h-12 w-full"
            >
              <PartArt kind={kind} />
            </svg>
            {parts[kind].name}
          </button>
        ))}
      </div>
      {!matches.length &&
        !definitions.some((d) =>
          (d.name + " " + d.behavior)
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        ) && (
          <p className="text-xs text-stone-500">
            No matching parts for this board.
          </p>
        )}
    </div>
  );
}

function reading(c: Component, level = 0) {
  switch (c.kind) {
    case "breadboard":
      return "100 points";
    case "resistor":
      return ((c as Component & { ohms?: number }).ohms ?? 220) + " Ω";
    case "sonar":
      return c.value + " cm";
    case "button":
      return c.value ? "HIGH" : "LOW";
    case "dial":
      return c.value + "%";
    case "supply":
      return "External 5 V";
    case "servo":
      return level + "°";
    case "buzzer":
      return level ? level + " Hz" : "Silent";
    default:
      return level + "%";
  }
}

type Draw = { from: string; via: Point[]; replace?: number };
type Gesture = { start: Point; base: CircuitProject; moved: boolean } & (
  | { kind: "part"; index: number }
  | {
      kind: "wire";
      index: number;
      bend?: number;
      edge: number;
      points: Point[];
    }
  | { kind: "draw"; pencil: Draw }
  | { kind: "pan"; origin: Point; inverse: DOMMatrix }
);
function surfacePoint(svg: SVGSVGElement, x: number, y: number) {
  const s = svg.createSVGPoint();
  s.x = x;
  s.y = y;
  const p = s.matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: p.x, y: p.y };
}
function handlePoint(
  points: Point[],
  edge: number,
  bend: number | undefined,
  start: Point,
  q: Point,
) {
  const via = points.slice(1, -1);
  if (bend !== undefined) {
    via[bend] = clampPoint(q);
    return via;
  }
  const a = points[edge],
    b = points[edge + 1];
  if (a.x !== b.x && a.y !== b.y) {
    via.splice(edge, 0, clampPoint(q));
    return via;
  }
  const move = (v: Point) =>
    clampPoint(
      a.y === b.y
        ? { x: v.x, y: v.y + q.y - start.y }
        : { x: v.x + q.x - start.x, y: v.y },
    );
  const left = move(a),
    right = move(b);
  if (edge === 0 && edge === points.length - 2) {
    // A straight span stays attached to both sockets as its middle slides.
    const shift = (u: Point, v: Point) =>
      clampPoint({ x: 0.75 * u.x + 0.25 * v.x, y: 0.75 * u.y + 0.25 * v.y });
    return [shift(left, right), shift(right, left)];
  }
  if (edge === 0) via.unshift(left);
  else via[edge - 1] = left;
  if (edge === points.length - 2) via.push(right);
  else via[edge + (edge === 0 ? 1 : 0)] = right;
  return via;
}

function wiring({ components, wires }: CircuitProject, i: number) {
  return terminalIds(components[i])
    .map((t) => {
      const key = i + "." + t;
      const linked = wires
        .filter((w) => w.from === key || w.to === key)
        .map((w) => (w.from === key ? w.to : w.from));
      if (!linked.length && components[i].kind === "breadboard") return "";
      return t + " → " + (linked.join(" + ") || "open");
    })
    .filter(Boolean)
    .join("  ·  ");
}

export function partsCSV(project: Project) {
  const circuit = withWiring(project);
  return [
    "Part,Terminals",
    ...circuit.components.map(
      (c, i) => i + 1 + ". " + partName(c) + "," + wiring(circuit, i),
    ),
  ].join("\n");
}

export function Circuit({
  project,
  values,
  select,
  selected,
  change,
  input,
  add,
  definitions,
  focus,
  toggleFocus,
  controls,
  review,
  toolbar,
  mode,
  setMode,
  frozen,
  ask,
  paused,
  active,
}: {
  project: Project;
  values: number[];
  select: (i: number) => void;
  selected: number;
  change: (p: Project) => void;
  input: (index: number, value: number) => void;
  definitions: PartDefinition[];
  add: (k: Kind, p?: Point, definition?: PartDefinition) => void;
  focus: boolean;
  controls: React.Ref<ModelControls>;
  toolbar?: React.ReactNode;
  review?: (
    target: {
      svg: SVGSVGElement;
      selected: number;
      wireIndex: number;
      selectWire: (index: number) => void;
    } | null,
  ) => void;
  toggleFocus: () => void;
  mode: string;
  setMode: (mode: string) => void;
  frozen: boolean;
  ask?: (subject: string) => void;
  paused: boolean;
  active: boolean;
}) {
  const [zoom, setZoom] = useState(1),
    [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [wireIndex, chooseWire] = useState(-1);
  const [pencil, draw] = useState<Draw | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [snap, setSnap] = useState<string | null>(null);
  const [preview, show] = useState<CircuitProject | null>(null);
  const [issue, report] = useState("");
  const drag = useRef<Gesture | null>(null),
    svg = useRef<SVGSVGElement>(null);
  const stage = withWiring(project),
    current = preview ?? stage;
  const { components, wires, board } = current,
    ends = sockets(current),
    part = components[selected];
  const wire = selected === -1 ? wires[wireIndex] : undefined,
    center = current.boardAt ?? boardCenter;
  const wirePoints = wire ? route(wire, ends, current) : [];
  useEffect(() => {
    review?.(
      svg.current
        ? { svg: svg.current, selected, wireIndex, selectWire: chooseWire }
        : null,
    );
    return () => review?.(null);
  }, [review, selected, wireIndex, mode, zoom, pan]);
  const schematic = mode === "Schematic";
  const width = plane.width / zoom,
    height = plane.height / zoom;
  const source =
    pencil && ends.get(pencil.from) && selected === -1 ? pencil : null;
  const hover = snap ? ends.get(snap) : null;
  const mapped = components.map((component, i) =>
    component.kind === "servo"
      ? project.model?.items
          .find((p) => p.contacts?.some((t) => t.id === i + ".SIG"))
          ?.name.split(" · ")
          .slice(0, 2)
          .join(" · ")
          .slice(0, 16)
      : undefined,
  );
  const serial = (c: Component, i: number) => {
    const signal = c.pins
      .filter((n) => n !== null)
      .map((n) => pinName(board, n!))
      .join("/");
    return (signal ? signal + " · " : "") + reading(c, values[i] || 0);
  };
  function clear() {
    draw(null);
    setPointer(null);
    setSnap(null);
    show(null);
    drag.current = null;
    report("");
  }
  function deselect() {
    clear();
    chooseWire(-1);
    select(-1);
  }
  function commit(w: Wire, i: number) {
    const list = [...stage.wires];
    list[i] = w;
    change({ ...stage, wires: list });
    chooseWire(i);
    select(-1);
    clear();
  }
  function finish(pen: Draw, to: string) {
    if (pen.from === to) {
      clear();
      return;
    }
    const i = pen.replace ?? stage.wires.length;
    if (i >= maxWires) {
      report("Remove a wire to add another.");
      return;
    }
    if (
      stage.wires.some(
        (w, j) =>
          j !== i &&
          [w.from, w.to].includes(pen.from) &&
          [w.from, w.to].includes(to),
      )
    ) {
      report("These terminals already share a wire.");
      draw(null);
      return;
    }
    const old = stage.wires[i];
    commit(
      {
        from: pen.from,
        to,
        ...(pen.via.length ? { via: pen.via } : {}),
        ...(old?.color ? { color: old.color } : {}),
      },
      i,
    );
  }
  function del() {
    if (paused) return;
    if (wire)
      change({
        ...stage,
        wires: stage.wires.filter((_, i) => i !== wireIndex),
      });
    else if (part) change(removePart(stage, selected));
    deselect();
  }
  function rotate() {
    if (paused || !part) return;
    const list = [...stage.components];
    list[selected] = {
      ...part,
      rotation: (((part.rotation ?? 0) + 90) % 360) as Component["rotation"],
    };
    change({ ...stage, components: list });
  }
  function key(e: ReactKeyboardEvent<SVGSVGElement>) {
    if (e.key === "Escape") {
      deselect();
      return;
    }
    if (paused) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (source) {
        if (source.via.length)
          draw({ ...source, via: source.via.slice(0, -1) });
        else clear();
      } else del();
    }
    if (e.key.toLowerCase() === "r") rotate();
    if (e.key === "Enter" || e.key === " ") {
      const id = (e.target as SVGElement).getAttribute("data-terminal");
      if (!id) return;
      e.preventDefault();
      if (source) finish(source, id);
      else {
        deselect();
        draw({ from: id, via: [] });
      }
    }
  }
  const holdSpace = useRef(false);
  useEffect(() => {
    function down(e: KeyboardEvent) {
      if (
        e.code !== "Space" ||
        e.defaultPrevented ||
        !svg.current?.matches(":hover") ||
        document.querySelector("dialog[open]")
      )
        return;
      if (
        e.target instanceof Element &&
        e.target.closest(
          "input, textarea, select, [contenteditable], [role=textbox]",
        )
      )
        return;
      holdSpace.current = true;
      e.preventDefault();
    }
    function up(e: KeyboardEvent) {
      if (e.code === "Space") holdSpace.current = false;
    }
    function reset() {
      holdSpace.current = false;
      drag.current = null;
      show(null);
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", reset);
    };
  }, []);
  const point = (e: ReactPointerEvent<SVGSVGElement>) =>
    surfacePoint(e.currentTarget, e.clientX, e.clientY);
  const closest = (q: Point) => {
    let hit: Socket | null = null,
      best = 14 / Math.min(zoom, 1.35);
    for (const end of ends.values()) {
      const distance = Math.hypot(q.x - end.x, q.y - end.y);
      if (distance < best) {
        hit = end;
        best = distance;
      }
    }
    return hit;
  };
  function down(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button > 1 || paused || !e.isPrimary) return;
    const target = (e.target as SVGElement).closest<SVGElement>(
      "[data-terminal],[data-wire],[data-part],[data-bend],[data-end]",
    );
    const data = target?.dataset;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    report("");
    const start = point(e),
      base = { start, base: stage, moved: false };
    const startPan = () => {
      const inverse = e.currentTarget.getScreenCTM()?.inverse();
      if (!inverse) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { ...base, kind: "pan", origin: pan, inverse };
    };
    if (e.button === 1 || holdSpace.current) {
      startPan();
      return;
    }
    const pin = data?.terminal ?? data?.end;
    if (source) {
      const to = pin ?? closest(start)?.id;
      if (to) {
        finish(source, to);
        return;
      }
      if (source.via.length < 24)
        draw({ ...source, via: [...source.via, clampPoint(start)] });
      else report("Finish the wire before adding more bends.");
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pin) {
      const pen: Draw =
        data?.end && wire
          ? {
              from: pin === wire.from ? wire.to : wire.from,
              via: wire.via
                ? pin === wire.from
                  ? [...wire.via].reverse()
                  : wire.via
                : [],
              replace: wireIndex,
            }
          : { from: pin, via: [] };
      select(-1);
      chooseWire(-1);
      draw(pen);
      setPointer(start);
      drag.current = { ...base, kind: "draw", pencil: pen };
    } else if (data?.wire !== undefined || data?.bend !== undefined) {
      const index = data.wire === undefined ? wireIndex : Number(data.wire);
      const points = route(stage.wires[index], ends, stage);
      chooseWire(index);
      select(-1);
      drag.current = {
        ...base,
        kind: "wire",
        index,
        bend: data.bend === undefined ? undefined : Number(data.bend),
        edge: closestEdge(points, start),
        points,
      };
    } else if (data?.part !== undefined) {
      const index = Number(data.part);
      select(index);
      chooseWire(-1);
      drag.current = { ...base, kind: "part", index };
    } else {
      deselect();
      startPan();
    }
  }
  function move(e: ReactPointerEvent<SVGSVGElement>) {
    if (!e.isPrimary) return;
    const action = drag.current,
      q =
        action?.kind === "pan"
          ? new DOMPoint(e.clientX, e.clientY).matrixTransform(action.inverse)
          : point(e);
    if (source || !action) {
      const hit = closest(q);
      setSnap(hit?.id ?? null);
      if (source) setPointer(hit ?? q);
    }
    if (!action || paused) return;
    const { base, start } = action,
      dx = q.x - start.x,
      dy = q.y - start.y;
    if (!action.moved && Math.hypot(dx, dy) < 3 / zoom) return;
    action.moved = true;
    if (action.kind === "part") {
      const i = action.index;
      if (i === -2) {
        const o = base.boardAt ?? boardCenter;
        show({
          ...base,
          boardAt: clampPoint(
            { x: o.x + dx, y: o.y + dy },
            board === "uno" ? 126 : 74,
            209,
          ),
        });
      } else {
        const list = [...base.components],
          o = position(list[i], i);
        list[i] = {
          ...list[i],
          ...placed(
            clampPoint(
              { x: o.x + dx, y: o.y + dy },
              list[i].kind === "breadboard" && !list[i].definition
                ? 126
                : list[i].kind === "sonar"
                  ? 78
                  : 66,
              list[i].kind === "breadboard" && !list[i].definition ? 126 : 66,
            ),
          ),
        };
        show({ ...base, components: list });
      }
    } else if (action.kind === "wire") {
      const { points, index, edge, bend } = action;
      const via = handlePoint(points, edge, bend, start, q);
      if (via.length > 24) {
        report("Remove a bend first.");
        return;
      }
      const list = [...base.wires];
      list[index] = { ...list[index], via };
      show({ ...base, wires: list });
    } else if (action.kind === "pan") {
      setPan({
        x: Math.max(-330, Math.min(330, action.origin.x - dx)),
        y: Math.max(-260, Math.min(260, action.origin.y - dy)),
      });
    }
  }
  function up(e: ReactPointerEvent<SVGSVGElement>) {
    if (!e.isPrimary) return;
    const action = drag.current;
    drag.current = null;
    if (!action || paused) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (action.kind === "draw") {
      const hit = closest(point(e));
      if (hit && hit.id !== action.pencil.from) finish(action.pencil, hit.id);
      else if (action.moved) {
        const q = clampPoint(point(e));
        if (action.pencil.via.length < 24)
          draw({ ...action.pencil, via: [...action.pencil.via, q] });
      }
    } else if (preview) {
      change(preview);
      show(null);
    }
  }
  useEffect(() => {
    const canvas = svg.current;
    if (!canvas) return;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      if (drag.current) return;
      setZoom((z) =>
        Math.max(0.65, Math.min(3, z * (e.deltaY < 0 ? 1.12 : 1 / 1.12))),
      );
    }
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  }, [mode]);
  const hint = source
    ? "Pick another terminal or click to add a bend"
    : wire
      ? "Drag a segment or end. Double-click to add or remove a bend."
      : part
        ? part.definition?.description ||
          (part.definition?.behavior === "connector"
            ? "Terminals with the same group are connected."
            : parts[part.kind].help)
        : "Drag parts to move them. Connect two terminals to wire them.";
  const heading = mode === "Parts list";
  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-xs">
      <svg aria-hidden width={0} height={0} className="absolute">
        <HardwareDefs />
      </svg>
      {toolbar ? (
        <div className="design-bar border-b border-stone-200">
          <select
            aria-label="Circuit view"
            value={mode}
            onChange={(event) => {
              deselect();
              setMode(event.target.value);
            }}
          >
            <option>Circuit</option>
            <option>Schematic</option>
            <option>Parts list</option>
          </select>
          {toolbar}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1 border-b border-stone-200 p-2">
          {(review
            ? ["Circuit", "Schematic", "Parts list"]
            : ["Circuit", "3D", "Schematic", "Parts list"]
          ).map((m) => (
            <button
              key={m}
              aria-pressed={m === mode}
              className={
                "rounded-md px-2 py-1.5 font-medium " +
                (m === mode
                  ? "bg-stone-900 text-white"
                  : "text-stone-600 hover:bg-stone-100")
              }
              onClick={() => {
                deselect();
                setMode(m);
              }}
            >
              {m}
            </button>
          ))}
          {!review && (
            <button
              title={focus ? "Restore panels" : "Expand canvas"}
              aria-label={focus ? "Restore panels" : "Expand canvas"}
              className="lab-tool ml-auto hidden lg:block"
              onClick={toggleFocus}
            >
              {focus ? <Minimize size={15} /> : <Maximize size={15} />}
            </button>
          )}
        </div>
      )}
      {mode === "3D" ? (
        <ModelStudio
          controls={controls}
          project={project}
          change={change}
          active={active}
          frozen={frozen}
          values={values}
          paused={paused}
          ask={ask}
        />
      ) : heading ? (
        <div className="flex-1 overflow-auto p-4">
          <button
            className="mb-3 flex gap-2 font-medium text-teal-800"
            onClick={() => download("parts.csv", partsCSV(current))}
          >
            <Download size={14} />
            Download CSV
          </button>
          {components.map((c, i) => (
            <article key={i} className="border-t border-stone-200 py-3">
              <strong>
                {i + 1}. {partName(c)}{" "}
                {review && c.kind === "resistor" && reading(c)}
              </strong>
              <div className="mt-1 leading-5 text-stone-500">
                {wiring(current, i)}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <>
          <div className="lab-grid relative min-h-0 flex-1 overflow-hidden">
            <svg
              ref={svg}
              className={
                "h-full w-full touch-none select-none outline-none " +
                (source ? "cursor-crosshair" : "cursor-grab")
              }
              data-selection={
                selected >= 0
                  ? "part " + (selected + 1)
                  : wireIndex >= 0
                    ? "wire " + (wireIndex + 1)
                    : ""
              }
              aria-label="Interactive board and signal wires"
              role="group"
              tabIndex={0}
              viewBox={[
                (plane.width - width) / 2 + pan.x,
                (plane.height - height) / 2 + pan.y,
                width,
                height,
              ].join(" ")}
              onKeyDown={key}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={deselect}
              onPointerLeave={() => setSnap(null)}
              onDragOver={(e) => {
                if (
                  !paused &&
                  e.dataTransfer.types.includes("application/x-commonlab-part")
                )
                  e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                const k = e.dataTransfer.getData(
                  "application/x-commonlab-part",
                );
                const custom = definitions.find(
                  (d) => k === "custom:" + d.name,
                );
                if (!paused && custom) {
                  deselect();
                  add(
                    baseKind(custom.behavior),
                    surfacePoint(e.currentTarget, e.clientX, e.clientY),
                    custom,
                  );
                  return;
                }
                if (
                  !paused &&
                  Object.hasOwn(parts, k) &&
                  !(k === "sonar" && board === "pico")
                ) {
                  deselect();
                  add(
                    k as Kind,
                    surfacePoint(e.currentTarget, e.clientX, e.clientY),
                  );
                }
              }}
            >
              <g
                transform={"translate(" + center.x + " " + center.y + ")"}
                data-part="-2"
                className="cursor-grab active:cursor-grabbing"
              >
                <BoardArt board={board} schematic={schematic} />
              </g>
              {components.map((c, i) => {
                if (c.kind !== "breadboard" || c.definition) return null;
                const pos = position(c, i);
                return (
                  <g
                    key={i}
                    data-part={i}
                    transform={
                      "translate(" +
                      pos.x +
                      " " +
                      pos.y +
                      ") rotate(" +
                      (c.rotation ?? 0) +
                      ")"
                    }
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <PartArt kind="breadboard" schematic={schematic} />
                  </g>
                );
              })}
              {wires.map((w, i) => {
                if (source?.replace === i) return null;
                const points = route(w, ends, current),
                  path = pathFor(points),
                  selected = i === wireIndex,
                  color = colors[wireColor(w)];
                return (
                  <g
                    key={i}
                    data-wire={i}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    onDoubleClick={(e) => {
                      if (paused || !svg.current || points.length >= 26) return;
                      const q = clampPoint(
                        surfacePoint(svg.current, e.clientX, e.clientY),
                      );
                      const via = points
                        .slice(1, -1)
                        .map(({ x, y }) => ({ x, y }));
                      via.splice(closestEdge(points, q), 0, q);
                      commit({ ...w, via }, i);
                    }}
                    className="lab-wire"
                    aria-label={w.from + " to " + w.to}
                  >
                    <path
                      d={path}
                      stroke={selected ? "#70d7cb" : "#fff"}
                      strokeWidth={selected ? 11 : 7.7}
                      opacity={selected ? 0.85 : 0.86}
                    />
                    <path
                      d={path}
                      stroke={color}
                      strokeWidth={schematic ? 2.5 : 5}
                    />
                    <path
                      d={path}
                      stroke="transparent"
                      strokeWidth={16}
                      className="cursor-move"
                    />
                  </g>
                );
              })}
              {components.map((c, i) => {
                if (c.kind === "breadboard" && !c.definition) return null;
                const pos = position(c, i),
                  v = ["dial", "button"].includes(c.kind)
                    ? c.value
                    : values[i] || 0;
                return (
                  <g
                    key={i}
                    transform={"translate(" + pos.x + " " + pos.y + ")"}
                    data-part={i}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <g transform={"rotate(" + (c.rotation ?? 0) + ")"}>
                      {c.definition ? (
                        <PartSymbol
                          part={c.definition}
                          value={c.kind === "sonar" ? c.value : v}
                          schematic={schematic}
                        />
                      ) : (
                        <PartArt
                          kind={c.kind}
                          ohms={(c as Component & { ohms?: number }).ohms}
                          value={v}
                          schematic={schematic}
                        />
                      )}
                    </g>
                    {(active || i === selected || schematic || mapped[i]) && (
                      <text
                        pointerEvents="none"
                        fill={i === selected ? "#00675f" : "#3c4952"}
                        stroke="#f7faf9"
                        paintOrder="stroke"
                        strokeWidth="5"
                        y={
                          c.definition
                            ? -74
                            : c.kind === "resistor" && !c.rotation
                              ? -23
                              : c.rotation
                                ? -72
                                : -54
                        }
                        fontWeight="600"
                        fontSize="15"
                        textAnchor="middle"
                      >
                        {mapped[i]
                          ? mapped[i] +
                            (active ? " · " + reading(c, values[i]) : "")
                          : serial(c, i)}
                      </text>
                    )}
                  </g>
                );
              })}
              {source && (
                <path
                  d={pathFor([
                    ends.get(source.from)!,
                    ...source.via,
                    pointer ?? ends.get(source.from)!,
                  ])}
                  stroke="#0d9488"
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeDasharray="8 4"
                  fill="none"
                  pointerEvents="none"
                />
              )}
              {[...ends.values()].map((s) => {
                const highlight = hover?.id === s.id || s.id === source?.from,
                  boardPin = !s.id.includes("."),
                  bread =
                    !boardPin &&
                    !components[Number(s.id.split(".")[0])]?.definition &&
                    components[Number(s.id.split(".")[0])]?.kind ===
                      "breadboard",
                  linked =
                    bread &&
                    hover &&
                    hover.id.split(".")[0] === s.id.split(".")[0] &&
                    strips.some(
                      (strip) =>
                        strip.includes(hover.id.split(".")[1]) &&
                        strip.includes(s.id.split(".")[1]),
                    ),
                  connected = wires.some(
                    (w) => w.from === s.id || w.to === s.id,
                  );
                return (
                  <g
                    key={s.id}
                    transform={"translate(" + s.x + " " + s.y + ")"}
                    tabIndex={0}
                    role="button"
                    aria-label={terminalName(s.id, components)}
                    data-terminal={s.id}
                    className="lab-socket cursor-crosshair"
                  >
                    <circle
                      r={bread ? 7.8 : boardPin ? 8.5 : 10}
                      fill="transparent"
                      className="socket-hit"
                    />
                    <circle
                      r={highlight ? 7 : bread ? 4 : boardPin ? 4.7 : 5.6}
                      stroke={
                        highlight ? "#0f766e" : boardPin ? "#e5c490" : "#687984"
                      }
                      strokeWidth={2}
                      fill={
                        highlight
                          ? "#b5fa79"
                          : linked
                            ? "#38c9a3"
                            : connected
                              ? "#314455"
                              : bread
                                ? "#465662"
                                : boardPin
                                  ? "#0e2029"
                                  : "white"
                      }
                    />
                    {connected && (
                      <circle r="2" fill="#fff" pointerEvents="none" />
                    )}
                  </g>
                );
              })}
              {wire &&
                wirePoints.map((q, i) => {
                  const end =
                    i === 0
                      ? wire.from
                      : i === wirePoints.length - 1
                        ? wire.to
                        : undefined;
                  return (
                    <g
                      key={i}
                      data-end={end}
                      data-bend={end ? undefined : i - 1}
                      transform={"translate(" + q.x + " " + q.y + ")"}
                      className="cursor-move"
                      onDoubleClick={() => {
                        if (!end)
                          commit(
                            {
                              ...wire,
                              via: wirePoints
                                .slice(1, -1)
                                .filter((_, j) => j !== i - 1)
                                .map(({ x, y }) => ({ x, y })),
                            },
                            wireIndex,
                          );
                      }}
                    >
                      <circle r="10" fill="transparent" />
                      <circle
                        r={end ? 7 : 5.7}
                        strokeWidth="2.5"
                        stroke="#0f766e"
                        fill={end ? "#b6f66f" : "white"}
                      />
                    </g>
                  );
                })}
            </svg>
            {hover && (
              <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
                <span className="rounded-md bg-stone-900 px-3 py-1.5 font-medium text-white">
                  {terminalName(hover.id, components)}
                </span>
              </div>
            )}
            <div className="absolute right-3 bottom-3 flex items-center rounded-lg border border-stone-200 bg-white shadow-xs">
              <button
                aria-label="Zoom out"
                className="lab-tool"
                onClick={() => setZoom(Math.max(0.65, zoom / 1.25))}
              >
                <Minus size={14} />
              </button>
              <button
                aria-label="Fit circuit"
                title="Fit circuit"
                className="lab-tool"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                <Focus size={15} />
              </button>
              <button
                aria-label="Zoom in"
                className="lab-tool"
                onClick={() => setZoom(Math.min(3, zoom * 1.25))}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
          <div className="flex min-h-11 flex-wrap items-center gap-2 border-t border-stone-200 px-3 py-1.5">
            {source ? (
              <>
                <CornerDownRight size={14} />
                <span className="flex-1">{hint}</span>
                <button
                  aria-label="Cancel wire"
                  onClick={deselect}
                  className="lab-tool"
                >
                  <X size={14} />
                </button>
              </>
            ) : wire ? (
              <>
                <strong>
                  {wire.from} ↔ {wire.to}
                </strong>
                {Object.entries(colors).map(([name, value]) => (
                  <button
                    key={name}
                    aria-label={"Wire color " + name}
                    aria-pressed={name === wireColor(wire)}
                    onClick={() =>
                      commit(
                        { ...wire, color: name as Wire["color"] },
                        wireIndex,
                      )
                    }
                    className={
                      "h-4 w-4 rounded-full " +
                      (wireColor(wire) === name
                        ? "ring-1 ring-offset-2 ring-stone-600"
                        : "")
                    }
                    style={{ background: value }}
                  />
                ))}
                {ask && (
                  <button
                    aria-label="Ask about this wire"
                    title="Ask about this wire"
                    className="lab-tool inline-flex items-center gap-1"
                    onClick={() =>
                      ask(
                        "Wire · " +
                          [wire.from, wire.to]
                            .map((k) => terminalName(k, components))
                            .join(" → "),
                      )
                    }
                  >
                    <MessageCircle size={15} />
                    Ask
                  </button>
                )}
                <button
                  className="lab-tool ml-auto"
                  title="Straighten wire"
                  aria-label="Straighten wire"
                  onClick={() => commit({ ...wire, via: [] }, wireIndex)}
                >
                  <Unplug size={15} />
                </button>
                <button
                  className="lab-tool"
                  title="Delete wire"
                  aria-label="Delete wire"
                  onClick={del}
                >
                  <Trash2 size={15} />
                </button>
              </>
            ) : part ? (
              <>
                <strong>{partName(part)}</strong>
                <span className="text-stone-500">{serial(part, selected)}</span>
                {ask && (
                  <button
                    aria-label="Ask about this component"
                    title="Ask about this component"
                    className="lab-tool inline-flex items-center gap-1"
                    onClick={() =>
                      ask(
                        partName(part) +
                          " " +
                          (selected + 1) +
                          " · " +
                          serial(part, selected),
                      )
                    }
                  >
                    <MessageCircle size={15} />
                    Ask
                  </button>
                )}
                <button
                  className="lab-tool ml-auto"
                  title="Rotate part"
                  aria-label="Rotate part"
                  onClick={rotate}
                >
                  <RotateCw size={15} />
                </button>
                <button
                  className="lab-tool"
                  title="Remove component"
                  aria-label="Remove component"
                  onClick={del}
                >
                  <Trash2 size={15} />
                </button>
              </>
            ) : (
              <>
                <MousePointer2 size={14} />
                <span className="text-stone-600">{hint}</span>
              </>
            )}
          </div>
          {wire && (
            <p className="px-3 pb-2 text-[11px] text-stone-500">{hint}</p>
          )}
          {issue && (
            <p role="alert" className="bg-amber-50 px-3 py-1 text-amber-900">
              {issue}
            </p>
          )}
        </>
      )}
      {!heading &&
        components.some((c) =>
          ["dial", "sonar", "button"].includes(c.kind),
        ) && (
          <div className="max-h-28 overflow-y-auto border-t border-stone-200">
            {components.map((c, i) =>
              c.kind === "button" ? (
                <button
                  key={i}
                  className="m-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 active:bg-teal-100"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    input(i, 1);
                  }}
                  onPointerUp={() => input(i, 0)}
                  onPointerCancel={() => input(i, 0)}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") input(i, 1);
                  }}
                  onKeyUp={() => input(i, 0)}
                  onBlur={() => {
                    if (c.value) input(i, 0);
                  }}
                >
                  Hold button {i + 1} · {c.value ? "HIGH" : "LOW"}
                </button>
              ) : c.kind === "dial" || c.kind === "sonar" ? (
                <label key={i} className="flex items-center gap-3 px-4 py-3">
                  {c.definition?.name ??
                    (c.kind === "dial" ? "Dial" : "Distance")}
                  <input
                    aria-label={
                      c.definition?.name ??
                      (c.kind === "dial" ? "Dial" : "Distance")
                    }
                    className="min-w-0 flex-1 accent-teal-700"
                    type="range"
                    value={c.value}
                    min={c.kind === "dial" ? 0 : 2}
                    max={c.kind === "dial" ? 100 : 400}
                    onChange={(e) => input(i, Number(e.target.value))}
                  />
                  <strong className="min-w-12 text-right">{reading(c)}</strong>
                </label>
              ) : null,
            )}
          </div>
        )}
    </div>
  );
}
