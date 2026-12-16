import { AnnotationLayer, type AnnotationGeometry } from "@agent-commons/ui";
import {
  Check,
  Highlighter,
  MapPin,
  MessageSquarePlus,
  MousePointer2,
  Scan,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { LabNote, Project } from "@/lib/code-lab/project";

type Geo = AnnotationGeometry;
type Draft = Omit<LabNote, "body" | "status" | "id">;
const surfaces = [
  "svg.sketch-canvas",
  "svg[aria-label='Interactive board and signal wires']",
  "svg[data-lab-schematic]",
  "canvas[data-lab-model]",
  "canvas[data-story]",
  "iframe[data-play]",
  "[data-lab-artifact] textarea",
  ".lab-edit textarea",
  ".lab-workspace .cm-editor",
  ".lab-workspace .lab-edit",
];
export function current() {
  for (const selector of surfaces) {
    const el = [...document.querySelectorAll<HTMLElement>(selector)].find(
      (el) => el.clientWidth && el.clientHeight,
    );
    if (el) return el;
  }
}
export function locationOf(el: Element) {
  const { x: left, y: top, width, height } = el.getBoundingClientRect();
  const matrix =
    el instanceof SVGSVGElement
      ? (el.classList.contains("sketch-canvas")
          ? el.querySelector("g")
          : el
        )?.getScreenCTM()
      : null;
  const shot = Number(el.getAttribute("data-shot")) || undefined;
  return { rect: { left, top, width, height }, shot, matrix };
}
type View = ReturnType<typeof locationOf>;
function anchor(g: Geo, { matrix, rect, shot }: View, view: string): Draft {
  if (!matrix) return { ...g, view, shot };
  const inv = matrix.inverse();
  const p = new DOMPoint(
    rect.left + rect.width * g.x,
    rect.top + rect.height * g.y,
  ).matrixTransform(inv);
  return {
    ...g,
    view,
    world: [
      p.x,
      p.y,
      (g.width ?? 0) * rect.width * inv.a,
      (g.height ?? 0) * rect.height * inv.d,
    ],
  };
}
function project<T extends Draft>(note: T, { matrix, rect }: View) {
  if (!matrix || !note.world) return note;
  const [x, y, w, h] = note.world,
    p = new DOMPoint(x, y).matrixTransform(matrix);
  return {
    ...note,
    x: (p.x - rect.left) / rect.width,
    y: (p.y - rect.top) / rect.height,
    width: (w * matrix.a) / rect.width,
    height: (h * matrix.d) / rect.height,
  };
}
function selectedText() {
  const e = document.activeElement;
  if (
    e instanceof HTMLTextAreaElement &&
    e.closest(".lab-workspace") &&
    !e.closest(".lab-coach")
  ) {
    const line = e.value.slice(0, e.selectionStart).split("\n").length;
    return e.selectionStart < e.selectionEnd
      ? (
          "Line " +
          line +
          " · " +
          e.value.slice(e.selectionStart, e.selectionEnd)
        ).slice(0, 500)
      : "";
  }
  const s = getSelection();
  const parent = s?.anchorNode?.parentElement;
  return parent?.closest(".lab-workspace") &&
    !parent.closest(".lab-coach,aside")
    ? s?.toString().trim().slice(0, 500)
    : "";
}
export function Notes({
  root,
  view,
  paused,
  update,
  ask,
}: {
  root: Project;
  view: string;
  paused: boolean;
  update: (notes: LabNote[]) => void;
  ask?: (s: string) => void;
}) {
  const [open, toggle] = useState(false);
  const [tool, choose] = useState<"select" | "point" | "region">("select");
  const [surface, setSurface] = useState<View>();
  const [draft, mark] = useState<Draft>();
  const [text, type] = useState("");
  const [focused, select] = useState("");
  const [excerpt, highlight] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const all = root.annotations ?? [];
  const notes = all.filter(
    (n) => n.view === view && (!n.shot || n.shot === surface?.shot),
  );
  const item = notes.find((n) => n.id === focused);
  const count = all.filter(
    (n) => n.view === view && n.status === "open",
  ).length;
  function close() {
    toggle(false);
    choose("select");
    mark(undefined);
    select("");
    type("");
    highlight("");
  }
  useEffect(() => {
    if (!open) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    let last = "",
      frame = 0;
    function refresh() {
      const target = current(),
        next = target && locationOf(target);
      const key = next
        ? JSON.stringify([next.rect, next.shot, next.matrix?.toString()])
        : "none";
      if (key !== last) {
        last = key;
        setSurface(next);
      }
      frame = requestAnimationFrame(refresh);
    }
    refresh();
    document.addEventListener("keydown", key);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", key);
    };
  }, [open, view]);
  function save() {
    if (!draft || !text.trim() || paused || all.length >= 80) return;
    const id = crypto.randomUUID();
    update([...all, { ...draft, body: text.trim(), status: "open", id }]);
    select(id);
    mark(undefined);
    type("");
  }
  function focus(n: LabNote) {
    select(n.id);
    mark(undefined);
    choose("select");
    type("");
  }
  function start(d: Draft) {
    mark(d);
    select("");
    choose("select");
    type("");
  }
  const visible = surface
    ? notes
        .filter((n) => !n.excerpt && n.status === "open")
        .map((n) => project(n, surface))
    : [];
  const hover =
    surface && draft && !draft.excerpt
      ? project({ ...draft, id: "draft", body: "New note" }, surface)
      : undefined;
  return (
    <div ref={box}>
      <button
        aria-label="Annotate workspace"
        aria-expanded={open}
        className="studio-btn"
        title="Pin a note, mark a region or highlight selected text"
        onPointerDown={() => highlight(selectedText() ?? "")}
        onClick={() => (open ? close() : toggle(true))}
      >
        <MessageSquarePlus size={16} />
        {count > 0 && <span>{count}</span>}
      </button>
      {open && (
        <>
          {surface && (
            <div
              className="fixed z-30 overflow-hidden pointer-events-none"
              style={surface.rect}
            >
              <AnnotationLayer
                tool={paused ? "select" : tool}
                notes={hover ? [...visible, hover] : visible}
                onCreate={(g) => start(anchor(g, surface, view))}
                onSelect={(n) => {
                  const note = notes.find((a) => a.id === n.id);
                  if (note) focus(note);
                }}
              />
            </div>
          )}
          <div
            className="studio-notes"
            role="region"
            aria-label="Workspace notes"
          >
            <div className="flex items-center gap-1">
              {(
                [
                  ["select", MousePointer2, "Browse notes"],
                  ["point", MapPin, "Point annotation"],
                  ["region", Scan, "Region annotation"],
                ] as const
              ).map(([t, I, label]) => (
                <button
                  key={t}
                  className="studio-btn"
                  aria-label={label}
                  aria-pressed={t === tool}
                  title={label}
                  disabled={t !== "select" && (paused || !surface)}
                  onClick={() => {
                    choose(t);
                    mark(undefined);
                    select("");
                    type("");
                  }}
                >
                  <I size={15} />
                </button>
              ))}
              <button
                className="studio-btn"
                disabled={!excerpt || paused}
                title="Select text in the editor before opening notes"
                aria-label="Highlight selected text"
                onClick={() => start({ x: 0, y: 0, excerpt, view })}
              >
                <Highlighter size={15} />
              </button>
              <span className="ml-auto truncate text-xs">
                {view} {surface?.shot ? "· Shot " + surface.shot : ""}
              </span>
              <button
                className="lab-tool"
                aria-label="Close notes"
                onClick={close}
              >
                <X size={14} />
              </button>
            </div>
            {tool !== "select" ? (
              <p>
                {tool === "region"
                  ? "Drag across an area to highlight it."
                  : "Click a point to leave a note."}
              </p>
            ) : draft ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                {draft.excerpt && <mark>{draft.excerpt}</mark>}
                <textarea
                  aria-label="Annotation text"
                  className="w-full rounded-lg border border-stone-200 p-2"
                  autoFocus
                  rows={2}
                  placeholder="What should change here?"
                  value={text}
                  onChange={(e) => type(e.target.value)}
                  maxLength={400}
                />
                <button
                  disabled={!text.trim() || paused || all.length >= 80}
                  className="studio-btn bg-teal-50"
                >
                  {all.length >= 80 ? "80 notes saved" : "Save note"}
                </button>
              </form>
            ) : item ? (
              <div className="space-y-2">
                {item.excerpt && <mark>{item.excerpt}</mark>}
                <p>{item.body}</p>
                <div className="flex items-center gap-1">
                  {ask && (
                    <button
                      className="studio-btn bg-teal-50"
                      onClick={() => {
                        const { world, x, y, width, height } = item;
                        const area =
                          world ??
                          [x, y, width ?? 0, height ?? 0].map(
                            (n) => +n.toFixed(3),
                          );
                        ask(
                          view +
                            (item.shot ? " shot " + item.shot : "") +
                            " · " +
                            (item.excerpt ??
                              (world ? "board " : "viewport ") +
                                area.join(", ")) +
                            " · " +
                            item.body,
                        );
                        close();
                      }}
                    >
                      Ask Copilot
                    </button>
                  )}
                  <button
                    disabled={paused}
                    className="studio-btn"
                    onClick={() =>
                      update(
                        all.map((a) =>
                          a.id === item.id
                            ? {
                                ...a,
                                status:
                                  a.status === "open" ? "resolved" : "open",
                              }
                            : a,
                        ),
                      )
                    }
                  >
                    <Check size={14} />
                    {item.status === "open" ? "Resolve" : "Reopen"}
                  </button>
                  <button
                    disabled={paused}
                    className="lab-tool"
                    aria-label="Delete note"
                    onClick={() => update(all.filter((a) => a.id !== item.id))}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <button className="underline" onClick={() => select("")}>
                  All notes in view
                </button>
              </div>
            ) : notes.length ? (
              notes.map((n) => (
                <button
                  key={n.id}
                  className="block w-full rounded p-1 text-left hover:bg-amber-50"
                  onClick={() => focus(n)}
                >
                  {n.status === "resolved"
                    ? "✓ "
                    : n.excerpt
                      ? "❝ "
                      : visible.findIndex((v) => v.id === n.id) + 1 + ". "}
                  {n.body}
                </button>
              ))
            ) : (
              <p>
                Pin a point, drag a region or select text before opening notes.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
