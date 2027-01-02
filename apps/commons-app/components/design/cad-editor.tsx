"use client";
import { useEffect, useState, useRef, type PointerEvent } from "react";
import {
  Circle,
  CircleDashed,
  Copy,
  Magnet,
  Maximize,
  Minus,
  MousePointer2,
  Plus,
  RectangleHorizontal,
  Ruler,
  Slash,
  Spline,
  Trash2,
  Type,
} from "lucide-react";
import { entitySchema, type Drawing, type Entity } from "@/lib/designs";
import { round, bounds, move, strokes, svgPath, type XY } from "@/lib/drawing";
import type { SheetReview } from "./design-notes";

const tools = [
  ["select", "Select or pan", MousePointer2],
  ["line", "Line", Slash],
  ["rect", "Rectangle", RectangleHorizontal],
  ["circle", "Circle", Circle],
  ["arc", "Arc", CircleDashed],
  ["polyline", "Polyline", Spline],
  ["dimension", "Measure", Ruler],
  ["text", "Text", Type],
] as const;
type Tool = (typeof tools)[number][0];
type View = ReturnType<typeof bounds>;
function fit(entities: Entity[]) {
  const { left, bottom, width, height } = bounds(entities);
  const w = Math.max(10, width * 1.3, height * 0.4),
    h = Math.max(10, height * 1.3, width * 0.25);
  return {
    left: left + (width - w) / 2,
    bottom: bottom + (height - h) / 2,
    width: w,
    height: h,
  };
}
function make(
  tool: Tool,
  [x, y]: XY,
  [x2, y2]: XY,
  points: XY[],
): Entity | undefined {
  const style = {
    layer: tool === "dimension" ? "Dimensions" : "0",
    color: tool === "dimension" ? "#ba5819" : "#275ab6",
  };
  const radius = round(Math.hypot(x2 - x, y2 - y));
  if (tool === "text")
    return { ...style, type: tool, x, y, height: 4, text: "Label" };
  if (tool === "polyline")
    return {
      ...style,
      type: tool,
      points: [...points, [x2, y2]],
      closed: false,
    };
  if (!radius) return;
  switch (tool) {
    case "rect":
      return {
        ...style,
        type: tool,
        x: Math.min(x, x2),
        y: Math.min(y, y2),
        width: round(Math.abs(x2 - x)),
        height: round(Math.abs(y2 - y)),
      };
    case "circle":
      return { ...style, type: tool, x, y, radius };
    case "arc":
      return { ...style, type: tool, x, y, radius, start: 0, end: 180 };
    case "line":
      return { ...style, type: tool, x, y, x2, y2 };
    case "dimension":
      return {
        ...style,
        type: tool,
        x,
        y,
        x2,
        y2,
        offset: round(radius * 0.1),
      };
  }
}

type Gesture = { id: number; index: number; start: XY; view: View };
export function CadEditor({
  design,
  change,
  review,
}: {
  design: Drawing;
  change: (d: Drawing) => void;
  review: (r: SheetReview | null) => void;
}) {
  const { entities } = design;
  const svg = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [selected, select] = useState(-1);
  const [view, setView] = useState(() => fit(entities));
  const [snap, setSnap] = useState(true);
  const [points, setPoints] = useState<XY[]>([]);
  const [cursor, setCursor] = useState<XY>([0, 0]);
  const [draft, setDraft] = useState<Entity>();
  const [error, setError] = useState("");
  const drag = useRef<Gesture | null>(null);
  const active = entities[selected];
  useEffect(() => {
    if (svg.current)
      review({
        svg: svg.current,
        selected,
        wireIndex: -1,
        focus: (i) => {
          select(i);
          if (entities[i]) setView(fit([entities[i]]));
        },
      });
    return () => review(null);
  }, [selected, review, entities]);
  function choose(t: Tool) {
    setDraft(undefined);
    drag.current = null;
    setPoints([]);
    setTool(t);
    setError("");
  }
  function commit(next: Entity, index = selected) {
    const parsed = entitySchema.safeParse(next);
    if (!parsed.success) {
      setError("Check the layer, coordinates and dimensions.");
      return;
    }
    const updated = [...entities];
    updated[index] = parsed.data;
    change({ ...design, entities: updated });
    select(index);
    choose("select");
  }
  function finish(closed = false) {
    if (points.length >= 2)
      commit(
        { type: "polyline", points, closed, layer: "0", color: "#275ab6" },
        entities.length,
      );
  }
  function locate(e: PointerEvent<SVGSVGElement>): XY {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      e.currentTarget.getScreenCTM()!.inverse(),
    );
    const n = snap && tool !== "select" ? Math.round : round;
    return [n(p.x), n(-p.y)];
  }
  function start(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    const index =
      tool === "select"
        ? Number(
            (e.target as Element)
              .closest("[data-entity]")
              ?.getAttribute("data-entity") ?? -1,
          )
        : -1;
    const point = locate(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, start: point, index, view };
    select(index);
    setError("");
  }
  function update(e: PointerEvent<SVGSVGElement>, done = false) {
    const g = drag.current,
      p = locate(e);
    setCursor(p);
    if (!g && tool === "polyline" && points.length > 0) {
      setDraft(make(tool, points[0], p, points));
      return;
    }
    if (!g || g.id !== e.pointerId) return;
    if (done) {
      drag.current = null;
      setDraft(undefined);
    }
    if (tool === "polyline") {
      if (done) {
        const last = points[points.length - 1];
        if (points.length > 2 && p[0] === points[0][0] && p[1] === points[0][1])
          return finish(true);
        if (!last || p[0] !== last[0] || p[1] !== last[1])
          setPoints([...points, p]);
      }
      return;
    }
    let next: Entity | undefined;
    if (tool === "select") {
      const dx = p[0] - g.start[0],
        dy = p[1] - g.start[1];
      if (g.index < 0) {
        setView({ ...view, left: view.left - dx, bottom: view.bottom - dy });
        return;
      }
      const n = snap ? Math.round : round;
      if (!n(dx) && !n(dy)) {
        setDraft(undefined);
        return;
      }
      next = move(entities[g.index], n(dx), n(dy));
    } else next = make(tool, g.start, p, points);
    if (!done) setDraft(next);
    else if (next) commit(next, g.index < 0 ? entities.length : g.index);
  }
  function zoom(k: number) {
    if (view.width * k < 0.05 || view.width * k > 500000) return;
    setView({
      left: view.left + (view.width * (1 - k)) / 2,
      bottom: view.bottom + (view.height * (1 - k)) / 2,
      width: view.width * k,
      height: view.height * k,
    });
  }
  const shown = entities.slice();
  if (draft) shown[tool === "select" ? selected : shown.length] = draft;
  const hint =
    tool === "select"
      ? "Drag a shape to move it, or drag the canvas to pan."
      : tool === "polyline"
        ? "Click vertices, then finish or close the path."
        : tool === "text"
          ? "Click to place text."
          : "Drag to draw. Edit measurements below.";
  const grid =
    10 ** Math.floor(Math.log10(Math.max(view.width, view.height) / 12));
  return (
    <div
      className="flex flex-col flex-1 min-h-0"
      onKeyDown={(e) => {
        if (e.key === "Escape") choose("select");
      }}
    >
      <div className="design-bar">
        {tools.map(([key, title, Icon]) => (
          <button
            key={key}
            type="button"
            title={title}
            aria-label={title}
            aria-pressed={tool === key}
            onClick={() => choose(key)}
          >
            <Icon size={16} />
          </button>
        ))}
        <button
          type="button"
          className="ml-auto"
          title="Snap to 1 mm"
          aria-label="Snap to 1 mm"
          aria-pressed={snap}
          onClick={() => setSnap(!snap)}
        >
          <Magnet size={16} />
          {snap ? "1 mm" : "Off"}
        </button>
        <button title="Zoom out" onClick={() => zoom(1.25)}>
          <Minus size={15} />
        </button>
        <button title="Zoom in" onClick={() => zoom(0.8)}>
          <Plus size={15} />
        </button>
        <button title="Fit drawing" onClick={() => setView(fit(entities))}>
          <Maximize size={15} />
        </button>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden bg-stone-50">
        <svg
          ref={svg}
          aria-label="Drawing in millimetres"
          className="block w-full h-full select-none touch-none"
          style={{ cursor: tool === "select" ? "grab" : "crosshair" }}
          viewBox={[
            view.left,
            -view.bottom - view.height,
            view.width,
            view.height,
          ].join(" ")}
          onPointerDown={start}
          onPointerMove={(e) => update(e)}
          onPointerUp={(e) => update(e, true)}
          onPointerCancel={() => {
            drag.current = null;
            setDraft(undefined);
          }}
        >
          <defs>
            <pattern
              id="cad-grid"
              width={grid}
              height={grid}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={`M0 ${grid}V0H${grid}`}
                stroke="currentColor"
                opacity=".22"
                vectorEffect="non-scaling-stroke"
                fill="none"
              />
            </pattern>
          </defs>
          <rect
            x={view.left - view.width * 10}
            y={-view.bottom - view.height * 11}
            width={view.width * 21}
            height={view.height * 21}
            fill="url(#cad-grid)"
          />
          {shown.map((entity, i) => (
            <g
              key={i}
              data-entity={i}
              style={{ cursor: tool === "select" ? "move" : undefined }}
            >
              {strokes(entity).map((line, j) => {
                const color = i === selected ? "#d97706" : line.color;
                return line.type === "text" ? (
                  <text
                    key={j}
                    x={line.x}
                    y={-line.y}
                    fontSize={line.height}
                    fill={color}
                  >
                    {line.text}
                  </text>
                ) : (
                  <g key={j} fill="none" strokeLinejoin="round">
                    <path
                      d={svgPath(line)}
                      vectorEffect="non-scaling-stroke"
                      stroke={color}
                      strokeWidth={i === selected ? 2.75 : 1.75}
                    />
                    <path
                      d={svgPath(line)}
                      vectorEffect="non-scaling-stroke"
                      stroke="transparent"
                      strokeWidth={14}
                    />
                  </g>
                );
              })}
            </g>
          ))}
          {points.length > 0 && !draft && (
            <polyline
              points={points.map(([x, y]) => x + "," + -y).join(" ")}
              stroke="#275ab6"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        <span className="absolute left-2 bottom-2 pointer-events-none rounded bg-white/90 px-2 py-1 text-[11px] tabular-nums">
          X {cursor[0]} · Y {cursor[1]} mm
        </span>
      </div>
      <div className="design-bar border-t border-stone-200">
        {tool === "polyline" && (
          <>
            <button onClick={() => finish()} disabled={points.length < 2}>
              Finish
            </button>
            <button onClick={() => finish(true)} disabled={points.length < 3}>
              Close path
            </button>
          </>
        )}
        {tool !== "select" && (
          <button onClick={() => choose("select")}>Cancel</button>
        )}
        <select
          aria-label="Select drawing object"
          value={selected}
          onChange={(e) => {
            choose("select");
            select(+e.target.value);
          }}
        >
          <option value={-1}>Objects ({entities.length})</option>
          {entities.map((e, i) => (
            <option key={i} value={i}>
              {i + 1} · {e.type} / {e.layer}
            </option>
          ))}
        </select>
        {!active ? (
          <span className="text-stone-500">{hint}</span>
        ) : (
          <>
            <button
              title="Copy object"
              onClick={() => commit(move(active, 5, 5), entities.length)}
            >
              <Copy size={15} />
            </button>
            <button
              title="Delete object"
              onClick={() => {
                change({
                  ...design,
                  entities: entities.filter((_, i) => i !== selected),
                });
                select(-1);
              }}
            >
              <Trash2 size={15} />
            </button>
            {Object.entries(active)
              .filter(([k]) => k !== "type" && k !== "points")
              .map(([k, v]) => (
                <label
                  className="flex gap-1 items-center"
                  key={selected + k + String(v)}
                >
                  {k}
                  {typeof v === "boolean" ? (
                    <input
                      type="checkbox"
                      checked={v}
                      onChange={() => commit({ ...active, [k]: !v })}
                    />
                  ) : (
                    <input
                      aria-label={k}
                      className={typeof v === "number" ? "w-[74px]" : "w-24"}
                      type={
                        k === "color"
                          ? "color"
                          : typeof v === "number"
                            ? "number"
                            : "text"
                      }
                      step="any"
                      defaultValue={v}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const field = e.currentTarget;
                        const value =
                          typeof v === "number"
                            ? field.valueAsNumber
                            : field.value;
                        if (value !== v) commit({ ...active, [k]: value });
                        field.value = String(v);
                      }}
                    />
                  )}
                </label>
              ))}
            {active.type === "polyline" &&
              active.points.map((pt, i) =>
                pt.map((n, j) => (
                  <label key={i + "-" + j + "-" + n}>
                    {(j ? "Y" : "X") + (i + 1)}
                    <input
                      type="number"
                      step="any"
                      defaultValue={n}
                      className="w-[74px]"
                      onBlur={(e) => {
                        const copy = active.points.slice();
                        copy[i] = j
                          ? [pt[0], e.target.valueAsNumber]
                          : [e.target.valueAsNumber, pt[1]];
                        if (e.target.valueAsNumber !== n)
                          commit({ ...active, points: copy });
                      }}
                    />
                  </label>
                )),
              )}
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs p-1 text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
