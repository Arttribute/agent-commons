"use client";
import { useCallback, useState } from "react";
import { ChevronDown, Table2, Sparkles } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  SketchBoard,
  type SketchReview,
} from "../../../commons-courses/components/code-lab/sketch-board";
import { nextId } from "../../../commons-courses/lib/code-lab/sketch";
import { useCanvasStore } from "@/stores/canvas-store";
import { insideWorkspace } from "@/lib/commons-screen";
import type { SketchDesign } from "@/lib/designs";
import { table } from "@/lib/design-starters";
import type { SheetReview } from "./design-notes";

export function SketchEditor({
  design,
  change,
  review,
}: {
  design: SketchDesign;
  change: (d: SketchDesign) => void;
  review: (r: SheetReview | null) => void;
}) {
  const { sketch } = design;
  const [view, setView] = useState<SketchReview | null>(null);
  const register = useCallback(
    (r: SketchReview | null) => {
      setView(r);
      review(
        r && {
          svg: r.svg,
          coordinateSpace: r.svg.querySelector("g") ?? undefined,
          selection: r.selection,
          selected: sketch.findIndex((e) => r.selection.has(e.id)),
          wireIndex: -1,
          focus: r.focus,
        },
      );
    },
    [sketch, review],
  );
  const count = view?.selection.size ?? 0;
  function addTable() {
    const center = view?.center ?? { x: 0, y: 0 };
    const n = sketch.filter((item) => item.text.startsWith("@table ")).length;
    const next = table(
      nextId(sketch),
      Math.round(center.x) - 100 + (n % 5) * 24,
      Math.round(center.y) - 72 + (n % 5) * 22,
      "Table " + (n + 1) + "\nPK id\nname\ncreated_at",
    );
    change({ ...design, sketch: [...sketch, next] });
  }
  function build(kind: string) {
    const prompt =
      "Turn only the selected items on this board into " +
      kind +
      ". Keep this board intact. ";
    useCanvasStore.getState().sendPrompt(prompt, "draft");
  }
  return (
    <>
      <div className="design-bar">
        <button type="button" onClick={addTable} title="Add an editable table">
          <Table2 size={15} /> Table
        </button>
        {count > 0 && <span className="text-stone-600">{count} selected</span>}
        <span className="design-wide truncate text-stone-500">
          {count
            ? "Ask your agent about this selection by text or voice."
            : "Drag to select an idea. Double-click a shape to edit its label."}
        </span>
        {!insideWorkspace() && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="ml-auto"
                disabled={!count}
                title="Select shapes or strokes to build from them"
              >
                <Sparkles size={15} /> Build from selection{" "}
                <ChevronDown size={13} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {[
                "an editable 3D model",
                "a measured CAD drawing",
                "a wired circuit and matching controller program",
                "a working assembly with a model, circuit and controller program",
                "an editable relationship diagram",
              ].map((kind, i) => (
                <DropdownMenuItem key={kind} onSelect={() => build(kind)}>
                  {
                    [
                      "3D model",
                      "CAD drawing",
                      "Circuit and program",
                      "Combined device",
                      "Entity relationship diagram",
                    ][i]
                  }
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div className="min-h-0 flex-1 relative">
        <SketchBoard
          items={sketch}
          change={(items) => change({ ...design, sketch: items })}
          paused={false}
          review={register}
        />
      </div>
    </>
  );
}
