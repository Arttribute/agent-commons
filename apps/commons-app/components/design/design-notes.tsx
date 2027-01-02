"use client";
import { useEffect, useRef, useState, useMemo } from "react";
import { createPortal } from "react-dom";
import type { ModelReview } from "../../../commons-courses/components/code-lab/model-studio";
import {
  SpatialLayer,
  NoteMarkers,
  type StageProps,
} from "@/components/canvas/stages/stage-kit";
import {
  noteTarget,
  type NoteGeometry,
} from "@/components/canvas/canvas-notes";
import { designTarget, type Design, type DesignTarget } from "@/lib/designs";
import { clamp01 } from "@/components/canvas/canvas-notes";
import { insideOutline, type CanvasPoint } from "@/lib/canvas-outline";
import { selectionContext } from "@/lib/sketch-design";
import { round } from "@/lib/drawing";

export type SheetReview = {
  svg: SVGSVGElement;
  coordinateSpace?: SVGGraphicsElement;
  selection?: Set<string>;
  selected: number;
  wireIndex: number;
  focus: (index: number, wire?: number) => void;
};
type Triple = NonNullable<DesignTarget["local"]>;
type Hit = ReturnType<ModelReview["pick"]>;
type Point = CanvasPoint;

function label(d: Design, index?: number, wire?: number) {
  if (d.kind === "circuit" && wire !== undefined) {
    const w = d.wires[wire];
    if (w) return "Wire " + (wire + 1) + " · " + w.from + " → " + w.to;
  }
  if (index === undefined || index < 0) return d.name;
  if (d.kind === "cad") {
    const e = d.entities[index];
    if (e) return index + 1 + " · " + e.type + " / " + e.layer;
  } else if (d.kind === "model") {
    const part = d.items[index];
    if (part)
      return (
        index + 1 + " · " + part.name + " · " + part.size.join(" × ") + " mm"
      );
  } else if (d.kind === "sketch" && d.sketch[index])
    return index + 1 + " · " + d.sketch[index].kind;
  else if (d.kind === "circuit" && d.components[index])
    return index + 1 + " · " + d.components[index].kind;
  return d.name;
}

function perimeter(g: NoteGeometry) {
  if (!g.width || !g.height) return [];
  if (g.points)
    return g.points.filter(
      (_, i) => i % Math.ceil(g.points!.length / 160) === 0,
    );
  const { x, y, width: w, height: h } = g;
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}
function samples(g: NoteGeometry) {
  if (!g.width || !g.height) return [g];
  const sites: Point[] = [];
  for (const v of [0.5, 0.25, 0.75, 0.1, 0.9])
    for (const u of [0.5, 0.25, 0.75, 0.1, 0.9]) {
      const x = g.x + u * g.width,
        y = g.y + v * g.height;
      if (!g.points || insideOutline(g.points, x, y)) sites.push({ x, y });
    }
  return sites;
}
function modelTarget(model: ModelReview, g: NoteGeometry) {
  const hits = samples(g)
    .map((p) => model.pick(p.x, p.y))
    .filter((h) => h !== undefined);
  const main = hits[0];
  if (!main) return { camera: model.pose() };
  // On background along a lasso, keep its depth at the picked surface.
  const path = perimeter(g).map(({ x, y }) => {
    const hit = model.pick(x, y);
    return hit
      ? { index: hit.index, local: hit.local }
      : {
          index: main.index,
          local: model.toLocal(main.index, x, y, main.world),
        };
  });
  return {
    ...main,
    indices: Array.from(new Set(hits.map((h) => h.index))),
    camera: model.pose(),
    path,
  };
}
function sheetTarget(sheet: SheetReview, g: NoteGeometry, design: Design) {
  const { svg } = sheet,
    cad = design.kind === "cad";
  const r = svg.getBoundingClientRect(),
    m = (sheet.coordinateSpace ?? svg).getScreenCTM()?.inverse();
  const indexOf = (el: SVGElement) =>
    design.kind === "sketch"
      ? design.sketch.findIndex((e) => e.id === el.dataset.id)
      : Number(el.dataset.part ?? el.dataset.entity);
  if (!m) return {};
  const toWorld = ({ x, y }: Point): Triple => {
    const point = new DOMPoint(
      r.left + r.width * x,
      r.top + r.height * y,
    ).matrixTransform(m);
    return [round(point.x), round(cad ? -point.y : point.y), 0];
  };
  const center = { x: g.x + (g.width ?? 0) / 2, y: g.y + (g.height ?? 0) / 2 };
  const elements = Array.from(
    svg.querySelectorAll<SVGGraphicsElement>(
      "[data-part],[data-wire],[data-entity],[data-id]",
    ),
  );
  const hits = new Set<number>();
  let wire: number | undefined;
  for (const p of samples(g)) {
    const el = document
      .elementsFromPoint(r.left + r.width * p.x, r.top + r.height * p.y)
      .find(
        (e) =>
          svg.contains(e) &&
          e.closest("[data-part],[data-wire],[data-entity],[data-id]"),
      )
      ?.closest<SVGElement>("[data-part],[data-wire],[data-entity],[data-id]");
    if (!el) continue;
    const index = indexOf(el);
    if (index >= 0) hits.add(index);
    if (el.dataset.wire != null) wire ??= Number(el.dataset.wire);
  }
  if (g.width && g.height)
    for (const el of elements) {
      const b = el.getBoundingClientRect();
      const x = (b.left - r.left + b.width / 2) / r.width,
        y = (b.top - r.top + b.height / 2) / r.height;
      const index = indexOf(el);
      if (
        index >= 0 &&
        x >= g.x &&
        x <= g.x + g.width &&
        y >= g.y &&
        y <= g.y + g.height &&
        (!g.points || insideOutline(g.points, x, y))
      )
        hits.add(index);
    }
  const indices = Array.from(hits).slice(0, 64);
  return {
    index: indices[0],
    indices,
    wire,
    world: toWorld(center),
    path: perimeter(g).map((p) => ({ index: 0, local: toWorld(p) })),
  };
}

function projected(
  t: DesignTarget,
  model: ModelReview | null,
  sheet: SheetReview | null,
  design: Design,
): NoteGeometry | undefined {
  let pin: Point | undefined,
    path: Point[] = [];
  if (model && t.index !== undefined) {
    pin = model.project(t.index, t.local);
    path =
      t.path
        ?.map((p) => model.project(p.index, p.local))
        .filter((p) => p !== undefined) ?? [];
  } else if (sheet) {
    const svg = sheet.svg,
      m = (sheet.coordinateSpace ?? svg).getScreenCTM(),
      r = svg.getBoundingClientRect();
    if (!m || !r.width || !r.height) return;
    const norm = (x: number, y: number) => ({
      x: (x - r.left) / r.width,
      y: (y - r.top) / r.height,
    });
    const project = ([x, y]: Triple) => {
      const p = new DOMPoint(x, t.kind === "cad" ? -y : y).matrixTransform(m);
      return norm(p.x, p.y);
    };
    if (t.world) pin = project(t.world);
    else {
      const target =
        design.kind === "sketch"
          ? '[data-id="' + design.sketch[t.index ?? -1]?.id + '"]'
          : t.wire !== undefined
            ? '[data-wire="' + t.wire + '"]'
            : '[data-part="' + t.index + '"],[data-entity="' + t.index + '"]';
      const b = svg.querySelector(target)?.getBoundingClientRect();
      if (b) pin = norm(b.left + b.width / 2, b.top + b.height / 2);
    }
    path = t.path?.map((p) => project(p.local)) ?? [];
  }
  if (!pin) return;
  if (path.length >= 3) {
    const points = path.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }));
    const xx = points.map((p) => p.x),
      yy = points.map((p) => p.y),
      x = Math.min(...xx),
      y = Math.min(...yy);
    const width = Math.max(...xx) - x,
      height = Math.max(...yy) - y;
    if (width > 0 && height > 0) return { points, x, y, width, height };
  }
  if (pin.x >= 0 && pin.x <= 1 && pin.y >= 0 && pin.y <= 1) return pin;
}

export function DesignNotes({
  stage,
  design,
  dirty,
  model,
  sheet,
}: {
  stage: StageProps;
  design: Design;
  dirty: boolean;
  model: ModelReview | null;
  sheet: SheetReview | null;
}) {
  const assembly = !!(model && design.kind === "circuit" && design.model);
  const [version, redraw] = useState(0);
  const surface = model?.canvas ?? sheet?.svg;
  const picked = useRef<Hit>(undefined);
  const last = useRef("");
  const focused = useRef<string | null>(null);
  const { notes, focusedNoteId, onViewer } = stage;
  useEffect(() => {
    if (!surface) return;
    let frame = 0;
    function request() {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          redraw((n) => n + 1);
        });
    }
    function pick(event: Event) {
      if (!model) return;
      const r = model.canvas.getBoundingClientRect(),
        e = event as PointerEvent;
      picked.current = model.pick(
        (e.clientX - r.left) / r.width,
        (e.clientY - r.top) / r.height,
      );
      request();
    }
    const resize = new ResizeObserver(request);
    resize.observe(surface);
    const change = new MutationObserver(request);
    if (sheet) change.observe(surface, { attributeFilter: ["viewBox"] });
    surface.addEventListener("lab-view", request);
    surface.addEventListener("pointerup", pick, true);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      change.disconnect();
      surface.removeEventListener("lab-view", request);
      surface.removeEventListener("pointerup", pick, true);
    };
  }, [surface, model, sheet]);
  useEffect(() => {
    function publish() {
      if (design.kind === "sketch" && sheet?.selection) {
        const data = selectionContext(design, sheet.selection, dirty);
        const next = JSON.stringify(data);
        if (next !== last.current) {
          last.current = next;
          onViewer({ design: data });
        }
        return;
      }
      const selected = model?.selection() ?? sheet?.selected ?? -1;
      const index = selected >= 0 ? selected : undefined;
      const wire =
        sheet && sheet.wireIndex >= 0 && index === undefined
          ? sheet.wireIndex
          : undefined;
      const hit =
        model && picked.current?.index === index ? picked.current : undefined;
      const designView: DesignTarget = {
        kind: design.kind,
        index,
        wire,
        ...hit,
        dirty,
        assembly,
        camera: model?.pose(),
        label:
          assembly && design.kind === "circuit"
            ? design.model?.items[selected]?.name
            : label(design, index, wire),
      };
      const id = JSON.stringify(designView);
      if (last.current !== id) {
        last.current = id;
        onViewer({ design: designView });
      }
    }
    publish();
  }, [model, sheet, version, onViewer, design, dirty, assembly]);
  const marked = useMemo(
    () =>
      notes.map((note) => {
        const t = noteTarget(note);
        const parsed = designTarget.safeParse(
          t && "design" in t ? t.design : undefined,
        );
        return {
          note,
          target:
            parsed.success &&
            parsed.data.kind === design.kind &&
            !!parsed.data.assembly === assembly
              ? parsed.data
              : undefined,
        };
      }),
    [notes, design.kind, assembly],
  );
  useEffect(() => {
    if (!focusedNoteId) {
      focused.current = null;
      return;
    }
    if (!surface || dirty || focused.current === focusedNoteId) return;
    const target = marked.find(
      (n) => n.note.annotationId === focusedNoteId,
    )?.target;
    if (!target) return;
    focused.current = focusedNoteId;
    model?.focus(target.index, target.camera);
    sheet?.focus(target.index ?? -1, target.wire);
  }, [marked, focusedNoteId, model, sheet, surface, dirty]);
  if (!surface?.parentElement || dirty) return null;
  function draft(
    type: "point" | "region",
    geometry: NoteGeometry,
    anchor: Point,
  ) {
    const data: Partial<DesignTarget> = model
      ? modelTarget(model, geometry)
      : sheet
        ? sheetTarget(sheet, geometry, design)
        : {};
    const target: DesignTarget = {
      kind: design.kind,
      ...data,
      assembly,
      label:
        assembly && design.kind === "circuit"
          ? design.model?.items[data.index ?? -1]?.name
          : label(design, data.index, data.wire),
    };
    stage.onDraft({
      kind: type,
      geometry,
      anchor,
      target: { type, design: target },
    });
  }
  const visible = marked.flatMap(({ note, target }) => {
    if (!target) return [];
    if (
      !target.world &&
      target.index === undefined &&
      target.wire === undefined
    )
      return [note];
    const geometry = projected(target, model, sheet, design);
    return geometry ? [{ ...note, geometry: { ...geometry } }] : [];
  });
  return createPortal(
    <>
      <SpatialLayer
        tool={stage.tool}
        disabled={!stage.canAnnotate}
        onPoint={(g, a) => draft("point", g, a)}
        onRegion={(g, a) => draft("region", g, a)}
      />
      <div className="pointer-events-none absolute inset-0 z-20">
        <NoteMarkers
          notes={visible}
          numberOf={stage.numberOf}
          focusedNoteId={focusedNoteId}
          onOpenNote={stage.onOpenNote}
        />
      </div>
    </>,
    surface.parentElement,
  );
}
