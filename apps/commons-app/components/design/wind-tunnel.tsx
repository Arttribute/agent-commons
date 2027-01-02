import { useEffect, useMemo, useRef, useState } from "react";
import {
  Pause,
  Play,
  RotateCcw,
  Download,
  ArrowRight,
  Wind,
} from "lucide-react";
import { geometry } from "../../../commons-courses/components/code-lab/model-print";
import { remoteParts } from "../../../commons-courses/components/code-lab/flight-dynamics";
import {
  flowGrid,
  viscosity,
} from "../../../commons-courses/components/code-lab/wind";
import { aeroSeed } from "./engineering-studio";
import {
  evaluate,
  type Study,
} from "../../../commons-api/src/media/engineering";
import type { ModelDesign } from "../../lib/designs";
import TunnelVolume from "./tunnel-volume";
import "./engineering.css";

type View = "Side" | "Top" | "Front";
type Field = "Velocity" | "Pressure" | "Vorticity";
const W = 220,
  H = 104;
const palette = [
  [16, 27, 54],
  [31, 69, 113],
  [16, 131, 153],
  [48, 181, 162],
  [190, 221, 132],
  [255, 192, 90],
  [251, 101, 66],
];
const colors = Array.from({ length: 256 }, (_, n) => {
  const pos = ((palette.length - 1) * n) / 255,
    index = Math.min(palette.length - 2, Math.floor(pos));
  return palette[index].map((v, k) =>
    Math.round(v + (palette[index + 1][k] - v) * (pos - index)),
  );
});
// Project actual world meshes (X, -Z, Y). Remove the hand controller and
// its children. Use only front-facing triangles to keep path winding consistent.
function silhouette(design: ModelDesign, view: View) {
  const off = remoteParts(design);
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  const path = new Path2D();
  design.items.forEach((part, i) => {
    if (off.has(i) || part.opened) return;
    for (const solid of geometry(design, i, true).solids) {
      const pts = solid.vertices.map(([x, z, y]) => {
        const a = view === "Front" ? x : z,
          b = view === "Top" ? x : -y;
        left = Math.min(left, a);
        right = Math.max(right, a);
        top = Math.min(top, b);
        bottom = Math.max(bottom, b);
        return [a, b];
      });
      for (const [i, j, k] of solid.triangles) {
        const [a, b] = pts[i],
          [c, d] = pts[j],
          [e, f] = pts[k];
        if ((c - a) * (f - b) <= (e - a) * (d - b)) continue;
        path.moveTo(a, b);
        path.lineTo(c, d);
        path.lineTo(e, f);
        path.closePath();
      }
    }
  });
  if (!Number.isFinite(left) || top >= bottom || left >= right) return null;
  return {
    path,
    width: right - left,
    height: bottom - top,
    x: (left + right) / 2,
    y: (top + bottom) / 2,
  };
}
function project(
  shape: NonNullable<ReturnType<typeof silhouette>>,
  angle: number,
) {
  const a = (angle * Math.PI) / 180;
  const length =
    Math.cos(a) * shape.width + Math.abs(Math.sin(a)) * shape.height;
  const height =
    Math.cos(a) * shape.height + Math.abs(Math.sin(a)) * shape.width;
  const k = Math.min(93 / length, 32 / height);
  const m = new DOMMatrix()
    .translate(W * 0.34, H * 0.5)
    .rotate(angle)
    .scale(k)
    .translate(-shape.x, -shape.y);
  const path = new Path2D();
  path.addPath(shape.path, m);
  const el = document.createElement("canvas");
  el.width = W;
  el.height = H;
  const c = el.getContext("2d")!;
  c.fill(path);
  const data = c.getImageData(0, 0, W, H).data;
  const mask = Uint8Array.from({ length: W * H }, (_, i) =>
    data[i * 4 + 3] > 62 ? 1 : 0,
  );
  return { path, mask, chord: length * k };
}
type Grid = ReturnType<typeof flowGrid>;
function value(f: Grid, i: number, field: Field, speed: number) {
  if (field === "Velocity") return Math.hypot(f.u[i], f.v[i]) / speed;
  if (field === "Pressure") return ((f.rho[i] - 1) * 2) / (3 * speed * speed);
  if (i < W || i >= W * (H - 1) || !(i % W) || (i + 1) % W === 0) return 0;
  return (f.v[i + 1] - f.v[i - 1] - f.u[i + W] + f.u[i - W]) / (2 * speed);
}
function paint(
  c: CanvasRenderingContext2D,
  heat: CanvasRenderingContext2D,
  image: ImageData,
  grid: Grid,
  path: Path2D,
  field: Field,
  inlet: number,
  lines: boolean,
) {
  const { u, v, solid } = grid;
  for (let i = 0; i < solid.length; i++) {
    const n = value(grid, i, field, inlet);
    const k =
      field === "Velocity"
        ? n / 2
        : field === "Pressure"
          ? 0.5 + n / 4
          : 0.5 + n * 1.9;
    const rgb = colors[Math.round(Math.max(0, Math.min(1, k)) * 255)];
    image.data[i * 4] = rgb[0];
    image.data[i * 4 + 1] = rgb[1];
    image.data[i * 4 + 2] = rgb[2];
    image.data[i * 4 + 3] = 255;
  }
  heat.putImageData(image, 0, 0);
  c.setTransform(c.canvas.width / W, 0, 0, c.canvas.height / H, 0, 0);
  c.drawImage(heat.canvas, 0, 0);
  if (lines) {
    c.strokeStyle = "#f4ffff82";
    c.lineWidth = 0.16;
    c.beginPath();
    for (let j = 1; j < H; j += 3) {
      let x = 0.5,
        y = j + 0.3;
      c.moveTo(x, y);
      for (let n = 0; n < 350; n++) {
        if (x < 0 || x >= W - 1 || y < 0 || y >= H - 1) break;
        const i = Math.floor(y) * W + Math.floor(x);
        if (solid[i]) break;
        const a = x % 1,
          b = y % 1;
        const at = (s: Float32Array) =>
          ((1 - a) * s[i] + a * s[i + 1]) * (1 - b) +
          ((1 - a) * s[i + W] + a * s[i + W + 1]) * b;
        const vx = at(u),
          vy = at(v),
          l = Math.hypot(vx, vy);
        if (l < inlet * 0.025) break;
        x += (vx / l) * 0.85;
        y += (vy / l) * 0.85;
        c.lineTo(x, y);
      }
    }
    c.stroke();
  }
  c.fillStyle = "#101c29";
  c.strokeStyle = "#eeeede";
  c.lineWidth = 0.32;
  c.lineJoin = "round";
  c.stroke(path);
  c.fill(path);
}
export default function WindTunnel({
  design,
  study,
}: {
  design: ModelDesign;
  study: (seed: Study) => void;
}) {
  const [volume, setVolume] = useState(false);
  const [view, show] = useState<View>("Side");
  const [angle, rotate] = useState(0);
  const [field, select] = useState<Field>("Velocity");
  const [paused, pause] = useState(false);
  const [lines, toggle] = useState(true);
  const [run, restart] = useState(0);
  const [error, warn] = useState("");
  const drawing = useRef<HTMLCanvasElement>(null);
  const seed = useMemo(() => aeroSeed(design), [design]);
  const [speed, setSpeed] = useState(
    Math.max(1, Math.min(90, Math.round(seed.inputs.speed ?? 25))),
  );
  const shape = useMemo(
    () => (volume ? null : silhouette(design, view)),
    [design, view, volume],
  );
  const display = useRef({ field, lines, paused });
  const stats = useRef<HTMLSpanElement>(null),
    probe = useRef<HTMLSpanElement>(null);
  const cursor = useRef<number | undefined>(undefined);
  const inlet = 0.018 + (0.04 * speed) / 90;
  const outline = useMemo(() => shape && project(shape, angle), [shape, angle]);
  const re = outline ? Math.round((inlet * outline.chord) / viscosity) : 0;
  useEffect(() => {
    display.current = { field, lines, paused };
  }, [field, lines, paused]);
  useEffect(() => {
    warn("");
    if (!outline || !drawing.current) return;
    const c = drawing.current.getContext("2d")!;
    const heat = document.createElement("canvas");
    heat.width = W;
    heat.height = H;
    const h = heat.getContext("2d")!,
      image = h.createImageData(W, H);
    const flow = flowGrid(W, H, outline.mask, inlet);
    let frame = 0,
      prev = "",
      last = 0;
    function tick(time: number) {
      if (document.hidden || time - last < 29) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const { paused, field, lines } = display.current;
      try {
        if (!paused) {
          const start = performance.now();
          do {
            flow.step(2);
          } while (performance.now() - start < 7 && flow.steps % 20);
        }
        const key = field + lines;
        if (!paused || prev !== key)
          paint(c, h, image, flow, outline!.path, field, inlet, lines);
        if (stats.current)
          stats.current.textContent = "Step " + flow.steps.toLocaleString();
        if (probe.current) {
          const i = cursor.current;
          probe.current.textContent =
            i === undefined
              ? "Move over the flow to inspect"
              : flow.solid[i]
                ? "Solid surface"
                : value(flow, i, field, inlet).toFixed(2) +
                  (field === "Velocity"
                    ? " × inlet"
                    : field === "Pressure"
                      ? " Cp"
                      : " ω Δx/U");
        }
        prev = key;
        last = time;
      } catch (e) {
        warn((e as Error).message);
        return;
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [outline, inlet, run]);
  const inputs = { ...seed.inputs, speed };
  const forces = Object.keys(seed.inputs).length
    ? calculate(inputs)
    : undefined;
  return (
    <div className="engineering design-trace">
      <div className="design-bar border-b border-stone-200">
        {[false, true].map((on) => (
          <button
            data-commons-details=""
            aria-pressed={volume === on}
            key={String(on)}
            onClick={() => setVolume(on)}
          >
            {on ? "3D flow" : "2D flow"}
          </button>
        ))}
        {!volume &&
          (["Side", "Top", "Front"] as const).map((v) => (
            <button
              data-commons-details=""
              aria-pressed={v === view}
              key={v}
              onClick={() => show(v)}
            >
              {v}
            </button>
          ))}
        <span className="ml-auto" />
        {(["Velocity", "Pressure", "Vorticity"] as const).map((f) => (
          <button
            data-commons-details=""
            aria-pressed={f === field}
            key={f}
            onClick={() => select(f)}
          >
            {f}
          </button>
        ))}
      </div>
      <div className="study-scroll">
        <div className="wind-page">
          <div className="study-row">
            <h2>
              <Wind size={17} /> Wind tunnel
            </h2>
            <span data-commons-simulation="virtual">
              {volume ? "3D" : view} · {angle}° · {speed} m/s{" "}
              {!volume && "· Grid Re " + re}
            </span>
          </div>
          {volume ? (
            <TunnelVolume
              drawing={drawing}
              design={design}
              angle={angle}
              inlet={inlet}
              field={field}
              lines={lines}
              paused={paused}
              run={run}
              colors={colors}
            />
          ) : outline ? (
            <div className="wind-view">
              <canvas
                width={W * 7}
                height={H * 7}
                ref={drawing}
                aria-label="Airflow from left to right over the model silhouette"
                onPointerMove={(e) => {
                  const b = e.currentTarget.getBoundingClientRect();
                  cursor.current =
                    Math.min(
                      H - 1,
                      Math.max(
                        0,
                        Math.floor(((e.clientY - b.top) / b.height) * H),
                      ),
                    ) *
                      W +
                    Math.min(
                      W - 1,
                      Math.max(
                        0,
                        Math.floor(((e.clientX - b.left) / b.width) * W),
                      ),
                    );
                }}
                onPointerLeave={() => (cursor.current = undefined)}
              />
              <div className="study-row">
                <span ref={stats} />
                <span ref={probe} />
              </div>
            </div>
          ) : (
            <p>No solid seen in this projection.</p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="wind-legend">
            <span>
              {field === "Velocity"
                ? "0"
                : field === "Pressure"
                  ? "−2"
                  : volume
                    ? "0"
                    : "−0.26"}
            </span>
            <i />
            <span>
              {field === "Velocity"
                ? "2× inlet"
                : field === "Pressure"
                  ? "+2 Cp"
                  : volume
                    ? "0.55 |ω| Δx/U"
                    : "+0.26 ω Δx/U"}
            </span>
          </div>
          <div className="wind-tools">
            <label>
              Wind speed
              <input
                type="range"
                data-mechanism-control=""
                aria-label="Wind speed"
                min="1"
                max="90"
                value={speed}
                onChange={(e) => setSpeed(+e.target.value)}
              />
              <span>{speed} m/s</span>
            </label>
            <label>
              Angle
              <input
                type="range"
                data-mechanism-control=""
                aria-label="Tunnel angle"
                min="-30"
                max="30"
                value={angle}
                onChange={(e) => rotate(+e.target.value)}
              />
              <span>{angle}°</span>
            </label>
          </div>
          <div className="wind-actions">
            <button
              className="study-button"
              data-commons-details=""
              onClick={() => pause(!paused)}
            >
              {paused ? <Play size={13} /> : <Pause size={13} />}
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              className="study-button"
              data-commons-details=""
              onClick={() => {
                restart(run + 1);
                pause(false);
              }}
              aria-label="Restart tunnel"
              title="Restart tunnel"
            >
              <RotateCcw size={14} />
            </button>
            <button
              className="study-button"
              data-commons-details=""
              aria-pressed={lines}
              onClick={() => toggle(!lines)}
            >
              Streamlines
            </button>
            <button
              className="study-button"
              disabled={!volume && !outline}
              aria-label="Download wind tunnel PNG"
              onClick={() => {
                if (!drawing.current) return;
                const a = document.createElement("a");
                a.download = "wind-tunnel.png";
                a.href = drawing.current!.toDataURL();
                a.click();
              }}
            >
              <Download size={14} />
            </button>
            <button
              className="study-button study-primary ml-auto"
              data-commons-details=""
              onClick={() => study({ kind: "aero", inputs })}
            >
              Force estimates <ArrowRight size={13} />
            </button>
          </div>
          {forces && (
            <p className="wind-forces" data-commons-simulation="virtual">
              At supplied coefficients · Drag {forces.drag} N · Lift{" "}
              {forces.lift} N
            </p>
          )}
          <p className="wind-note">
            {volume
              ? "3D flow through a coarse grid of the model"
              : "2D flow around a projected outline"}{" "}
            at reduced Reynolds number. Speed scales inlet velocity. The colors
            show relative flow. Lift and drag estimates use separate
            coefficients, independent of the angle and the flow image.
          </p>
        </div>
      </div>
    </div>
  );
}
function calculate(inputs: Record<string, number>) {
  try {
    const { metrics } = evaluate({ kind: "aero", inputs });
    return {
      drag: metrics["Drag · N"].toFixed(2),
      lift: metrics["Lift · N"].toFixed(2),
    };
  } catch {
    return undefined;
  }
}
