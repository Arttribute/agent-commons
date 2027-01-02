"use client";
import {
  useEffect,
  useImperativeHandle,
  type Ref,
  memo,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import { Minus, Plus, Scan, X } from "lucide-react";
import {
  bounds,
  canConnect,
  duplicateItems,
  freehand,
  isLink,
  moveItems,
  nextId,
  pencilPath,
  sweepEraser,
  removeItems,
  resizeItem,
  resolved,
  round,
  sketchSchema,
  type Element as Item,
  type Sketch,
  type XY,
} from "../../lib/code-lab/sketch";
import { exportSketch, SketchArtwork } from "./sketch-art";
import { SketchToolbar, tools, type Style, type Tool } from "./sketch-toolbar";
import "./sketch.css";

const Art = memo(SketchArtwork);
const ink: Style = {
  stroke: "#243344",
  fill: "none",
  width: 2,
  font: 18,
  dashed: false,
  rough: true,
};
type View = XY & { scale: number };
type Gesture = {
  unique?: string;
  type: Tool | "move" | "resize" | "start" | "end";
  id: number;
  origin: XY;
  view: View;
  selection: Set<string>;
  items: Sketch;
  path: XY[];
  source?: string;
};
const empty = new Set<string>();
const within = (n: number) => Math.max(0.1, Math.min(5, n));
const tip: Record<Tool, string> = {
  select: "Double-click to label · Shift-click to select more · Space to pan",
  pan: "Drag the board to look around",
  pen: "Draw with a finger, stylus or mouse",
  erase: "Tap a mark or drag across several · Esc to cancel",
  arrow: "Drag between shapes to keep them connected",
  line: "Drag a line or connect two shapes",
  text: "Click to type",
  note: "Click to leave a note",
  ellipse: "Drag an ellipse",
  box: "Drag a rectangle",
  diamond: "Drag a decision shape",
};
function point(p: XY, v: View) {
  return { x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale };
}
function inkPoint(pos: XY, view: View) {
  const { x, y } = point(pos, view);
  return { x: round(x), y: round(y) };
}
function atZoom(v: View, by: number, anchor: XY) {
  const scale = within(v.scale * by),
    p = point(anchor, v);
  return { scale, x: anchor.x - p.x * scale, y: anchor.y - p.y * scale };
}
function fit(svg: SVGSVGElement, items: Sketch): View {
  const b = bounds(items);
  const w = svg.clientWidth,
    h = svg.clientHeight;
  // The tool strip docks on the left in the narrow container layout.
  const strip = w <= 620 ? 52 : 0;
  const center = (w + strip) / 2;
  if (!b) return { scale: 1, x: center, y: h / 2 };
  const scale = within(
    Math.min(
      1.25,
      Math.max(60, w - (strip ? strip + 30 : 72)) / b.w,
      Math.max(60, h - 160) / b.h,
    ),
  );
  return {
    scale,
    x: center - (b.x + b.w / 2) * scale,
    y: h / 2 - (b.y + b.h / 2) * scale,
  };
}
function position(
  event: { clientX: number; clientY: number },
  svg: SVGSVGElement,
) {
  const b = svg.getBoundingClientRect();
  return { x: event.clientX - b.left, y: event.clientY - b.top };
}
function hit(p: XY, items: Sketch, except?: string) {
  return items.findLast(
    (e) =>
      e.id !== except &&
      canConnect(e) &&
      p.x >= e.x - 6 &&
      p.x <= e.x + e.w + 6 &&
      p.y >= e.y - 6 &&
      p.y <= e.y + e.h + 6,
  );
}
function samples(e: PointerEvent<SVGSVGElement>) {
  const batch = e.nativeEvent.getCoalescedEvents?.() ?? [];
  // Some browsers omit the dispatched endpoint, especially on pointerup.
  const last = batch.at(-1);
  if (!last || last.clientX !== e.clientX || last.clientY !== e.clientY)
    return [...batch, e.nativeEvent];
  return batch;
}
function trace(path: SVGPathElement, points: XY[]) {
  // Keep the live pencil path independent of React's saved artwork.
  const d = points.map(({ x, y }) => x + " " + y).join(" L");
  path.setAttribute("d", "M" + d + (points.length === 1 ? "l0 0" : ""));
}
export type SketchControls = { cancelGesture: () => boolean };
function rect(a: XY, b: XY) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}
export type SketchReview = {
  svg: SVGSVGElement;
  selection: Set<string>;
  focus: (index: number) => void;
  center: XY;
};
export function SketchBoard({
  review,
  ref,
  shared,
  items,
  change,
  paused,
  ask,
}: {
  ref?: Ref<SketchControls>;
  review?: (r: SketchReview | null) => void;
  shared?: boolean;
  items: Sketch;
  change: (next: Sketch) => void;
  paused: boolean;
  ask?: (target: string) => void;
}) {
  const root = useRef<SVGSVGElement>(null);
  const trail = useRef<SVGPathElement>(null);
  const [erasing, fade] = useState(empty);
  const gesture = useRef<Gesture | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const space = useRef(false);
  const [hand, setHand] = useState(false);
  const [panning, setPanning] = useState(false);
  const fingers = useRef(new Map<number, XY>());
  const pinch = useRef<{ view: View; center: XY; distance: number } | null>(
    null,
  );
  function touchSpan() {
    const [a, b] = [...fingers.current.values()];
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  }
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [tool, setTool] = useState<Tool>("select");
  const [selection, select] = useState(empty);
  const [preview, show] = useState<Sketch>();
  const [marquee, box] = useState<ReturnType<typeof rect>>();
  const [target, highlight] = useState<string>();
  const [edit, setEdit] = useState<Item>();
  const [style, setStyle] = useState(ink);
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    const svg = root.current;
    if (!review || !svg) return;
    review({
      svg,
      selection,
      center: point({ x: svg.clientWidth / 2, y: svg.clientHeight / 2 }, view),
      focus(index) {
        const item = items[index];
        if (!item) return;
        select(new Set([item.id]));
        setView(fit(svg, [item]));
      },
    });
    return () => review(null);
  }, [items, review, selection, view]);
  const initial = useRef(items);
  useEffect(() => {
    const svg = root.current!;
    let fitted = false;
    const observer = new ResizeObserver(() => {
      if (!fitted && svg.clientWidth && svg.clientHeight) {
        setView(fit(svg, initial.current));
        fitted = true;
      }
    });
    observer.observe(svg);
    function wheel(e: WheelEvent) {
      e.preventDefault();
      if (gesture.current) return;
      if (fingers.current.size) return;
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        (e.deltaX ||
          e.shiftKey ||
          (e.deltaMode === 0 && Math.abs(e.deltaY) < 60))
      ) {
        const unit = e.deltaMode === 1 ? 16 : 1;
        setView((v) => ({
          ...v,
          x: v.x - (e.deltaX || (e.shiftKey ? e.deltaY : 0)) * unit,
          y: v.y - (e.shiftKey ? 0 : e.deltaY) * unit,
        }));
        return;
      }
      const anchor = position(e, svg);
      setView((v) =>
        atZoom(
          v,
          Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.002),
          anchor,
        ),
      );
    }
    function releaseSpace() {
      space.current = false;
      setHand(false);
    }
    function hold(e: globalThis.KeyboardEvent) {
      if (
        e.code !== "Space" ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.defaultPrevented
      )
        return;
      if (
        !svg.matches(":hover, :focus") ||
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
      e.preventDefault();
      space.current = true;
      setHand(true);
    }
    function lift(e: globalThis.KeyboardEvent) {
      if (e.code === "Space") releaseSpace();
    }
    function cancel() {
      releaseSpace();
      fingers.current.clear();
      pinch.current = null;
      resetDrag();
    }
    window.addEventListener("keydown", hold);
    window.addEventListener("keyup", lift);
    window.addEventListener("blur", cancel);
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", hold);
      window.removeEventListener("keyup", lift);
      window.removeEventListener("blur", cancel);
      svg.removeEventListener("wheel", wheel);
      observer.disconnect();
    };
  }, []);
  const drawn = paused ? items : (preview ?? items);
  const selected = drawn.filter((e) => selection.has(e.id));
  const single =
    selected.length === 1 ? resolved(selected[0], drawn) : undefined;
  const canLabel = !!single && single.kind !== "pen";
  const handles = bounds(drawn, selection);
  function commit(next: Sketch) {
    if (paused) return false;
    if (!sketchSchema.safeParse(next).success) {
      report(
        "This change exceeds the board limits. Try a smaller drawing or check the connectors.",
      );
      return false;
    }
    report("");
    // These are already typed board edits (imports are parsed on load). Keep
    // unchanged object references across history entries and render passes.
    change(next);
    return true;
  }
  function choose(next: Tool) {
    resetDrag();
    setTool(next);
    select(empty);
    root.current?.focus();
  }
  function resetDrag() {
    gesture.current = null;
    trail.current?.removeAttribute("d");
    fade(empty);
    setPanning(false);
    show(undefined);
    box(undefined);
    highlight(undefined);
  }
  useImperativeHandle(ref, () => ({
    cancelGesture() {
      const pending = gesture.current !== null;
      resetDrag();
      select(empty);
      setEdit(undefined);
      return pending;
    },
  }));
  function duplicate() {
    const next = duplicateItems(items, selection);
    if (commit(next))
      select(new Set(next.slice(items.length).map((e) => e.id)));
  }
  function remove() {
    if (commit(removeItems(items, selection))) select(empty);
  }
  function reorder(front: boolean) {
    const rest = items.filter((e) => !selection.has(e.id)),
      chosen = items.filter((e) => selection.has(e.id));
    commit(front ? [...rest, ...chosen] : [...chosen, ...rest]);
  }
  function paint(patch: Partial<Style>) {
    setStyle({ ...style, ...patch });
    if (selected.length)
      commit(items.map((e) => (selection.has(e.id) ? { ...e, ...patch } : e)));
  }
  function saveText(value: string) {
    if (edit?.text.startsWith("@table "))
      value = "@table " + value.slice(0, 693);
    setEdit(undefined);
    if (!edit || !items.some((e) => e.id === edit.id) || paused) return;
    const text = value.trim();
    if (text === edit.text) return;
    const next = items.map((e) => {
      if (e.id !== edit.id) return e;
      if (e.kind !== "text" && e.kind !== "note") return { ...e, text };
      const font = e.font,
        cols = Math.max(
          1,
          Math.floor((e.w - (e.kind === "note" ? 24 : 4)) / (font * 0.57)),
        );
      const rows = text
        .split("\n")
        .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / cols)), 0);
      return {
        ...e,
        text,
        h: Math.max(
          e.h,
          Math.ceil(rows * font * 1.25) + (e.kind === "note" ? 24 : 4),
        ),
      };
    });
    commit(next);
  }
  function snapped(p: XY) {
    const f = (v: number) => (snap ? Math.round(v / 20) * 20 : round(v));
    return { x: f(p.x), y: f(p.y) };
  }
  function begin(e: PointerEvent<SVGSVGElement>) {
    if (e.button > 1 || paused) return;
    const svg = e.currentTarget;
    e.preventDefault();
    if (e.pointerType === "touch") {
      // Palm touches must not interrupt a stylus stroke.
      if (gesture.current && !fingers.current.has(gesture.current.id)) return;
      fingers.current.set(e.pointerId, position(e, svg));
      svg.setPointerCapture(e.pointerId);
      if (fingers.current.size >= 2) {
        resetDrag();
        pinch.current = { view, ...touchSpan() };
        setPanning(true);
        return;
      }
    }
    if (gesture.current) return;
    svg.focus({ preventScroll: true });
    const target = e.target as SVGElement;
    let type: Gesture["type"] = space.current || e.button === 1 ? "pan" : tool;
    const pos = position(e, svg),
      p = type === "pen" ? inkPoint(pos, view) : snapped(point(pos, view));
    let ids = selection,
      source: string | undefined;
    const id = target.closest("[data-id]")?.getAttribute("data-id");
    const handle = target.getAttribute("data-handle");
    if (type === "select") {
      if (handle === "resize" || handle === "start" || handle === "end")
        type = handle;
      else if (id) {
        ids = new Set(selection);
        if (e.shiftKey && ids.has(id)) {
          ids.delete(id);
          select(ids);
          return;
        }
        if (!e.shiftKey && !ids.has(id)) ids.clear();
        ids.add(id);
        select(ids);
        type = "move";
      } else {
        ids = e.shiftKey ? new Set(selection) : new Set<string>();
        select(ids);
      }
    } else if (type === "pen") {
      trace(trail.current!, [p]);
    } else if (type === "erase") {
      ids = new Set(id ? [id] : []);
      if (id) fade(new Set(ids));
    } else if (type === "arrow" || type === "line") source = hit(p, items)?.id;
    svg.setPointerCapture(e.pointerId);
    if (type === "pan") setPanning(true);
    gesture.current = {
      type,
      id: e.pointerId,
      unique: shared ? "s" + crypto.randomUUID() : undefined,
      origin: type === "pan" ? pos : p,
      view,
      selection: ids,
      items,
      path: type === "erase" ? [{ x: e.clientX, y: e.clientY }] : [p],
      source,
    };
  }
  function drag(e: PointerEvent<SVGSVGElement>, end = false) {
    if (e.pointerType === "touch" && fingers.current.has(e.pointerId)) {
      fingers.current.set(e.pointerId, position(e, e.currentTarget));
      const base = pinch.current;
      if (base && fingers.current.size >= 2) {
        const current = touchSpan(),
          next = atZoom(
            base.view,
            current.distance / base.distance,
            base.center,
          );
        setView({
          ...next,
          x: next.x + current.center.x - base.center.x,
          y: next.y + current.center.y - base.center.y,
        });
      }
      if (end) fingers.current.delete(e.pointerId);
      if (base) {
        if (!fingers.current.size) {
          pinch.current = null;
          setPanning(false);
        }
        return;
      }
    }
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    if (paused || g.items !== items) {
      resetDrag();
      return;
    }
    const svg = e.currentTarget;
    if (g.type === "pen") {
      const bounds = svg.getBoundingClientRect();
      for (const event of samples(e)) {
        const pt = inkPoint(
          { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
          g.view,
        );
        const last = g.path.at(-1)!;
        const distance =
          Math.hypot(pt.x - last.x, pt.y - last.y) * g.view.scale;
        if (distance < (end ? 0.01 : 0.75)) continue;
        g.path.push(pt);
        if (g.path.length >= 3200) g.path = pencilPath(g.path, g.view.scale);
      }
      if (!end) {
        trace(trail.current!, g.path);
        return;
      }
      resetDrag();
      const stroke = freehand(
        g.unique ?? nextId(items),
        pencilPath(g.path, g.view.scale),
        style,
      );
      commit([...items, stroke]);
      return;
    }
    if (g.type === "erase") {
      // Leave faded objects in the hit stack until release. Otherwise a tap
      // erases a second object when the first vanishes under the pointer.
      const ids = g.selection,
        before = ids.size;
      const mark = (x: number, y: number) => {
        const item = document.elementFromPoint(x, y)?.closest("[data-id]");
        const id = item?.getAttribute("data-id");
        if (item && id && svg.contains(item)) ids.add(id);
      };
      for (const event of samples(e)) {
        const to = { x: event.clientX, y: event.clientY };
        sweepEraser(g.path[0], to, mark);
        g.path[0] = to;
      }
      if (!end) {
        if (before !== ids.size) fade(new Set(ids));
        return;
      }
      resetDrag();
      if (ids.size) commit(removeItems(items, ids));
      return;
    }
    const pos = position(e, svg),
      v = g.view;
    const p = snapped(point(pos, v)),
      a = g.origin,
      dx = round(p.x - a.x),
      dy = round(p.y - a.y);
    const type = g.type,
      ids = g.selection;
    let next = items;
    let added: Item | undefined;
    const moved = Math.hypot(dx, dy) * v.scale > 3;
    const current = items.find((item) => ids.has(item.id));
    if (type === "pan")
      setView({ ...v, x: v.x + pos.x - a.x, y: v.y + pos.y - a.y });
    else if (type === "select") {
      const r = rect(a, p);
      box(r);
      const inside = items.filter((e) => {
        const s = resolved(e, items);
        return (
          Math.min(s.x, s.x + s.w) >= r.x &&
          Math.min(s.y, s.y + s.h) >= r.y &&
          Math.max(s.x, s.x + s.w) <= r.x + r.w &&
          Math.max(s.y, s.y + s.h) <= r.y + r.h
        );
      });
      select(new Set([...ids, ...inside.map((e) => e.id)]));
    } else if (type === "move") {
      if (moved) next = moveItems(items, ids, dx, dy);
    } else if (type === "resize" && current) {
      const size = resizeItem(
        current,
        current.x,
        current.y,
        Math.max(10, round(p.x - current.x)),
        Math.max(10, round(p.y - current.y)),
      );
      next = items.map((n) => (n === current ? size : n));
    } else if ((type === "start" || type === "end") && current) {
      const r = resolved(current, items),
        first = type === "start";
      const to = hit(p, items, (first ? r.to : r.from) ?? undefined)?.id;
      highlight(to);
      const changed = first
        ? {
            ...r,
            ...p,
            w: r.x + r.w - p.x,
            h: r.y + r.h - p.y,
            from: to ?? null,
          }
        : { ...r, w: p.x - r.x, h: p.y - r.y, to: to ?? null };
      next = items.map((n) => (n === current ? changed : n));
    } else if (type !== "resize" && type !== "start" && type !== "end") {
      const id = g.unique ?? nextId(items),
        link = type === "line" || type === "arrow";
      if (link) {
        const to = hit(p, items, g.source)?.id;
        highlight(to);
        if (moved || !g.source)
          added = {
            id,
            ...style,
            kind: type,
            ...a,
            w: moved ? dx : 130,
            h: moved ? dy : 0,
            from: g.source,
            to,
            text: "",
          };
      } else {
        const note = type === "note",
          text = type === "text",
          diamond = type === "diamond";
        const r = moved
          ? rect(a, p)
          : {
              ...a,
              w: note ? 172 : text ? 190 : diamond ? 148 : 160,
              h: note ? 140 : text ? 34 : diamond ? 110 : 84,
            };
        added = {
          id,
          ...style,
          kind: type,
          ...r,
          w: Math.max(16, r.w),
          h: Math.max(16, r.h),
          text: "",
          fill: note && style.fill === "none" ? "#fff1a8" : style.fill,
        };
      }
      if (added) next = [...items, added];
    }
    if (!end) {
      if (next !== items) show(next);
      return;
    }
    resetDrag();
    if (next === items || !commit(next)) return;
    if (added) {
      setTool("select");
      select(new Set([added.id]));
      if (type === "note" || type === "text") setEdit(added);
    }
  }

  function cancelPointer(e: PointerEvent<SVGSVGElement>) {
    fingers.current.delete(e.pointerId);
    if (!fingers.current.size && pinch.current) {
      pinch.current = null;
      setPanning(false);
    }
    if (gesture.current?.id === e.pointerId) resetDrag();
  }
  function key(e: KeyboardEvent<SVGSVGElement>) {
    if (paused) return;
    const mod = e.metaKey || e.ctrlKey,
      k = e.key.toLowerCase();
    const shortcut = tools.find((t) => t[3].toLowerCase() === k);
    if (k === "escape") {
      resetDrag();
      choose("select");
    } else if (k === " ") {
      space.current = true;
      setHand(true);
    } else if (mod && k === "a") {
      setTool("select");
      select(new Set(items.map((e) => e.id)));
    } else if (mod && k === "d" && selected.length) duplicate();
    else if (!mod && shortcut) choose(shortcut[0]);
    else if ((k === "backspace" || k === "delete") && selected.length) remove();
    else if (k === "enter" && single && canLabel) setEdit(single);
    else if (k.startsWith("arrow") && selected.length) {
      const n = e.shiftKey ? 10 : 1;
      commit(
        moveItems(
          items,
          selection,
          k === "arrowleft" ? -n : k === "arrowright" ? n : 0,
          k === "arrowup" ? -n : k === "arrowdown" ? n : 0,
        ),
      );
    } else return;
    e.preventDefault();
  }
  function zoom(by: number) {
    const svg = root.current!;
    setView((v) =>
      atZoom(v, by, { x: svg.clientWidth / 2, y: svg.clientHeight / 2 }),
    );
  }
  async function load(f: File) {
    try {
      if (f.size > 1000000) throw Error();
      const data = JSON.parse(await f.text());
      const next = sketchSchema.parse(data.sketch ?? data);
      if (
        items.length &&
        !window.confirm("Replace this sketch? You can undo this change.")
      )
        return;
      if (commit(next)) {
        choose("select");
        setView(fit(root.current!, next));
      }
    } catch {
      report("Choose an editable CommonLab sketch JSON file.");
    }
  }
  const scale = view.scale;
  return (
    <div className="sketch-space">
      <svg
        className="sketch-canvas"
        data-tool={tool}
        data-selection={[...selection].join(",")}
        aria-label="Sketch canvas"
        role="application"
        tabIndex={0}
        ref={root}
        style={{
          backgroundImage: grid
            ? "radial-gradient(circle, #cbd5dd 0.9px, transparent 1px)"
            : "none",
          backgroundSize:
            20 * scale * (scale < 0.35 ? 4 : 1) +
            "px " +
            20 * scale * (scale < 0.35 ? 4 : 1) +
            "px",
          backgroundPosition:
            "calc(" +
            view.x +
            "px - " +
            10 * scale * (scale < 0.35 ? 4 : 1) +
            "px) calc(" +
            view.y +
            "px - " +
            10 * scale * (scale < 0.35 ? 4 : 1) +
            "px)",
          cursor: panning
            ? "grabbing"
            : hand || tool === "pan"
              ? "grab"
              : tool === "select"
                ? "default"
                : tool === "erase"
                  ? undefined
                  : "crosshair",
        }}
        onKeyDown={key}
        onPointerDown={begin}
        onPointerMove={(e) => drag(e)}
        onPointerUp={(e) => drag(e, true)}
        onPointerCancel={cancelPointer}
        onLostPointerCapture={cancelPointer}
        onDoubleClick={(e) => {
          if (paused || tool !== "select") return;
          const id = (e.target as SVGElement)
            .closest("[data-id]")
            ?.getAttribute("data-id");
          const item = items.find((n) => n.id === id);
          if (item && item.kind !== "pen") setEdit(item);
        }}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${scale})`}>
          <Art
            items={drawn}
            interactive
            erasePadding={tool === "erase" ? 6 / scale : undefined}
            erasing={erasing}
          />
          <path
            ref={trail}
            pointerEvents="none"
            fill="none"
            stroke={style.stroke}
            strokeWidth={style.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={style.dashed ? "7 6" : undefined}
          />
          {drawn
            .filter((e) => selection.has(e.id) || e.id === target)
            .map((item) => {
              const e = resolved(item, drawn),
                pad = 4 / scale;
              return (
                <rect
                  key={item.id}
                  x={Math.min(e.x, e.x + e.w) - pad}
                  y={Math.min(e.y, e.y + e.h) - pad}
                  width={Math.abs(e.w) + 2 * pad}
                  height={Math.abs(e.h) + 2 * pad}
                  rx={pad}
                  stroke={target === item.id ? "#4e62d1" : "#008679"}
                  strokeWidth={1.5 / scale}
                  pointerEvents="none"
                  fill="none"
                />
              );
            })}
          {handles &&
            single &&
            tool === "select" &&
            (isLink(single) ? (
              (["start", "end"] as const).map((k) => (
                <circle
                  key={k}
                  aria-label={"Move " + k + " of connector"}
                  data-handle={k}
                  cx={single.x + (k === "end" ? single.w : 0)}
                  cy={single.y + (k === "end" ? single.h : 0)}
                  r={7 / scale}
                  stroke="#008679"
                  fill="white"
                  strokeWidth={2 / scale}
                  cursor="crosshair"
                />
              ))
            ) : (
              <rect
                data-handle="resize"
                aria-label="Resize shape"
                x={handles.x + handles.w - 4 / scale}
                y={handles.y + handles.h - 4 / scale}
                width={12 / scale}
                height={12 / scale}
                rx={2 / scale}
                fill="white"
                stroke="#008679"
                strokeWidth={2 / scale}
                cursor="nwse-resize"
              />
            ))}
          {marquee && (
            <rect
              {...marquee}
              stroke="#008679"
              fill="#008679"
              fillOpacity=".06"
              strokeWidth={1 / scale}
            />
          )}
        </g>
      </svg>
      <fieldset disabled={paused} className="contents">
        <SketchToolbar
          tool={tool}
          choose={choose}
          style={selected[0] ?? style}
          paint={paint}
          count={items.length}
          canLabel={canLabel}
          selected={selected.length}
          ask={
            ask
              ? () =>
                  ask(
                    "Sketch selection · " +
                      selected
                        .map((i) => i.id)
                        .join(", ")
                        .slice(0, 350),
                  )
              : undefined
          }
          duplicate={duplicate}
          remove={remove}
          reorder={reorder}
          label={() => single && setEdit(single)}
          grid={grid}
          snap={snap}
          toggleGrid={() => setGrid(!grid)}
          toggleSnap={() => setSnap(!snap)}
          save={(format) =>
            void exportSketch(items, format).catch(() =>
              report("Could not export this sketch."),
            )
          }
          load={() => file.current?.click()}
        />
        <input
          className="hidden"
          aria-label="Open sketch file"
          type="file"
          accept=".json"
          ref={file}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
            e.target.value = "";
          }}
        />
      </fieldset>
      <div className="sketch-zoom">
        <button
          className="sketch-btn"
          aria-label="Zoom out sketch"
          onClick={() => zoom(1 / 1.25)}
        >
          <Minus size={14} />
        </button>
        <button
          aria-label="Reset zoom"
          className="min-w-10 tabular-nums"
          onClick={() => zoom(1 / view.scale)}
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          className="sketch-btn"
          aria-label="Zoom in sketch"
          onClick={() => zoom(1.25)}
        >
          <Plus size={14} />
        </button>
        <button
          className="sketch-btn"
          aria-label="Fit sketch"
          title="Fit to view"
          onClick={() => setView(fit(root.current!, items))}
        >
          <Scan size={15} />
        </button>
      </div>
      <p className="sketch-tip">
        {paused
          ? "Class paused"
          : selected.length > 1
            ? selected.length + " selected"
            : tip[tool]}
      </p>
      {error && (
        <div
          role="alert"
          className="absolute inset-x-4 bottom-16 flex items-center justify-between rounded-lg bg-amber-100 p-2 text-xs"
        >
          {error}
          <button aria-label="Close warning" onClick={() => report("")}>
            <X size={14} />
          </button>
        </div>
      )}
      {edit && !paused && (
        <form
          className="sketch-label"
          onSubmit={(e) => {
            e.preventDefault();
            saveText(String(new FormData(e.currentTarget).get("text")));
          }}
        >
          <label className="flex items-center justify-between font-medium">
            {edit.text.startsWith("@table ")
              ? "Table name and fields"
              : "Edit text"}
            <button
              type="button"
              aria-label="Cancel text"
              onClick={() => setEdit(undefined)}
            >
              <X size={16} />
            </button>
          </label>
          <textarea
            name="text"
            autoFocus
            aria-label="Sketch text"
            rows={edit.text.startsWith("@table ") ? 6 : 3}
            maxLength={edit.text.startsWith("@table ") ? 693 : 700}
            defaultValue={edit.text.replace(/^@table /, "")}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setEdit(undefined);
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                saveText(e.currentTarget.value);
              }
            }}
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-stone-500">
              Shift + Enter for a new line
            </span>
            <button className="rounded-lg bg-slate-950 px-3 py-2 text-white">
              Done
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
