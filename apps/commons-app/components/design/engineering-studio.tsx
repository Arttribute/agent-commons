import { useId, useMemo, useState } from "react";
import { ArrowUpRight, Download, GitCompare, RotateCcw } from "lucide-react";
import {
  evaluate,
  studies,
  type StudyKind,
  type Study,
} from "../../../commons-api/src/media/engineering";
import type { Design, ModelDesign } from "../../lib/designs";
import { airframe } from "../../../commons-courses/components/code-lab/flight-dynamics";
import "./engineering.css";

const fmt = (n: number) =>
  Math.abs(n) > 1e6 || (Math.abs(n) < 0.001 && n !== 0)
    ? n.toExponential(3)
    : n.toLocaleString("en-US", { maximumSignificantDigits: 5 });
type Report = ReturnType<typeof evaluate>;
function curve(
  path: [number, number][],
  x: (n: number) => number,
  y: (n: number) => number,
) {
  return path
    .map(
      ([a, b], i) => (i ? "L" : "M") + x(a).toFixed(2) + "," + y(b).toFixed(2),
    )
    .join(" ");
}
function Plot({ now, base }: { now: Report; base?: Report }) {
  const id = useId();
  const [point, setPoint] = useState<number>();
  const { points, x, y } = now.plot;
  const all = points.concat(base?.plot.points ?? []);
  const min = Math.min(0, ...all.map((p) => p[1])),
    max = Math.max(0, ...all.map((p) => p[1]));
  const end = Math.max(...all.map((p) => p[0])) || 1;
  const at = (u: number) => 90 + (520 * u) / end;
  const high = max || (!min ? 1 : 0);
  const level = (n: number) => 198 - ((n - min) / (high - min)) * 172;
  const probe = point !== undefined ? points[point] : undefined;
  return (
    <figure className="study-plot">
      <div className="study-row">
        <strong>{y}</strong>
        <span>{probe ? fmt(probe[1]) + " at " + fmt(probe[0]) : x}</span>
      </div>
      <svg
        viewBox="0 0 640 240"
        role="img"
        aria-label={y + " versus " + x}
        onPointerLeave={() => setPoint(undefined)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect(),
            u = ((((e.clientX - r.left) * 640) / r.width - 90) / 520) * end;
          setPoint(
            points.reduce(
              (best, p, i) =>
                Math.abs(u - p[0]) < Math.abs(u - points[best][0]) ? i : best,
              0,
            ),
          );
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--study-teal)" stopOpacity=".19" />
            <stop offset="1" stopColor="var(--study-teal)" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const a = min + f * (high - min);
          return (
            <g key={f}>
              <path
                d={"M90 " + level(a) + "h520"}
                stroke="currentColor"
                opacity=".13"
              />
              <text x={80} y={level(a) + 5} textAnchor="end">
                {fmt(a)}
              </text>
              <text x={at(f * end)} y={226} textAnchor="middle">
                {fmt(f * end)}
              </text>
            </g>
          );
        })}
        <path
          d={"M90 " + level(0) + "h520"}
          stroke="currentColor"
          opacity=".42"
        />
        <path
          d={
            curve(points, at, level) +
            " L" +
            at(points.at(-1)![0]) +
            " 198 L" +
            at(points[0][0]) +
            " 198Z"
          }
          fill={"url(#" + id + ")"}
        />
        {base && (
          <path
            d={curve(base.plot.points, at, level)}
            stroke="#cf8830"
            strokeWidth="3"
            fill="none"
            strokeDasharray="6 4"
          />
        )}
        <path
          d={curve(points, at, level)}
          stroke="var(--study-teal)"
          fill="none"
          strokeWidth="3"
        />
        {probe && (
          <g>
            <path
              d={"M" + at(probe[0]) + " 26v172"}
              stroke="currentColor"
              opacity=".35"
            />
            <circle
              cx={at(probe[0])}
              cy={level(probe[1])}
              r="6"
              fill="var(--study-teal)"
            />
          </g>
        )}
      </svg>
    </figure>
  );
}
function csv(kind: StudyKind, report: Report, base?: Report) {
  const { fields, title } = studies[kind];
  function rows(r: Report, name: string) {
    return [
      [title, name],
      ["Input", "Value", "Unit"],
      ...Object.entries(fields).map(([key, [label, unit]]) => [
        label,
        r.inputs[key],
        unit,
      ]),
      [],
      ["Metric", "Value"],
      ...Object.entries(r.metrics),
      [],
      [r.plot.x, r.plot.y],
      ...r.plot.points,
      [],
    ];
  }
  const lines = [
    ...rows(report, "Current"),
    ...(base ? rows(base, "Baseline") : []),
  ]
    .map((line) => line.map((v) => JSON.stringify(v)).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([lines], { type: "text/csv;charset=utf-8" }),
  );
  a.download = kind + "-study.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function aeroSeed(design: ModelDesign): Study {
  if (design.study?.kind === "aero") return design.study;
  if (design.flight?.type === "plane") {
    try {
      const frame = airframe(design, design.flight);
      const area = +frame.area.toFixed(6);
      return {
        kind: "aero",
        inputs: {
          speed: +(frame.stall * 1.55).toFixed(2),
          area,
          liftArea: area,
          length: +(frame.area / frame.span).toFixed(4),
          Cd: design.flight.drag ?? 0.043,
          Cl: 0.48,
        },
      };
    } catch {
      /* The user may still be defining lifting surfaces. */
    }
  }
  return { kind: "aero", inputs: {} };
}
export default function EngineeringStudio({
  design,
  change,
  initial,
}: {
  design: Design;
  change: (d: Design) => void;
  initial?: Study;
}) {
  const [seed] = useState<Study>(
    () =>
      initial ??
      design.study ??
      (design.kind === "model"
        ? aeroSeed(design)
        : { kind: design.kind === "cad" ? "beam" : "feeder", inputs: {} }),
  );
  const [kind, pick] = useState<StudyKind>(seed.kind);
  return (
    <div className="engineering design-trace">
      <nav
        className="design-bar border-b border-stone-200"
        aria-label="Studies"
      >
        {(Object.keys(studies) as StudyKind[]).map((k) => (
          <button
            key={k}
            data-commons-details=""
            aria-pressed={kind === k}
            onClick={() => pick(k)}
          >
            {studies[k].title}
          </button>
        ))}
      </nav>
      <Analysis
        key={kind}
        design={design}
        change={change}
        seed={
          kind === seed.kind
            ? seed
            : kind === "aero" && design.kind === "model"
              ? aeroSeed(design)
              : { kind, inputs: {} }
        }
      />
    </div>
  );
}
function Analysis({
  design,
  change,
  seed,
}: {
  design: Design;
  change: (d: Design) => void;
  seed: Study;
}) {
  const { kind } = seed,
    method = studies[kind];
  const [surface, display] = useState(false);
  const [base, pin] = useState<Report>();
  const initial = () =>
    Object.fromEntries(
      Object.entries(method.fields).map(([k, f]) => [
        k,
        String(seed.inputs[k] ?? f[2]),
      ]),
    );
  const [values, put] = useState<Record<string, string>>(initial);
  let report: Report | undefined,
    error = "";
  try {
    report = evaluate({
      kind,
      inputs: Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, v.trim() ? Number(v) : NaN]),
      ),
    });
  } catch (e) {
    error = (e as Error).message;
  }
  const saved =
    design.study?.kind === kind &&
    Object.entries(report?.inputs ?? {}).every(
      ([k, v]) => design.study?.inputs[k] === v,
    );
  return (
    <div className="study-scroll">
      <div className="study-page">
        <div className="study-read">
          <div className="study-row">
            <h2>{method.title}</h2>
            <button
              className="lab-tool"
              onClick={() => report && csv(kind, report, base)}
              disabled={!report}
              aria-label="Download study CSV"
            >
              <Download size={14} />
              CSV
            </button>
          </div>
          <p>
            {method.description}{" "}
            <a target="_blank" rel="noopener noreferrer" href={method.source}>
              Method <ArrowUpRight size={13} />
            </a>
          </p>
          {report ? (
            <>
              <div className="design-bar">
                <button
                  data-commons-details=""
                  aria-pressed={!surface}
                  onClick={() => display(false)}
                >
                  2D curve
                </button>
                <button
                  data-commons-details=""
                  aria-pressed={surface}
                  onClick={() => display(true)}
                >
                  3D study
                </button>
              </div>
              {surface ? (
                <ResponseMap kind={kind} report={report} />
              ) : (
                <Plot now={report} base={base} />
              )}
              <div className="study-results">
                {Object.entries(report.metrics).map(([label, value]) => {
                  const delta = base ? value - base.metrics[label] : 0;
                  return (
                    <div
                      key={label}
                      data-commons-simulation="virtual"
                      aria-label={
                        label +
                        " " +
                        fmt(value) +
                        (base ? " change " + fmt(delta) : "")
                      }
                    >
                      <span>{label}</span>
                      <b>{fmt(value)}</b>
                      {base && (
                        <small>
                          Δ {delta > 0 ? "+" : ""}
                          {fmt(delta)}
                        </small>
                      )}
                    </div>
                  );
                })}
              </div>
              {report.notes && <p>{report.notes}</p>}
            </>
          ) : (
            <p role="alert">{error}</p>
          )}
        </div>
        <div className="study-controls">
          <div className="study-row">
            <h3>Inputs</h3>
            <button
              onClick={() => put(initial())}
              title="Reset inputs"
              className="lab-tool"
            >
              <RotateCcw size={13} />
            </button>
          </div>
          {Object.entries(method.fields).map(
            ([k, [label, unit, , min, max]]) => (
              <label key={k}>
                {label}
                <input
                  data-study-input=""
                  type="number"
                  aria-label={label}
                  min={min}
                  max={max}
                  step="any"
                  value={values[k]}
                  onChange={(e) => put({ ...values, [k]: e.target.value })}
                />
                <span>{unit}</span>
              </label>
            ),
          )}
          <button
            className="study-button"
            data-commons-details=""
            aria-pressed={!!base}
            disabled={!report && !base}
            onClick={() => pin(base ? undefined : report)}
          >
            <GitCompare size={15} />
            {base ? "Clear baseline" : "Pin baseline"}
          </button>
          <button
            className="study-button study-primary"
            disabled={!report || saved}
            onClick={() =>
              report &&
              change({ ...design, study: { kind, inputs: report.inputs } })
            }
          >
            {saved ? "Applied to design" : "Apply to design"}
          </button>
          <p>
            Estimates use the inputs shown. Applying a study replaces the one
            attached to this design. Save a version to keep it.
          </p>
        </div>
      </div>
    </div>
  );
}
// Display a response surface from the same solver as the chart and CSV.
// Invalid combinations leave a gap instead of implying a feasible design.
function ResponseMap({ kind, report }: { kind: StudyKind; report: Report }) {
  const fields = studies[kind].fields,
    keys = Object.keys(fields);
  const [a, first] = useState(keys[0]),
    [b, second] = useState(keys[1]);
  const [metric, show] = useState(Object.keys(report.metrics)[0]);
  const [hover, inspect] = useState<number>();
  const n = 10;
  const { samples, lo, hi } = useMemo(() => {
    function value(key: string, i: number) {
      const [, , , min, max] = fields[key],
        x = report.inputs[key],
        range = Math.abs(x || fields[key][2] || 1) * 0.22;
      return Math.min(max, Math.max(min, x + range * ((2 * i) / n - 1)));
    }
    const samples = Array.from({ length: (n + 1) ** 2 }, (_, k) => {
      const i = k % (n + 1),
        j = Math.floor(k / (n + 1)),
        x = value(a, i),
        y = value(b, j);
      try {
        const z = evaluate({
          kind,
          inputs: { ...report.inputs, [a]: x, [b]: y },
        }).metrics[metric];
        if (Number.isFinite(z)) return { i, j, x, y, z };
      } catch {}
    });
    const data = samples.flatMap((r) => (r ? [r.z] : []));
    return { samples, lo: Math.min(...data), hi: Math.max(...data) };
  }, [a, b, fields, kind, metric, report]);
  const sel = samples[hover ?? 60] ?? samples[60];
  const label = (k: string, x: number) => fmt(x) + " " + fields[k][1];
  const height = (z: number) => (hi === lo ? 0.5 : (z - lo) / (hi - lo));
  const point = (p: NonNullable<typeof sel>) =>
    270 + 22 * (p.i - p.j) + "," + (124 + 7 * (p.i + p.j) - height(p.z) * 100);
  return (
    <div>
      <div className="design-bar">
        <select
          value={metric}
          aria-label="Response"
          onChange={(e) => show(e.target.value)}
        >
          {Object.keys(report.metrics).map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
        {[a, b].map((field, i) => (
          <select
            key={i}
            aria-label={i ? "Second variable" : "First variable"}
            value={field}
            onChange={(e) => (i ? second : first)(e.target.value)}
          >
            {keys.map((key) => (
              <option value={key} key={key} disabled={key === (i ? a : b)}>
                {fields[key][0]}
              </option>
            ))}
          </select>
        ))}
      </div>
      <svg
        style={{ width: "100%", maxHeight: 340 }}
        viewBox="0 0 540 300"
        role="img"
        aria-label={metric + " by " + fields[a][0] + " and " + fields[b][0]}
        onPointerLeave={() => inspect(undefined)}
      >
        <path
          d="M270 124L50 194 270 264 490 194Z"
          stroke="currentColor"
          opacity=".1"
          fill="currentColor"
        />
        {samples.map((p, k) => {
          if (!p || p.i === n || p.j === n) return null;
          const corners = [
            p,
            samples[k + 1],
            samples[k + n + 2],
            samples[k + n + 1],
          ];
          if (corners.some((v) => !v)) return null;
          return (
            <polygon
              key={k}
              points={corners.map((v) => point(v!)).join(" ")}
              stroke="var(--design-paper,white)"
              strokeWidth=".7"
              fill={
                k === hover
                  ? "#eb8645"
                  : "hsl(" +
                    (216 - height(p.z) * 52) +
                    " 55% " +
                    (38 + height(p.z) * 20) +
                    "%)"
              }
              onPointerDown={() => inspect(k)}
              onPointerEnter={() => inspect(k)}
            />
          );
        })}
        {sel && (
          <circle
            cx={point(sel).split(",")[0]}
            cy={point(sel).split(",")[1]}
            r={5}
            fill="#e7873a"
            stroke="white"
            pointerEvents="none"
          />
        )}
        <g fontSize={12} fill="currentColor">
          <text x={10} y={230}>
            {fields[b][0]} ↙
          </text>
          <text x={530} y={230} textAnchor="end">
            {fields[a][0]} ↘
          </text>
          <text x={270} y={291} textAnchor="middle">
            {fmt(lo)} – {fmt(hi)} · {metric}
          </text>
        </g>
      </svg>
      {sel && (
        <p data-commons-simulation="virtual">
          {fields[a][0]} {label(a, sel.x)} · {fields[b][0]} {label(b, sel.y)} ·{" "}
          <b>
            {metric} {fmt(sel.z)}
          </b>
        </p>
      )}
    </div>
  );
}
