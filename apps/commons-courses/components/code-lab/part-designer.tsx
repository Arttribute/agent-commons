"use client";

import { useRef, useState } from "react";
import {
  PencilRuler,
  Download,
  Upload,
  X,
  Trash2,
  Plus,
  Pencil,
  Copy,
} from "lucide-react";
import {
  behaviorRoles,
  behaviors,
  baseKind,
  defaultPads,
  definitionSchema,
  edges,
  newDefinition,
  padPoint,
  shapes,
  type Behavior,
  type Pad,
  type PartDefinition,
} from "../../lib/code-lab/part-definition";
import {
  parts,
  maxParts,
  type Project,
  type Kind,
  type Point,
} from "../../lib/code-lab/project";
import { saveDefinition } from "../../lib/code-lab/part-library";

const behaviorName = (b: Behavior) =>
  b === "connector" ? "Connector" : parts[b].name;
const slots = edges.flatMap((edge) =>
  [1, 2, 3, 4, 5].map((slot) => ({ edge, slot })),
);
const padDistance = (p: Pick<Pad, "slot" | "edge">, x: number, y: number) => {
  const a = padPoint(p);
  return Math.hypot(a.x - x, a.y - y);
};
const cls =
  "block w-full min-w-0 rounded-lg border border-stone-200 bg-white p-2 text-[13px] text-stone-900";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs font-medium hover:bg-stone-50 disabled:opacity-40";
const icon =
  "rounded-md p-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-950";
export function PartSymbol({
  part,
  value = 0,
  schematic = false,
  pads = false,
}: {
  part: PartDefinition;
  value?: number;
  schematic?: boolean;
  pads?: boolean;
}) {
  const { shape, color, behavior, terminals } = part;
  const shell = schematic ? "#fff" : color;
  const ink = schematic ? "#1f2937" : "white";
  const output = ["led", "motor", "buzzer", "servo"].includes(behavior);
  const state =
    behavior === "servo"
      ? Math.round(value) + "°"
      : behavior === "buzzer"
        ? Math.round(value) + " Hz"
        : behavior === "button"
          ? value
            ? "On"
            : "Off"
          : behavior === "sonar"
            ? value + " cm"
            : Math.round(value) + "%";
  return (
    <g>
      {terminals.map((t, i) => {
        const a = padPoint(t);
        return (
          <g key={i}>
            <path
              d={`M ${a.x} ${a.y} L ${a.x * 0.35} ${a.y * 0.35}`}
              stroke={schematic ? "#364151" : "#92999d"}
              strokeWidth="5"
              strokeLinecap="round"
            />
            {pads && (
              <circle
                cx={a.x}
                cy={a.y}
                r={5}
                fill="#f3c864"
                stroke="#70522d"
                strokeWidth="1.5"
              />
            )}
          </g>
        );
      })}
      {shape === "disc" ? (
        <circle r={41} fill={shell} stroke="#192e3b" strokeWidth={2} />
      ) : (
        <rect
          x={-48}
          y={-38}
          width={96}
          height={76}
          rx={shape === "board" ? 7 : 36}
          stroke="#192e3b"
          strokeWidth={2}
          fill={shell}
        />
      )}
      <g textAnchor="middle" fill={ink} fontWeight="600">
        <text
          y={-7}
          fontSize={Math.max(
            8,
            Math.min(11, 112 / Math.max(1, part.name.length)),
          )}
          stroke={schematic ? "none" : "#0005"}
          strokeWidth="2.5"
          paintOrder="stroke"
        >
          {part.name.length > 14 ? part.name.slice(0, 13) + "…" : part.name}
        </text>
        {!schematic && output && (
          <circle
            cx={-18}
            cy={10}
            r={7}
            fill={value ? "#fff693" : "#18242e"}
            stroke="#fff9"
            strokeWidth={1.5}
          />
        )}
        <text
          y={14}
          x={output && !schematic ? 10 : 0}
          fontSize={10}
          stroke={schematic ? "none" : "#0005"}
          strokeWidth="2.5"
          paintOrder="stroke"
        >
          {schematic || behavior === "resistor" || behavior === "connector"
            ? behaviorName(behavior).slice(0, 10)
            : state}
        </text>
      </g>
      {terminals.map((t, i) => {
        const a = padPoint(t),
          left = a.dx < 0;
        return (
          <text
            key={i}
            x={a.x - a.dx * 13}
            y={a.y - a.dy * 11 + 3}
            textAnchor={a.dx ? (left ? "start" : "end") : "middle"}
            fontWeight={600}
            fill="#213240"
            stroke="#fff"
            strokeWidth="2.5"
            paintOrder="stroke"
            fontSize="8.5"
          >
            {t.id.slice(0, 4)}
          </text>
        );
      })}
    </g>
  );
}

function saveFile(d: PartDefinition) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.download = (d.name.replace(/[^a-z0-9_-]/gi, "-") || "part") + ".part.json";
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function PartDesigner({
  project,
  change,
  add,
  definitions,
  editable,
  classroom,
  search,
}: {
  project: Project;
  change: (p: Project) => void;
  add: (kind: Kind, at?: Point, definition?: PartDefinition) => void;
  definitions: PartDefinition[];
  editable: boolean;
  classroom: boolean;
  search: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [draft, update] = useState<PartDefinition>(newDefinition);
  const [original, setOriginal] = useState<string>();
  const [error, report] = useState("");
  const [selected, pick] = useState(0);
  const [notice, message] = useState("");
  const drag = useRef<number | null>(null);
  function open(design = newDefinition(), edit = false) {
    report("");
    message("");
    pick(0);
    update(design);
    setOriginal(edit ? design.name : undefined);
    dialog.current?.showModal();
  }
  function patch(values: Partial<PartDefinition>) {
    report("");
    update((d) => ({ ...d, ...values }));
  }
  function changePad(i: number, props: Partial<Pad>) {
    patch({
      terminals: draft.terminals.map((t, j) =>
        i === j ? { ...t, ...props } : t,
      ),
    });
  }
  function save(copy = false) {
    const d = valid.success ? valid.data : null;
    if (!d) return;
    try {
      change(saveDefinition(project, d, copy ? undefined : original));
      dialog.current?.close();
      message(
        classroom
          ? "Saved in this project. Use Class → Set as class starter to share the palette."
          : "Saved in this project. Export the part to use it in another project.",
      );
    } catch (e) {
      report((e as Error).message);
    }
  }
  async function importPart(file: File) {
    try {
      if (file.size > 16384) throw Error("Choose a part file under 16 KB.");
      const result = definitionSchema.safeParse(JSON.parse(await file.text()));
      if (!result.success)
        throw Error("Invalid part. " + result.error.issues[0].message);
      if (result.data.behavior === "sonar" && project.board === "pico")
        throw Error("Ultrasonic sensors require the Uno simulation.");
      open(result.data);
    } catch (e) {
      message(
        e instanceof SyntaxError
          ? "Choose a CommonLab part JSON file."
          : (e as Error).message,
      );
    }
  }
  const valid = definitionSchema.safeParse(draft);
  const roles = behaviorRoles[draft.behavior];
  return (
    <>
      {editable && (
        <div className="mb-2 flex gap-1">
          <button
            type="button"
            className={btn + " flex-1"}
            onClick={() => open()}
          >
            <PencilRuler size={14} />
            Design part
          </button>
          <button
            type="button"
            className={btn}
            aria-label="Import part"
            title="Import a .part.json file"
            onClick={() => input.current?.click()}
          >
            <Upload size={14} />
            Import
          </button>
          <input
            ref={input}
            aria-label="Import part file"
            type="file"
            hidden
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importPart(file);
              e.target.value = "";
            }}
          />
        </div>
      )}
      {notice && (
        <p
          role="status"
          className="mb-2 rounded-md bg-stone-50 p-2 text-[11px] leading-4"
        >
          {notice}
        </p>
      )}
      {definitions
        .filter((d) =>
          (d.name + " " + behaviorName(d.behavior))
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        )
        .map((d) => (
          <div
            key={d.name}
            className="mb-1 flex items-center gap-0.5 rounded-md hover:bg-teal-50"
          >
            <button
              type="button"
              title={d.description || d.name}
              aria-label={"Add " + d.name}
              className="flex min-w-0 flex-1 items-center gap-1 text-left"
              draggable={project.components.length < maxParts}
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  "application/x-commonlab-part",
                  "custom:" + d.name,
                );
                e.dataTransfer.effectAllowed = "copy";
              }}
              disabled={project.components.length >= maxParts}
              onClick={() => add(baseKind(d.behavior), undefined, d)}
            >
              <svg viewBox="-78 -68 156 136" className="h-11 w-12 shrink-0">
                <PartSymbol part={d} pads />
              </svg>
              <span className="truncate text-xs font-medium">
                {d.name}
                <span className="block text-[10px] text-stone-500">
                  {d.terminals.length} pins
                </span>
              </span>
            </button>
            {editable && (
              <button
                type="button"
                className={icon}
                aria-label={"Edit " + d.name}
                title="Edit design"
                onClick={() =>
                  open(
                    d,
                    !!project.library?.some((item) => item.name === d.name),
                  )
                }
              >
                <Pencil size={13} />
              </button>
            )}
            <button
              type="button"
              className={icon}
              aria-label={"Export " + d.name}
              title="Download part JSON"
              onClick={() => saveFile(d)}
            >
              <Download size={13} />
            </button>
          </div>
        ))}
      {editable && (
        <dialog
          ref={dialog}
          aria-label="Design a component"
          className="m-auto max-h-[92dvh] w-[min(780px,96vw)] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/30"
        >
          <div className="flex items-center gap-2 border-b border-stone-200 px-5 py-3">
            <PencilRuler size={17} />
            <h2 className="mr-auto text-sm font-semibold">
              Component designer
            </h2>
            <button
              type="button"
              aria-label="Close designer"
              className={icon}
              onClick={() => dialog.current?.close()}
            >
              <X size={17} />
            </button>
          </div>
          <div className="grid gap-5 p-5 text-xs sm:grid-cols-[4fr_5fr]">
            <div className="min-w-0 space-y-3">
              <div className="rounded-xl border border-stone-200 bg-[#f7faf9] p-3">
                <svg
                  viewBox="-81 -72 162 144"
                  className="mx-auto max-h-48 w-full touch-none select-none"
                  aria-label="Part preview"
                  onPointerMove={(e) => {
                    if (drag.current === null) return;
                    const mat = e.currentTarget.getScreenCTM();
                    if (!mat) return;
                    const point = new DOMPoint(
                      e.clientX,
                      e.clientY,
                    ).matrixTransform(mat.inverse());
                    const best = slots
                      .filter(
                        (s) =>
                          !draft.terminals.some(
                            (t, i) =>
                              i !== drag.current &&
                              s.edge === t.edge &&
                              s.slot === t.slot,
                          ),
                      )
                      .sort(
                        (a, b) =>
                          padDistance(a, point.x, point.y) -
                          padDistance(b, point.x, point.y),
                      )[0];
                    if (best) changePad(drag.current, best);
                  }}
                  onLostPointerCapture={() => {
                    drag.current = null;
                  }}
                >
                  <PartSymbol part={draft} pads value={75} />
                  {draft.terminals.map((t, i) => {
                    const a = padPoint(t);
                    return (
                      <circle
                        key={i}
                        cx={a.x}
                        cy={a.y}
                        r={8}
                        data-pad={i}
                        fill="transparent"
                        stroke={selected === i ? "#00877a" : "transparent"}
                        strokeWidth="2"
                        className="cursor-grab"
                        onPointerDown={(e) => {
                          pick(i);
                          drag.current = i;
                          e.currentTarget.ownerSVGElement?.setPointerCapture(
                            e.pointerId,
                          );
                        }}
                      />
                    );
                  })}
                </svg>
                <p className="mt-2 text-center text-[11px] text-stone-600">
                  Drag a gold pin to move it along an edge.
                </p>
              </div>
              <label className="block">
                Part name
                <input
                  aria-label="Part name"
                  className={cls}
                  value={draft.name}
                  maxLength={40}
                  onChange={(e) => patch({ name: e.target.value })}
                />
              </label>
              <label className="block">
                Simulate as
                <select
                  aria-label="Simulate as"
                  className={cls}
                  value={draft.behavior}
                  onChange={(e) => {
                    const behavior = e.target.value as Behavior;
                    patch({ behavior, terminals: defaultPads(behavior) });
                    pick(0);
                  }}
                >
                  {behaviors
                    .filter((b) => b !== "sonar" || project.board === "uno")
                    .map((b) => (
                      <option key={b} value={b}>
                        {behaviorName(b)}
                      </option>
                    ))}
                </select>
              </label>
              <div className="flex gap-3">
                <label className="flex-1">
                  Shape
                  <select
                    className={cls}
                    value={draft.shape}
                    onChange={(e) =>
                      patch({
                        shape: e.target.value as PartDefinition["shape"],
                      })
                    }
                  >
                    {shapes.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Color
                  <input
                    className="block h-9 w-14"
                    type="color"
                    value={draft.color}
                    onChange={(e) => patch({ color: e.target.value })}
                  />
                </label>
              </div>
              <label className="block">
                Notes for learners
                <textarea
                  className={cls}
                  value={draft.description ?? ""}
                  maxLength={360}
                  rows={2}
                  onChange={(e) => patch({ description: e.target.value })}
                />
              </label>
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">Terminals</h3>
              <p className="my-2 leading-5 text-stone-600">
                {draft.behavior === "connector"
                  ? "Pins in the same group are electrically joined. Use a new group for an independent path."
                  : parts[draft.behavior].help +
                    " Pins sharing a role are joined internally."}
              </p>
              <div className="max-h-64 overflow-auto">
                <div className="grid grid-cols-[1fr_1fr_1fr_42px_24px] gap-1 pb-1 text-[11px] text-stone-500">
                  <span>Pin</span>
                  <span>
                    {draft.behavior === "connector" ? "Group" : "Role"}
                  </span>
                  <span>Edge</span>
                  <span>Slot</span>
                </div>
                {draft.terminals.map((t, i) => (
                  <div
                    key={i}
                    onFocus={() => pick(i)}
                    className={
                      "mb-1 grid grid-cols-[1fr_1fr_1fr_42px_24px] items-center gap-1 rounded-md " +
                      (i === selected ? "bg-teal-100" : "")
                    }
                  >
                    <input
                      className={cls}
                      aria-label={"Pin name " + (i + 1)}
                      maxLength={10}
                      value={t.id}
                      onChange={(e) => changePad(i, { id: e.target.value })}
                    />
                    <select
                      className={cls + " !px-0"}
                      aria-label={"Pin role " + (i + 1)}
                      value={t.role}
                      onChange={(e) => changePad(i, { role: e.target.value })}
                    >
                      {roles.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                    <select
                      className={cls + " !px-0"}
                      aria-label={"Pin edge " + (i + 1)}
                      value={t.edge}
                      onChange={(e) =>
                        changePad(i, { edge: e.target.value as Pad["edge"] })
                      }
                    >
                      {edges.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                    <select
                      className={cls + " !px-0"}
                      aria-label={"Pin slot " + (i + 1)}
                      value={t.slot}
                      onChange={(e) =>
                        changePad(i, { slot: Number(e.target.value) })
                      }
                    >
                      {[1, 2, 3, 4, 5].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label={"Remove pin " + (i + 1)}
                      className="p-1 text-stone-500 hover:text-red-700"
                      onClick={() => {
                        patch({
                          terminals: draft.terminals.filter((_, j) => j !== i),
                        });
                        pick(0);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className={btn}
                disabled={draft.terminals.length >= 16}
                onClick={() => {
                  const free = slots.find(
                    (s) =>
                      !draft.terminals.some(
                        (t) => s.edge === t.edge && s.slot === t.slot,
                      ),
                  );
                  if (!free) return;
                  const role =
                    roles.find(
                      (r) => !draft.terminals.some((t) => t.role === r),
                    ) ?? roles[0];
                  const id = Array.from(
                    { length: 17 },
                    (_, i) => "P" + (i + 1),
                  ).find((id) => !draft.terminals.some((t) => t.id === id))!;
                  patch({
                    terminals: [...draft.terminals, { id, role, ...free }],
                  });
                  pick(draft.terminals.length);
                }}
              >
                <Plus size={14} />
                Add pin
              </button>
              <details className="mt-4 rounded-lg bg-stone-50 p-3 text-[11px] leading-5">
                <summary className="cursor-pointer font-medium">
                  Part file format · v1
                </summary>
                <p>
                  Export this template, edit the JSON or import it on another
                  board. Use unique pin names and positions. Slots run from 1 to
                  5, left to right or top to bottom. The simulator uses the
                  selected behavior. It does not model electrical ratings.
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href="/commonlab-part-v1.schema.json"
                    download
                    className="text-teal-800 underline"
                  >
                    JSON Schema
                  </a>
                  <a
                    href="/signal-light.part.json"
                    download
                    className="text-teal-800 underline"
                  >
                    Example part
                  </a>
                </div>
                <pre className="max-h-40 overflow-auto">
                  {JSON.stringify(draft, null, 2)}
                </pre>
              </details>
              {(!valid.success || error) && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg bg-amber-50 p-2 text-amber-900"
                >
                  {error || (!valid.success && valid.error.issues[0].message)}
                </p>
              )}
            </div>
          </div>
          <footer className="flex flex-wrap items-center gap-2 border-t border-stone-200 px-5 py-3">
            {original && (
              <button
                type="button"
                className={icon + " text-xs"}
                onClick={() => {
                  change({
                    ...project,
                    library: project.library?.filter(
                      (d) => d.name !== original,
                    ),
                  });
                  dialog.current?.close();
                  message(
                    "Removed from the palette. Existing copies stay in the circuit.",
                  );
                }}
              >
                Remove from palette
              </button>
            )}
            <button
              type="button"
              className={btn + " ml-auto"}
              disabled={!valid.success}
              onClick={() => {
                if (valid.success) saveFile(valid.data);
              }}
            >
              <Download size={13} />
              Export
            </button>
            {original && (
              <button
                type="button"
                disabled={!valid.success || draft.name === original}
                title="Give your copy a new name"
                className={btn}
                onClick={() => save(true)}
              >
                <Copy size={13} />
                Save a copy
              </button>
            )}
            <button
              type="button"
              disabled={!valid.success}
              className="rounded-lg bg-teal-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              onClick={() => save()}
            >
              Save part
            </button>
          </footer>
        </dialog>
      )}
    </>
  );
}
