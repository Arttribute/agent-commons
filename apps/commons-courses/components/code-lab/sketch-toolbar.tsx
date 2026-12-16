import {
  MousePointer2,
  Hand,
  Square,
  Diamond,
  Circle,
  MoveUpRight,
  Minus,
  PenLine,
  Type,
  StickyNote,
  Eraser,
  Palette,
  Trash2,
  Copy,
  BringToFront,
  SendToBack,
  MessageCircle,
  Download,
  Upload,
  FileImage,
  FileJson,
  Grid2X2,
  Magnet,
  ChevronDown,
  SquarePen,
  type LucideIcon,
} from "lucide-react";
import { MenuItem, Popover } from "@/components/ui/popover";
import type { Element as Item, SketchKind } from "@/lib/code-lab/sketch";

export type Tool = SketchKind | "select" | "pan" | "erase";
export type Style = Pick<
  Item,
  "stroke" | "fill" | "width" | "rough" | "dashed" | "font"
>;
export const tools: [Tool, string, LucideIcon, string][] = [
  ["select", "Select", MousePointer2, "V"],
  ["pan", "Pan", Hand, "H"],
  ["box", "Rectangle", Square, "R"],
  ["diamond", "Diamond", Diamond, "D"],
  ["ellipse", "Ellipse", Circle, "O"],
  ["arrow", "Arrow", MoveUpRight, "A"],
  ["line", "Line", Minus, "L"],
  ["pen", "Pencil", PenLine, "P"],
  ["text", "Text", Type, "T"],
  ["note", "Sticky note", StickyNote, "N"],
  ["erase", "Eraser", Eraser, "E"],
];
const inks = [
  "#243344",
  "#0d8577",
  "#2660ce",
  "#8054c4",
  "#d8453d",
  "#d7720b",
  "#ffffff",
];
const fills = [
  "none",
  "#bdf2e5",
  "#d8e8ff",
  "#ece2ff",
  "#ffd8d4",
  "#fff1a8",
  "#ffffff",
];

export function SketchToolbar({
  tool,
  choose,
  style,
  paint,
  count,
  canLabel,
  selected,
  ask,
  duplicate,
  remove,
  reorder,
  label,
  grid,
  snap,
  toggleGrid,
  toggleSnap,
  save,
  load,
}: {
  tool: Tool;
  choose: (tool: Tool) => void;
  style: Style;
  paint: (patch: Partial<Style>) => void;
  count: number;
  canLabel: boolean;
  selected: number;
  ask?: (text: string) => void;
  duplicate: () => void;
  remove: () => void;
  reorder: (front: boolean) => void;
  label: () => void;
  grid: boolean;
  snap: boolean;
  toggleGrid: () => void;
  toggleSnap: () => void;
  save: (format: "svg" | "png" | "sketch") => void;
  load: () => void;
}) {
  return (
    <>
      <div className="sketch-strip" aria-label="Sketch tools" role="toolbar">
        <div className="sketch-palette">
          {tools.map(([id, title, Icon, key]) => (
            <button
              key={id}
              className="sketch-btn"
              title={title + " (" + key + ")"}
              aria-label={title}
              aria-pressed={tool === id}
              onClick={() => choose(id)}
            >
              <Icon size={17} />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Popover
            align="end"
            className="w-56 p-3 text-xs"
            trigger={({ toggle }) => (
              <button
                aria-label="Drawing style"
                title="Drawing style"
                className="sketch-btn"
                onClick={toggle}
              >
                <Palette size={18} color={style.stroke} />
              </button>
            )}
          >
            {(["stroke", "fill"] as const).map((key, i) => (
              <div key={key} className="mb-3">
                <label className="mb-1 flex items-center justify-between font-medium">
                  {i ? "Fill" : "Stroke and text"}
                  <input
                    type="color"
                    aria-label={"Custom " + key}
                    className="h-5 w-6 cursor-pointer"
                    value={style[key] === "none" ? "#ffffff" : style[key]}
                    onChange={(e) => paint({ [key]: e.target.value })}
                  />
                </label>
                <div className="flex justify-between">
                  {(i ? fills : inks).map((color) => (
                    <button
                      key={color}
                      aria-label={key + " " + color}
                      aria-pressed={style[key] === color}
                      className="grid h-5 w-5 place-items-center rounded-full border border-black/15 aria-pressed:ring-2 aria-pressed:ring-teal-600 aria-pressed:ring-offset-1"
                      style={{ backgroundColor: color }}
                      onClick={() => paint({ [key]: color })}
                    >
                      {color === "none" ? "∕" : ""}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="mb-3 grid grid-cols-2 gap-3">
              <label>
                Line width
                <select
                  className="mt-1 w-full rounded-md border p-1.5"
                  value={style.width}
                  onChange={(e) => paint({ width: Number(e.target.value) })}
                >
                  {[1, 2, 4, 6].map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              </label>
              <label>
                Text size
                <select
                  className="mt-1 w-full rounded-md border p-1.5"
                  value={style.font}
                  onChange={(e) => paint({ font: Number(e.target.value) })}
                >
                  {[12, 14, 16, 18, 22, 28, 36, 48].map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="mb-2 flex items-center gap-2">
              <input
                type="checkbox"
                checked={style.rough}
                onChange={(e) => paint({ rough: e.target.checked })}
              />
              Hand-drawn lines
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={style.dashed}
                onChange={(e) => paint({ dashed: e.target.checked })}
              />
              Dashed lines
            </label>
          </Popover>
          <Popover
            align="end"
            className="w-56 p-1"
            trigger={({ toggle }) => (
              <button
                aria-label="Sketch options"
                title="Sketch options"
                onClick={toggle}
                className="sketch-btn"
              >
                <ChevronDown size={16} />
              </button>
            )}
          >
            {({ close }) => (
              <>
                <MenuItem icon={Grid2X2} active={grid} onClick={toggleGrid}>
                  {grid ? "Hide dots" : "Show dots"}
                </MenuItem>
                <MenuItem icon={Magnet} active={snap} onClick={toggleSnap}>
                  Snap to grid
                </MenuItem>
                <hr className="my-1 border-stone-100" />
                <MenuItem
                  icon={Upload}
                  onClick={() => {
                    close();
                    load();
                  }}
                >
                  Open sketch
                </MenuItem>
                <MenuItem
                  icon={FileJson}
                  onClick={() => {
                    close();
                    save("sketch");
                  }}
                >
                  Editable sketch · JSON
                </MenuItem>
                {count > 0 && (
                  <>
                    <MenuItem
                      icon={Download}
                      onClick={() => {
                        close();
                        save("svg");
                      }}
                    >
                      Vector · SVG
                    </MenuItem>
                    <MenuItem
                      icon={FileImage}
                      onClick={() => {
                        close();
                        save("png");
                      }}
                    >
                      Image · PNG
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Popover>
        </div>
      </div>
      {selected > 0 && (
        <div
          className="sketch-actions"
          role="toolbar"
          aria-label="Selection actions"
        >
          {canLabel && (
            <button
              className="sketch-btn"
              title="Edit text"
              aria-label="Edit text"
              onClick={label}
            >
              <SquarePen size={16} />
            </button>
          )}
          <button
            className="sketch-btn"
            title="Duplicate"
            aria-label="Duplicate selection"
            onClick={duplicate}
          >
            <Copy size={16} />
          </button>
          <button
            className="sketch-btn"
            title="Send to back"
            aria-label="Send to back"
            onClick={() => reorder(false)}
          >
            <SendToBack size={16} />
          </button>
          <button
            className="sketch-btn"
            title="Bring to front"
            aria-label="Bring to front"
            onClick={() => reorder(true)}
          >
            <BringToFront size={16} />
          </button>
          {ask && (
            <button
              className="sketch-btn"
              title="Ask about selection"
              aria-label="Ask about selection"
              onClick={() => ask("Selected sketch")}
            >
              <MessageCircle size={16} />
            </button>
          )}
          <button
            className="sketch-btn text-red-700"
            title="Delete"
            aria-label="Delete selection"
            onClick={remove}
          >
            <Trash2 size={16} />
          </button>
        </div>
      )}
    </>
  );
}
