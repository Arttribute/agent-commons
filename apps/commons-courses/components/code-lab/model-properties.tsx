import { useState } from "react";
import { ArrowDownToLine, Copy, MessageCircle, Trash2, X } from "lucide-react";
import { IconButton } from "../copilot/copilot-chrome";
import {
  axes,
  bind,
  effects,
  palettes,
  pivotOf,
  assemblies,
  shapes,
  signals,
  sourceIndex,
  signalLevel,
  type Shape,
  type ModelItem,
  type Motion,
  type Triple,
} from "../../lib/code-lab/model";
import { parts, pinName, type Project } from "../../lib/code-lab/project";
import type { Tool } from "./model-scene";

function Measure({
  value,
  label,
  change,
  min,
  max,
}: {
  value: number;
  label: string;
  change: (n: number) => void;
  min: number;
  max: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex min-w-0 items-center gap-1 rounded-md border border-stone-200 px-1.5 py-1 text-[11px] text-stone-500 focus-within:border-teal-600">
      {label === "Wall thickness" ? "Wall (mm)" : label.slice(-1)}
      <input
        className="min-w-0 flex-1 text-right text-xs text-stone-950 outline-none"
        aria-label={label}
        type="number"
        step="any"
        min={min}
        max={max}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.currentTarget.value = String(value);
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => {
          const n = e.target.valueAsNumber;
          if (Number.isFinite(n) && n !== value)
            change(Math.max(min, Math.min(max, Math.round(n * 100) / 100)));
          setDraft(null);
        }}
      />
    </label>
  );
}

export function Properties({
  part,
  mount,
  assembly,
  project,
  values,
  edit,
  duplicate,
  remove,
  drop,
  close,
  ask,
  tool,
}: {
  part: ModelItem;
  mount?: { offset?: ModelItem["position"] };
  assembly: React.ReactNode;
  project: Project;
  values: number[];
  edit: (patch: Partial<ModelItem>) => void;
  duplicate?: () => void;
  remove: () => void;
  drop: () => void;
  close: () => void;
  ask?: () => void;
  tool: Tool;
}) {
  const [tab, setTab] = useState("Shape");
  const { components, board } = project;
  const motion = part.motion;
  const pivot = pivotOf(part);
  const demo = project.board === "model";
  const source = motion ? sourceIndex(components, motion) : -1;
  const updateMotion = (patch: Partial<Motion>) =>
    motion && edit({ motion: { ...motion, ...patch } });
  const fields = [
    ["position", "Position", "mm", "translate", -500, 500],
    ["size", "Size", "mm", "scale", 0.01, 500],
    ["rotation", "Rotation", "°", "rotate", -360, 360],
  ] as const;
  return (
    <aside
      aria-label="Shape properties"
      className="model-properties bg-white p-3 text-xs"
    >
      <div className="mb-2 flex items-center gap-0.5">
        <input
          key={part.name}
          className="mr-auto min-w-0 flex-1 rounded-lg px-1 py-1.5 text-sm font-semibold hover:bg-stone-100"
          aria-label="Shape name"
          maxLength={45}
          defaultValue={part.name}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== part.name) edit({ name });
            else e.target.value = part.name;
          }}
        />
        {ask && (
          <IconButton label="Ask about this shape" onClick={ask}>
            <MessageCircle size={15} />
          </IconButton>
        )}
        <IconButton label="Close properties" onClick={close}>
          <X size={15} />
        </IconButton>
      </div>
      <div className="mb-3 flex gap-0.5 rounded-lg bg-stone-100 p-1">
        {["Shape", "Assembly", "Motion"].map((t) => (
          <button
            key={t}
            className={
              "flex-1 rounded-md px-1 py-1.5 font-medium " +
              (t === tab
                ? "bg-white text-slate-950 shadow-xs"
                : "text-stone-600 hover:bg-white/60")
            }
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Assembly" ? (
        <>
          {mount && (
            <Mount
              part={part}
              offset={mount.offset}
              edit={edit}
              project={project}
            />
          )}
          {assembly}
        </>
      ) : tab === "Shape" ? (
        <div className="model-fields">
          <div className="space-y-3">
            {!part.opened && (
              <select
                aria-label="Shape type"
                className="model-field"
                value={part.shape}
                onChange={(e) =>
                  edit({
                    shape: e.target.value as Shape,
                    bevel: undefined,
                    wallMm: undefined,
                    outline: undefined,
                  })
                }
              >
                {Object.entries(shapes).map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {palettes.map((color) => (
                <button
                  key={color}
                  title={color}
                  aria-label={"Paint " + color}
                  aria-pressed={part.color === color}
                  onClick={() => edit({ color })}
                  className={
                    "h-4 w-4 rounded-full border border-black/10 " +
                    (part.color === color
                      ? "ring-1 ring-stone-500 ring-offset-2"
                      : "")
                  }
                  style={{ backgroundColor: color }}
                />
              ))}
              <input
                type="color"
                title="Custom color"
                aria-label="Custom color"
                className="h-5 w-6 cursor-pointer"
                value={part.color}
                onChange={(e) => edit({ color: e.target.value })}
              />
            </div>
            {!part.detail &&
              (part.shape === "tube" || part.shape === "dome") &&
              part.size[0] === part.size[2] &&
              (part.shape === "tube" || part.size[1] === part.size[0] / 2) &&
              part.size[0] >= 0.04 && (
                <div className="space-y-1.5 text-[11px]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={part.wallMm !== undefined}
                      onChange={(e) =>
                        edit({
                          wallMm: e.target.checked
                            ? Math.max(
                                0.01,
                                Math.min(
                                  1.8,
                                  Math.round(part.size[0] * 15) / 100,
                                ),
                              )
                            : undefined,
                        })
                      }
                    />
                    {part.shape === "dome"
                      ? "Hollow dome"
                      : "Fixed wall thickness"}
                  </label>
                  {part.wallMm !== undefined ? (
                    <>
                      <Measure
                        label="Wall thickness"
                        value={part.wallMm}
                        min={0.01}
                        max={Math.floor((part.size[0] / 2 - 0.001) * 100) / 100}
                        change={(wallMm) => edit({ wallMm })}
                      />
                      <p>
                        Inside diameter{" "}
                        {+(part.size[0] - part.wallMm * 2).toFixed(3)} mm ·
                        linked diameters
                      </p>
                    </>
                  ) : (
                    <p>
                      {part.shape === "dome"
                        ? "Solid hemisphere"
                        : "Wall scales with diameter · " +
                          +(part.size[0] * 0.15).toFixed(3) +
                          " mm"}
                    </p>
                  )}
                </div>
              )}
            {!assemblies.includes(part.shape) && (
              <details className="text-[11px]">
                <summary className="cursor-pointer font-medium">
                  Surface finish
                </summary>
                <label className="mt-2 flex items-center gap-2">
                  Metallic
                  <input
                    className="min-w-0 flex-1 accent-teal-700"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={part.metal ?? 0.08}
                    onChange={(e) => edit({ metal: e.target.valueAsNumber })}
                  />
                </label>
                {part.shape === "round" && (
                  <label className="mt-2 flex items-center gap-2">
                    Corner radius
                    <input
                      className="min-w-0 flex-1 accent-teal-700"
                      type="range"
                      min="0"
                      max={Math.min(...part.size) / 2}
                      step="0.01"
                      value={part.bevel ?? Math.min(...part.size) * 0.22}
                      onChange={(e) => edit({ bevel: e.target.valueAsNumber })}
                    />
                  </label>
                )}
                <label className="mt-2 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!part.luminous}
                    onChange={(e) => edit({ luminous: e.target.checked })}
                  />
                  Glow continuously
                </label>
              </details>
            )}
            {fields.map(([key, label, unit, mode, min, max]) => (
              <div key={key}>
                <h4
                  className={
                    "mb-1 font-medium " +
                    (mode === tool ? "text-teal-800" : "text-stone-600")
                  }
                >
                  {label}{" "}
                  <small className="text-[10px] font-normal">{unit}</small>
                </h4>
                <div className="grid grid-cols-3 gap-1">
                  {axes.map((axis, i) => (
                    <Measure
                      key={axis}
                      label={label + " " + axis.toUpperCase()}
                      value={part[key][i]}
                      min={min}
                      max={max}
                      change={(n) => {
                        const v: Triple = [...part[key]];
                        v[i] = n;
                        edit({ [key]: v });
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-1 border-y border-stone-100 py-1.5">
              <button
                className="mr-auto flex items-center gap-1 text-xs font-medium"
                onClick={drop}
                title="Rest this shape on the workplane"
              >
                <ArrowDownToLine size={14} />
                Drop to bed
              </button>
              {duplicate && (
                <IconButton label="Duplicate shape" onClick={duplicate}>
                  <Copy size={14} />
                </IconButton>
              )}
              <IconButton label="Delete shape" onClick={remove}>
                <Trash2 size={14} />
              </IconButton>
            </div>
            <p className="text-[11px] text-stone-500">
              {part.opened ? "Assembly" : shapes[part.shape]} · Y is up
              {part.parent ? " · Relative to part " + part.parent : ""}
            </p>
            <button
              className="w-full rounded-lg border border-stone-200 py-2 font-medium hover:bg-stone-50"
              onClick={() => setTab("Assembly")}
            >
              Edit or attach parts
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {demo && (
            <div className="space-y-2">
              <label className="block font-medium">
                Linked control
                <select
                  className="model-field"
                  aria-label="Linked control"
                  value={part.hinge?.id ?? 0}
                  onChange={(e) =>
                    edit({
                      motion: undefined,
                      hinge: Number(e.target.value)
                        ? {
                            axis: "x",
                            ...part.hinge,
                            id: Number(e.target.value),
                          }
                        : undefined,
                    })
                  }
                >
                  <option value={0}>None</option>
                  {Array.from({ length: 20 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      Channel {i + 1}
                    </option>
                  ))}
                </select>
              </label>
              {part.hinge && (
                <>
                  <input
                    className="model-field"
                    aria-label="Control name"
                    placeholder={part.name}
                    defaultValue={part.hinge.label}
                    maxLength={26}
                    onBlur={(e) =>
                      edit({
                        hinge: {
                          ...part.hinge!,
                          label: e.target.value.trim() || undefined,
                        },
                      })
                    }
                  />
                  <div className="flex gap-1">
                    <select
                      className="model-field"
                      aria-label="Movement"
                      value={part.hinge.effect ?? "turn"}
                      onChange={(e) =>
                        edit({
                          hinge: {
                            ...part.hinge!,
                            effect: e.target.value as "turn" | "spin" | "slide",
                          },
                        })
                      }
                    >
                      <option value="turn">Turn</option>
                      <option value="spin">Spin</option>
                      <option value="slide">Slide</option>
                    </select>
                    <select
                      className="model-field"
                      aria-label="Axis"
                      value={part.hinge.axis}
                      onChange={(e) =>
                        edit({
                          hinge: {
                            ...part.hinge!,
                            axis: e.target.value as "x" | "y" | "z",
                          },
                        })
                      }
                    >
                      {axes.map((axis) => (
                        <option key={axis} value={axis}>
                          {axis.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(["limit", "gain"] as const).map((k) => (
                      <label key={k}>
                        {k === "gain" ? "Gain" : "Limit"}
                        <input
                          type="number"
                          step="any"
                          className="model-field"
                          key={part.hinge?.[k]}
                          defaultValue={
                            part.hinge?.[k] ?? (k === "gain" ? 1 : 90)
                          }
                          onBlur={(e) => {
                            const n = e.currentTarget.valueAsNumber;
                            if (!Number.isFinite(n)) return;
                            edit({
                              hinge: {
                                ...part.hinge!,
                                [k]:
                                  k === "gain"
                                    ? Math.max(-5, Math.min(5, n))
                                    : Math.max(1, Math.min(180, Math.round(n))),
                              },
                            });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                  <h4>Pivot from centre · mm</h4>
                  <div className="grid grid-cols-3 gap-1">
                    {axes.map((axis, i) => (
                      <Measure
                        key={axis}
                        label={"Pivot " + axis.toUpperCase()}
                        value={pivot[i]}
                        min={-500}
                        max={500}
                        change={(n) => {
                          const v: Triple = [...pivot];
                          v[i] = n;
                          edit({ pivot: v });
                        }}
                      />
                    ))}
                  </div>
                  <p>
                    Parts sharing this channel move together. Use a negative
                    gain to reverse one. The first part sets the range.
                  </p>
                </>
              )}
              <details>
                <summary>Flight properties</summary>
                <label>
                  Part mass · g
                  <input
                    className="model-field"
                    type="number"
                    placeholder="Estimate"
                    defaultValue={part.massG}
                    min={0.01}
                    max={1e5}
                    onBlur={(e) => {
                      const n = e.target.valueAsNumber;
                      edit({ massG: n > 0 && n <= 1e5 ? n : undefined });
                    }}
                  />
                </label>
                <select
                  className="model-field"
                  aria-label="Flight role"
                  value={part.flightRole ?? ""}
                  onChange={(e) =>
                    edit({
                      flightRole: (e.target.value ||
                        undefined) as ModelItem["flightRole"],
                    })
                  }
                >
                  <option value="">Structure</option>
                  {["wing", "tail", "fin", "propeller", "remote"].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </details>
            </div>
          )}
          <label className="block font-medium">
            Motion
            <select
              aria-label="Motion"
              className="model-field"
              value={motion?.effect ?? ""}
              onChange={(e) => {
                const effect = e.target.value as Motion["effect"] | "";
                if (!effect) return edit({ motion: undefined });
                const kind =
                  effect === "spin"
                    ? "motor"
                    : effect === "glow"
                      ? "led"
                      : effect === "slide"
                        ? "dial"
                        : "servo";
                const first = signals.find((s) =>
                  components.some((p) => p.kind === s),
                );
                const signal =
                  demo || components.some((p) => p.kind === kind)
                    ? kind
                    : (first ?? kind);
                edit({
                  hinge: undefined,
                  motion: motion
                    ? { ...motion, effect }
                    : bind(
                        signal,
                        effect,
                        effect === "slide" ? "y" : "x",
                        false,
                      ),
                });
              }}
            >
              <option value="">None</option>
              {Object.entries(effects).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {motion && (
            <>
              {!demo && (
                <label className="block font-medium">
                  Circuit signal
                  <select
                    className="model-field"
                    aria-label="Circuit signal"
                    value={source}
                    onChange={(e) => {
                      const i = Number(e.target.value);
                      const signal = components[i].kind as Motion["signal"];
                      updateMotion({
                        signal,
                        channel: components
                          .slice(0, i)
                          .filter((c) => c.kind === signal).length,
                      });
                    }}
                  >
                    {source === -1 && (
                      <option value={-1} disabled>
                        Choose a signal
                      </option>
                    )}
                    {components.map(
                      (c, i) =>
                        signals.some((s) => s === c.kind) && (
                          <option key={i} value={i}>
                            {parts[c.kind].name} {i + 1}
                            {c.pins[0] != null
                              ? " · " + pinName(board, c.pins[0])
                              : ""}
                          </option>
                        ),
                    )}
                  </select>
                </label>
              )}
              {motion.effect !== "glow" && (
                <div className="flex items-center gap-2">
                  <span className="font-medium">Axis</span>
                  {axes.map((axis) => (
                    <button
                      key={axis}
                      aria-label={"Motion axis " + axis.toUpperCase()}
                      aria-pressed={motion.axis === axis}
                      className={
                        "rounded-md px-2 py-1 font-medium uppercase " +
                        (motion.axis === axis
                          ? "bg-stone-900 text-white"
                          : "bg-stone-100")
                      }
                      onClick={() => updateMotion({ axis })}
                    >
                      {axis}
                    </button>
                  ))}
                  <label className="flex items-center gap-1 text-[11px]">
                    <input
                      type="checkbox"
                      checked={motion.reverse}
                      onChange={(e) =>
                        updateMotion({ reverse: e.target.checked })
                      }
                    />
                    Reverse
                  </label>
                </div>
              )}
              {motion.effect === "spin" && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!motion.drive}
                    onChange={(e) => updateMotion({ drive: e.target.checked })}
                  />
                  Drive on the ground in Real scale
                </label>
              )}
              {(motion.effect === "spin" || motion.effect === "swing") && (
                <div className="space-y-1.5">
                  <h4 className="font-medium">Pivot from center · mm</h4>
                  <div className="grid grid-cols-3 gap-1">
                    {axes.map((axis, i) => (
                      <Measure
                        key={axis}
                        label={"Pivot " + axis.toUpperCase()}
                        value={pivot[i]}
                        min={-500}
                        max={500}
                        change={(n) => {
                          const v: Triple = [...pivot];
                          v[i] = n;
                          edit({ pivot: v });
                        }}
                      />
                    ))}
                  </div>
                  <button
                    className="text-[11px] text-teal-800 underline"
                    onClick={() => edit({ pivot: [0, 0, 0] })}
                  >
                    Center pivot
                  </button>
                </div>
              )}
              <p className="text-[11px] leading-4 text-stone-500">
                {demo
                  ? "Preview uses a sample signal. Load the model into a circuit to drive it from code."
                  : source < 0
                    ? "Add a " +
                      parts[motion.signal].name +
                      " in Circuit or choose a different signal."
                    : parts[motion.signal].name +
                      " · " +
                      Math.round(
                        signalLevel(components, values, motion) * 100,
                      ) +
                      "% signal"}
              </p>
            </>
          )}
        </div>
      )}
    </aside>
  );
}

function Mount({
  part,
  project,
  offset,
  edit,
}: {
  part: ModelItem;
  project: Project;
  offset?: ModelItem["position"];
  edit: (patch: Partial<ModelItem>) => void;
}) {
  const contacts = part.contacts ?? [];
  const used = new Set(
    project.model?.items.flatMap((p) => p.contacts?.map((c) => c.id) ?? []),
  );
  const free = [
    ...new Set(project.wires?.flatMap((w) => [w.from, w.to])),
  ].filter((id) => !used.has(id));
  return (
    <div className="space-y-2 mb-3 border-b pb-3">
      <label className="block font-medium">
        Layer
        <select
          aria-label="Part layer"
          className="model-field"
          value={part.layer ?? "frame"}
          onChange={(e) =>
            edit({ layer: e.target.value as ModelItem["layer"] })
          }
        >
          <option value="frame">Frame</option>
          <option value="cover">Removable cover</option>
          <option value="equipment">Electronics</option>
          <option value="fixture">Fixture</option>
        </select>
      </label>
      {!!project.wires?.length && (
        <details>
          <summary className="cursor-pointer font-medium">
            Wiring points ({contacts.length})
          </summary>
          {contacts.map(({ id, offset: v }) => (
            <div key={id} className="flex items-center gap-1 text-[11px]">
              <span>
                {id} · {v.join(", ")}
              </span>
              <button
                aria-label={"Unmap " + id}
                className="ml-auto p-1"
                onClick={() =>
                  edit({ contacts: contacts.filter((t) => t.id !== id) })
                }
              >
                <X size={13} />
              </button>
            </div>
          ))}
          {free.length && contacts.length < 40 ? (
            <>
              <p className="py-2">
                Pick a point on the part, then assign a wire end.{" "}
                {offset
                  ? offset.join(", ") + " mm"
                  : "Uses the centre until you pick."}
              </p>
              <select
                className="model-field"
                aria-label="Map wire end"
                value=""
                onChange={(e) =>
                  edit({
                    contacts: [
                      ...contacts,
                      { id: e.target.value, offset: offset ?? [0, 0, 0] },
                    ],
                    layer: part.layer ?? "equipment",
                  })
                }
              >
                <option value="" disabled>
                  Choose terminal
                </option>
                {free.map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </>
          ) : (
            <p className="py-1">Unmap a terminal to move it.</p>
          )}
        </details>
      )}
    </div>
  );
}
