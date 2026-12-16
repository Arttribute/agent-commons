import { useState } from "react";
import { ArrowUp, Link2Off, Plus, UnfoldVertical } from "lucide-react";
import { IconButton } from "@/components/copilot/copilot-chrome";
import {
  attach,
  descendants,
  faces,
  fitPart,
  pieces,
  removeObject,
  unpack,
  type Face,
} from "@/lib/code-lab/assembly";
import {
  maxShapes,
  newItem,
  shapes,
  type Shape,
  type Model3D,
} from "@/lib/code-lab/model";

export function Assembly({
  model,
  index,
  select,
  commit,
}: {
  model: Model3D;
  index: number;
  select: (i: number) => void;
  commit: (model: Model3D) => boolean;
}) {
  const [face, setFace] = useState<Face>("top");
  const [shape, setShape] = useState<Shape>("box");
  const part = model.items[index];
  const branch = descendants(model, index);
  const children = model.items.flatMap((p, i) =>
    p.parent === index + 1 ? [i] : [],
  );
  const count = pieces(part).length;
  function add() {
    const next = newItem(shape);
    next.parent = index + 1;
    next.position = fitPart(next, part, face);
    if (commit({ ...model, items: [...model.items, next] }))
      select(model.items.length);
  }
  return (
    <div className="model-fields">
      <div className="space-y-3">
        <div>
          <div className="flex items-center justify-between">
            <span className="font-medium">Attached to</span>
            {part.parent && (
              <div className="flex">
                <IconButton
                  label="Select parent"
                  onClick={() => select(part.parent! - 1)}
                >
                  <ArrowUp size={14} />
                </IconButton>
                <IconButton
                  label="Detach part"
                  onClick={() => commit(attach(model, index))}
                >
                  <Link2Off size={14} />
                </IconButton>
              </div>
            )}
          </div>
          <select
            className="model-field"
            aria-label="Attached to"
            value={part.parent ?? 0}
            onChange={(e) =>
              commit(attach(model, index, Number(e.target.value) || undefined))
            }
          >
            <option value={0}>Free on the workplane</option>
            {model.items.map(
              (p, i) =>
                !branch.has(i) && (
                  <option key={i} value={i + 1}>
                    {i + 1}. {p.name}
                  </option>
                ),
            )}
          </select>
          <p className="mt-1 text-[11px] leading-4 text-stone-500">
            {part.parent
              ? "Moves with " +
                model.items[part.parent - 1].name +
                ". Position is relative to that part."
              : "Choose a parent to move these pieces together."}
          </p>
        </div>
        <div className="border-t border-stone-100 pt-2">
          <label className="block font-medium">
            Mounting face
            <select
              aria-label="Mounting face"
              value={face}
              onChange={(e) => setFace(e.target.value as Face)}
              className="model-field capitalize"
            >
              {Object.keys(faces).map((f) => (
                <option key={f} value={f}>
                  {f[0].toUpperCase() + f.slice(1)}
                </option>
              ))}
            </select>
          </label>
          {part.parent && (
            <button
              className="mt-1.5 w-full rounded-lg border border-stone-200 px-2 py-2 text-xs font-medium hover:bg-stone-50"
              onClick={() => commit(attach(model, index, part.parent, face))}
            >
              Fit to parent’s {face}
            </button>
          )}
        </div>
        <div className="border-t border-stone-100 pt-2">
          <label className="block font-medium">
            New piece
            <select
              aria-label="New piece"
              value={shape}
              className="model-field"
              onChange={(e) => setShape(e.target.value as Shape)}
            >
              {Object.entries(shapes).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={model.items.length >= maxShapes}
            className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg bg-slate-950 px-2 py-2 font-medium text-white"
            onClick={add}
          >
            <Plus size={13} />
            Attach to {face}
          </button>
        </div>
      </div>
      <div>
        {count > 0 && (
          <button
            onClick={() => commit(unpack(model, index))}
            className="mb-3 flex w-full items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-2.5 font-medium text-teal-900"
          >
            <UnfoldVertical size={14} />
            Edit {count} individual pieces
          </button>
        )}
        <p className="mb-1 font-medium text-stone-800">
          Child parts · {children.length}
        </p>
        {children.length > 0 && (
          <button
            className="mb-1 text-[11px] font-medium text-teal-800 underline"
            onClick={() => {
              if (commit(removeObject(model, index))) select(-1);
            }}
          >
            Remove parent and keep pieces
          </button>
        )}
        {children.length ? (
          <div className="max-h-52 overflow-y-auto">
            {children.map((i) => (
              <button
                key={i}
                className="flex w-full items-center gap-2 rounded-lg px-1 py-2 text-left hover:bg-stone-100"
                onClick={() => select(i)}
              >
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-black/10"
                  style={{ background: model.items[i].color }}
                />
                <span className="truncate">{model.items[i].name}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[11px] leading-4 text-stone-500">
            Attach a new piece to this part, then select it to adjust its size
            or position.
          </p>
        )}
      </div>
    </div>
  );
}
