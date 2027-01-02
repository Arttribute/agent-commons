import { memo } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import {
  bounds,
  isLink,
  resolved,
  type Element as Item,
  type Sketch,
} from "../../lib/code-lab/sketch";

const fmt = (n: number) => Math.round(n * 10) / 10;
function lines(text: string, width: number, font: number) {
  const length = Math.max(1, Math.floor(width / (font * 0.57)));
  return text.split("\n").flatMap((line) => {
    const output: string[] = [];
    let chunk = "";
    for (const word of line.split(/\s+/)) {
      if (chunk && chunk.length + word.length + 1 > length) {
        output.push(chunk);
        chunk = "";
      }
      let rest = word;
      while (rest.length > length) {
        output.push(rest.slice(0, length));
        rest = rest.slice(length);
      }
      chunk += (chunk ? " " : "") + rest;
    }
    output.push(chunk);
    return output;
  });
}
function path(e: Item, pass: number) {
  const { w, h } = e;
  if (e.kind === "pen")
    return e
      .points!.map(([x, y], i) => (i ? "L" : "M") + x + " " + y)
      .join(" ");
  let seed =
    e.id.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), pass + 1) >>> 0;
  const vary = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return e.rough
      ? (seed / 4294967296 - 0.5) * Math.min(6, Math.hypot(w, h) * 0.06)
      : 0;
  };
  if (e.kind === "ellipse") {
    const a = w / 2,
      b = h / 2,
      j = vary(),
      k = vary();
    return `M${a} 0 C${a * 1.552 + j} ${k} ${w} ${b * 0.448} ${w} ${b} S${a * 1.552} ${h + j} ${a} ${h} S${k} ${b * 1.552} 0 ${b} S${a * 0.448} ${j} ${a} 0Z`;
  }
  const points = isLink(e)
    ? [
        [0, 0],
        [w, h],
      ]
    : e.kind === "diamond"
      ? [
          [w / 2, 0],
          [w, h / 2],
          [w / 2, h],
          [0, h / 2],
          [w / 2, 0],
        ]
      : [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
          [0, 0],
        ];
  return points
    .map(([x, y], i) => {
      if (!i) return "M" + x + " " + y;
      const [a, b] = points[i - 1];
      return (
        "Q" +
        fmt((x + a) / 2 + vary()) +
        " " +
        fmt((y + b) / 2 + vary()) +
        " " +
        x +
        " " +
        y
      );
    })
    .join(" ");
}

export function SketchItem({
  item: e,
  interactive = false,
  erasePadding,
  fading,
}: {
  item: Item;
  interactive?: boolean;
  erasePadding?: number;
  fading?: boolean;
}) {
  const link = isLink(e),
    text = e.kind === "text",
    note = e.kind === "note";
  const d = path(e, 0);
  const { w, h } = e;
  if (e.kind === "box" && e.text.startsWith("@table ")) {
    const [title, ...fields] = e.text.slice(7).split("\n");
    const row = h / (fields.length + 1);
    const font = Math.min(
      e.font,
      row * 0.56,
      w /
        (Math.max(8, ...[title, ...fields].map((s) => s.length)) * 0.64 + 1.6),
    );
    return (
      <g
        transform={`translate(${e.x} ${e.y})`}
        data-id={interactive ? e.id : undefined}
        opacity={fading ? 0.15 : undefined}
      >
        <rect
          width={w}
          height={h}
          fill={e.fill === "none" ? "white" : e.fill}
          stroke={e.stroke}
          strokeWidth={e.width}
          rx={Math.min(8, h * 0.12)}
        />
        <rect
          width={w}
          height={row}
          fill={e.stroke}
          rx={Math.min(6, row * 0.14)}
        />
        <text
          x={font * 0.75}
          y={row * 0.5 + font * 0.34}
          fontWeight="bold"
          fontSize={font}
          fill="white"
        >
          {title}
        </text>
        {fields.map((field, i) => (
          <g key={i}>
            {!!i && (
              <path
                d={`M0 ${row * (i + 1)}H${w}`}
                stroke={e.stroke}
                opacity={0.2}
              />
            )}
            <text
              x={font * 0.75}
              y={row * (i + 1.5) + font * 0.34}
              fontSize={font}
              fontFamily="monospace"
              fontWeight={/^(PK|FK) /.test(field) ? 600 : 400}
              fill={e.stroke}
            >
              {field}
            </text>
          </g>
        ))}
      </g>
    );
  }
  const left = text || note;
  const inset = note ? 12 : text ? 2 : 8;
  const size = e.font;
  const wrap = link
    ? Math.max(90, Math.min(280, Math.hypot(w, h)))
    : Math.max(12, w - inset * 2) * (e.kind === "diamond" ? 0.68 : 1);
  const rows = lines(e.text, wrap, size);
  const step = size * 1.25;
  const labelWidth =
    Math.min(wrap, Math.max(...rows.map((row) => row.length)) * size * 0.59) +
    12;
  const ink = {
    stroke: e.stroke,
    strokeWidth: e.width,
    strokeDasharray: e.dashed ? "7 6" : undefined,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  return (
    <g
      transform={`translate(${e.x} ${e.y})`}
      data-id={interactive ? e.id : undefined}
      opacity={fading ? 0.15 : undefined}
    >
      {/* Selection uses a generous box. Erasing follows actual ink and fills. */}
      {interactive &&
        (link || e.kind === "pen" || (erasePadding && !text && !note) ? (
          <path
            d={d}
            stroke="transparent"
            strokeWidth={
              erasePadding ? e.width + 2 * erasePadding : Math.max(e.width, 16)
            }
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            pointerEvents="stroke"
          />
        ) : (
          <rect width={w} height={h} fill="transparent" pointerEvents="all" />
        ))}
      {note && (
        <rect
          x={2}
          y={4}
          width={w}
          height={h}
          fill="#152537"
          opacity=".08"
          rx={3}
        />
      )}
      {!text && (
        <path
          d={d}
          {...ink}
          stroke={note ? "none" : e.stroke}
          fill={
            note && e.fill === "none"
              ? "#fff1a8"
              : link || e.kind === "pen"
                ? "none"
                : e.fill
          }
        />
      )}
      {!text && !note && e.rough && e.kind !== "pen" && (
        <path
          d={path(e, 1)}
          {...ink}
          opacity=".65"
          strokeWidth={e.width * 0.66}
          fill="none"
        />
      )}
      {e.kind === "arrow" && (
        <path
          transform={`translate(${w} ${h}) rotate(${(Math.atan2(h, w) * 180) / Math.PI})`}
          d="M-12 -5 L0 0 L-12 5"
          {...ink}
          strokeDasharray="none"
          fill="none"
        />
      )}
      {e.text && (
        <>
          {link && (
            <rect
              x={w / 2 - labelWidth / 2}
              y={h / 2 - (rows.length * step) / 2 - 2}
              width={labelWidth}
              height={rows.length * step + 4}
              rx={4}
              fill="#ffffff"
            />
          )}
          <text
            fontFamily={
              e.rough
                ? "Chalkboard SE, Segoe Print, Comic Sans MS, sans-serif"
                : "Arial, sans-serif"
            }
            fontSize={size}
            textAnchor={left ? "start" : "middle"}
            fill={e.stroke}
            pointerEvents={erasePadding ? "visiblePainted" : "none"}
          >
            {rows.map((row, i) => (
              <tspan
                key={i}
                x={left ? inset : w / 2}
                y={
                  (left ? inset : h / 2 - (rows.length * step) / 2) +
                  size +
                  i * step
                }
              >
                {row}
              </tspan>
            ))}
          </text>
        </>
      )}
    </g>
  );
}
const BoardItem = memo(SketchItem);

export function SketchArtwork({
  items,
  interactive = false,
  erasePadding,
  erasing,
}: {
  items: Sketch;
  interactive?: boolean;
  erasePadding?: number;
  erasing?: ReadonlySet<string>;
}) {
  return (
    <>
      {items.map((item) => (
        <BoardItem
          key={item.id}
          item={resolved(item, items)}
          interactive={interactive}
          erasePadding={erasePadding}
          fading={erasing?.has(item.id)}
        />
      ))}
    </>
  );
}
export function SketchPreview({ items }: { items: Sketch }) {
  const box = bounds(items);
  if (!box) return null;

  return (
    <svg
      className="w-full max-h-60 rounded-md border border-stone-200 bg-white"
      role="img"
      aria-label="Sketch preview"
      viewBox={`${box.x - 24} ${box.y - 24} ${box.w + 48} ${box.h + 48}`}
    >
      <SketchArtwork items={items} />
    </svg>
  );
}
export async function sketchFile(
  items: Sketch,
  format: "svg" | "png" | "sketch",
  limit = 4096,
  transparent = false,
) {
  const box = bounds(items);

  let file: Blob;
  if (format === "sketch") {
    file = new Blob([JSON.stringify({ sketch: items })], {
      type: "application/json",
    });
  } else {
    if (!box) throw Error("Draw something to export first.");
    // A storyboard can request a still from a React effect. Leave that
    // render before mounting the detached SVG for rasterization.
    await Promise.resolve();
    const container = document.createElement("div");
    const root = createRoot(container);
    const w = box.w + 64,
      h = box.h + 64;
    const scale = Math.min(3, limit / Math.max(w, h));
    flushSync(() =>
      root.render(
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width={Math.ceil(w * scale)}
          height={Math.ceil(h * scale)}
          viewBox={`${box.x - 32} ${box.y - 32} ${w} ${h}`}
        >
          <rect
            x={box.x - 32}
            y={box.y - 32}
            width={w}
            height={h}
            fill={transparent ? "none" : "white"}
          />
          <SketchArtwork items={items} />
        </svg>,
      ),
    );
    const source = container.innerHTML;
    root.unmount();
    file = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    if (format === "png") {
      const image = new Image(),
        url = URL.createObjectURL(file);
      try {
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d")!.drawImage(image, 0, 0);
        file = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(Error("Could not create image."))),
            "image/png",
          ),
        );
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }
  return file;
}

export function readImage(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Could not read the artwork."));
    reader.readAsDataURL(blob);
  });
}
export async function sketchImage(
  items: Sketch,
  limit = 900,
  transparent = false,
) {
  return readImage(await sketchFile(items, "png", limit, transparent));
}
export async function exportSketch(
  items: Sketch,
  format: "svg" | "png" | "sketch",
) {
  const file = await sketchFile(items, format);
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.download = "commonlab-sketch." + (format === "sketch" ? "json" : format);
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
