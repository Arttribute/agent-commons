"use client";

import { Reference } from "./electronic-library";
import { useMemo, useState, useEffect, useRef } from "react";
import {
  Check,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  Image,
  Search,
  X,
} from "lucide-react";
import type { PanelProps } from "../../../commons-courses/components/code-lab/model-studio";
import type { ModelDesign } from "@/lib/designs";
import {
  beamCheck,
  basis,
  steps,
  reviewNotes,
  inventory,
  strideNotes,
} from "@/lib/model-plan";
import {
  material,
  nominalGauge,
} from "../../../commons-courses/components/code-lab/model-print";
import StrideCircuit from "./stride-circuit";
import "./workshop.css";

type Props = PanelProps & { design: ModelDesign };
function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[^\p{L}\p{N} ._-]/gu, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}
function shot(host: HTMLElement | null) {
  const canvas = host?.closest(".model-workplane")?.querySelector("canvas");
  if (!canvas) throw Error("Open the 3D view first.");
  canvas.dispatchEvent(new Event("lab-still"));
  return canvas;
}
function printDesign(d: ModelDesign, canvas: HTMLCanvasElement) {
  const url = canvas.toDataURL("image/png");
  const win = window.open("", "_blank");
  if (!win) throw Error("Allow the print window and try again.");
  win.opener = null;
  const doc = win.document;
  doc.title = d.name + " — Build review";
  const add = (tag: string, str: string, parent: HTMLElement = doc.body) => {
    const node = doc.createElement(tag);
    node.textContent = str;
    parent.append(node);
    return node;
  };
  add(
    "style",
    "@page{margin:16mm}body{font:10pt/1.5 system-ui;color:#172735;max-width:800px;margin:auto}img{display:block;max-width:100%;max-height:86mm;border-radius:12px;background:#f4f6f6;margin:auto}h3{margin:0;break-after:avoid}article{break-inside:avoid;margin:12pt 0}h2{break-before:page}table{border-collapse:collapse;width:100%;text-align:left;font-size:9pt}td,th{padding:4pt;border-bottom:1px solid #ddd}tr{break-inside:avoid}p{margin:5pt 0}",
  );
  add("small", "AGENT COMMONS    /    ASSEMBLY REVIEW    /    mm");
  add("h1", d.name);
  const img = doc.createElement("img");
  doc.body.append(img);
  add("p", basis);
  for (const [i, s] of steps(d).entries()) {
    const row = add("article", "");
    add("h3", i + 1 + ". " + s.title, row);
    add("p", s.detail, row);
  }
  const list = inventory(d);
  if (list.length) {
    add("h2", "Hardware to check");
    for (const row of list) add("p", row.parts.length + " × " + row.name);
  }
  if (d.rig === "stride-v1") add("p", strideNotes);
  add("p", reviewNotes);
  add("h2", "Part references");
  const t = add("table", "");
  const head = add("tr", "", add("thead", "", t));
  for (const label of ["#", "Name", "Parent", "W × H × D (mm)", "Stock"])
    add("th", label, head);
  const body = add("tbody", "", t);
  for (const [i, p] of d.items.entries()) {
    const row = add("tr", "", body);
    for (const value of [
      i + 1,
      p.name,
      p.parent ?? "—",
      p.size.join(" × "),
      material(p),
    ])
      add("td", String(value), row);
  }
  img.onload = () => win.print();
  img.src = url;
}
function Loads({ selected, model }: Props) {
  const part = model.items[selected];
  const [l, w, h] = part
    ? part.size.slice().sort((a, b) => b - a)
    : [100, 20, 5];
  const [values, update] = useState([l, w, h, 5, 2000].map(String));
  const [length, width, depth, force, modulus] = values.map(Number);
  const result =
    values.every((v) => v !== "" && +v <= 1e6) &&
    beamCheck(length, width, depth, force, modulus);
  const fmt = (n: number) => Number(n.toPrecision(4));
  return (
    <div className="bench-scroll">
      <strong>{part?.name ?? "Rectangular beam"}</strong>
      <p>
        Estimate a static load at the free end of a solid cantilever.{" "}
        {part
          ? "Starting values use the part’s bounding box, longest side first."
          : "Select a part or enter dimensions."}
      </p>
      <svg
        viewBox="0 0 240 88"
        aria-label="Cantilever with downward tip load"
        className="bench-beam"
      >
        <path
          d="M18 12V75M8 25l10 -10M8 44l10 -10M8 63l10 -10"
          stroke="currentColor"
          strokeWidth="2"
          opacity=".45"
        />
        <path
          stroke="currentColor"
          opacity=".35"
          strokeDasharray="4 4"
          d="M18 40H211"
        />
        <path
          d={
            "M20 40 Q103 40 209 " +
            (40 +
              (result ? Math.min(35, (result.deflection / length) * 420) : 0))
          }
          fill="none"
          stroke="#289882"
          strokeWidth="8"
        />
        <path
          d="M209 7V32M203 26L209 32L215 26"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <text fontSize="11" x="194" y="18" fill="currentColor" textAnchor="end">
          {force || 0} N
        </text>
        <text fontSize="11" x="30" y="69" fill="currentColor">
          {length || 0} mm
        </text>
      </svg>
      <div className="bench-params design-trace">
        {[
          "Length · mm",
          "Width · mm",
          "Thickness · mm",
          "Tip load · N",
          "Elastic modulus · MPa",
        ].map((label, i) => (
          <label key={label}>
            {label}
            <input
              aria-label={label.split(" ·")[0]}
              type="number"
              min={i === 3 ? 0 : 0.01}
              max={1000000}
              step="any"
              value={values[i]}
              onChange={(e) =>
                update(values.map((v, j) => (j === i ? e.target.value : v)))
              }
            />
          </label>
        ))}
      </div>
      {result ? (
        <div className="bench-results" data-commons-simulation="virtual">
          {[
            ["Root moment", fmt(result.moment) + " N·m"],
            ["Peak stress", fmt(result.stress) + " MPa"],
            ["Tip deflection", fmt(result.deflection) + " mm"],
          ].map(([label, text]) => (
            <div key={label}>
              <span>{label}</span> <strong>{text}</strong>
            </div>
          ))}
        </div>
      ) : (
        <p>
          Enter positive dimensions and modulus, and a load of zero or more.
        </p>
      )}
      {result && (length / depth < 10 || result.deflection > length / 20) && (
        <p role="status">
          The beam may be too short or the bend too large for this
          approximation.
        </p>
      )}
      <p>
        Illustrative load and stiffness. Use measured material values. The curve
        exaggerates bending. This estimate leaves out joints, cavities, print
        direction and impact.
      </p>
    </div>
  );
}

export default function Workshop(props: Props) {
  const { selected, design: d, pick, edit, isolate, close, panel } = props;
  const part = d.items[selected],
    host = useRef<HTMLElement>(null);
  const [query, search] = useState("");
  const [step, choose] = useState(0);
  const [done, check] = useState<number[]>([]);
  const [minimum, threshold] = useState(0.9);
  const thin = d.items.flatMap((p, i) =>
    !p.opened && material(p) !== "Hardware" && nominalGauge(p) < minimum
      ? [i]
      : [],
  );
  const [width, setWidth] = useState(256),
    [split, byColor] = useState(false);
  const [status, say] = useState(""),
    [busy, setBusy] = useState(false);
  const stock = useMemo(() => inventory(d), [d]);
  const guide = useMemo(() => steps(d), [d]);
  const active = Math.min(step, guide.length - 1);
  const [plateInfo, describe] = useState("");
  const count = d.items.filter(
    (p) => !p.opened && material(p) !== "Hardware",
  ).length;
  useEffect(() => {
    say("");
  }, [panel, selected]);
  useEffect(() => {
    if (panel !== "Build") return;
    describe("Checking layout…");
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const { printLayout } = await import("@/lib/model-pack");
        if (!alive) return;
        const n = printLayout(d, width, split).length;
        describe(
          n
            ? n + " plate" + (n === 1 ? "" : "s") + " · 5 mm spacing"
            : "No printable parts",
        );
      } catch (e) {
        if (alive)
          describe(
            e instanceof Error ? e.message : "Check the selected print area.",
          );
      }
    }, 160);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [panel, width, split, d]);
  async function run(fn: () => Promise<void> | void) {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(e instanceof Error ? e.message : "Try that again.");
    } finally {
      setBusy(false);
    }
  }
  const show = (i: number) => {
    choose(i);
    pick(guide[i].index);
  };
  const rows = d.items.flatMap((p, i) =>
    (i + 1 + " " + p.name + " " + (p.layer ?? p.shape))
      .toLowerCase()
      .includes(query.trim().toLowerCase())
      ? [i]
      : [],
  );
  return (
    <aside className="bench-panel" aria-label={panel + " inspector"} ref={host}>
      <header>
        <strong>{panel}</strong>
        <button
          aria-label="Close inspector"
          data-commons-details=""
          onClick={close}
        >
          <X size={15} />
        </button>
      </header>
      {panel === "Circuit" ? (
        <StrideCircuit {...props} save={saveBlob} />
      ) : panel === "Parts" ? (
        <>
          <label className="bench-search">
            <Search size={14} />
            <input
              type="search"
              aria-label="Search parts"
              placeholder={d.items.length + " parts"}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="bench-scroll">
            {rows.map((i) => {
              const p = d.items[i];
              return (
                <button
                  key={i}
                  className="bench-part"
                  aria-label={"Part " + (i + 1) + " " + p.name}
                  aria-pressed={selected === i}
                  data-commons-details=""
                  onClick={() => pick(i)}
                >
                  <i style={{ background: p.color }} />
                  <span>{p.name}</span>
                  <small>{i + 1}</small>
                </button>
              );
            })}
            {!rows.length && <p>No matching parts.</p>}
          </div>
          {part && (
            <section className="bench-selection">
              <strong>{part.name}</strong>
              <Reference part={part} />
              <p>
                {part.size.join(" × ")} mm · {material(part)}
              </p>
              {part.parent && (
                <button
                  onClick={() => pick(part.parent! - 1)}
                  data-commons-details=""
                >
                  On {d.items[part.parent - 1].name}
                  <ChevronRight size={12} />
                </button>
              )}
              <div className="bench-actions">
                <button
                  data-commons-details=""
                  onClick={() => isolate(selected)}
                >
                  Solo
                </button>
                <button data-commons-details="" onClick={() => edit(selected)}>
                  Edit
                </button>
                {!part.opened && (
                  <button
                    disabled={busy}
                    title="Download faceted STEP"
                    onClick={() =>
                      run(async () => {
                        const { singlePart } = await import("@/lib/model-pack");
                        saveBlob(singlePart(d, selected), part.name + ".step");
                      })
                    }
                  >
                    <Download size={13} />
                    STEP
                  </button>
                )}
              </div>
            </section>
          )}
        </>
      ) : panel === "Load check" ? (
        <Loads key={selected} {...props} />
      ) : (
        <div className="bench-scroll">
          {!!stock.length && (
            <details>
              <summary>
                Hardware <span>{stock.length} types</span>
              </summary>
              <button
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(
                      stock
                        .map((r) => r.parts.length + " × " + r.name)
                        .join("\n"),
                    );
                    say("Copied hardware list.");
                  })
                }
              >
                <ClipboardList size={14} />
                Copy list
              </button>
              {stock.map((row) => (
                <button
                  key={row.name}
                  data-commons-details=""
                  className="bench-part"
                  onClick={() => pick(row.parts[0])}
                >
                  <small>{row.parts.length}×</small>
                  <span>{row.name}</span>
                </button>
              ))}
              {Array.from(
                new Map(
                  d.items.flatMap((p) =>
                    p.device?.part ? [[p.device.part, p] as const] : [],
                  ),
                ).values(),
                (p) => (
                  <Reference key={p.device!.part} part={p} />
                ),
              )}
              {d.rig === "stride-v1" && <p>{strideNotes}</p>}
            </details>
          )}
          {!!count && (
            <details open={!!thin.length}>
              <summary>
                Wall review{" "}
                <span>{thin.length ? thin.length + " thin" : "Nominal"}</span>
              </summary>
              <label>
                Flag below (mm)
                <input
                  style={{ width: 70 }}
                  aria-label="Minimum wall"
                  type="number"
                  min=".05"
                  max="100"
                  step=".05"
                  value={minimum}
                  onChange={(e) => threshold(+e.target.value)}
                />
              </label>
              <p>
                The 0.9 mm starting point assumes two 0.45 mm extrusion lines.
                Set a limit for your process. Only nominal walls and overall
                dimensions are checked. Inspect tapers, holes and gaps in your
                slicer.
              </p>
              {thin.map((i) => (
                <button className="bench-part" key={i} onClick={() => pick(i)}>
                  {d.items[i].name} · {+nominalGauge(d.items[i]).toFixed(3)} mm
                </button>
              ))}
            </details>
          )}
          {!!count && (
            <details>
              <summary>
                Print layout <span>{count} parts</span>
              </summary>
              <label>
                Build volume{" "}
                <select
                  aria-label="Print volume"
                  value={width}
                  onChange={(e) => setWidth(+e.target.value)}
                >
                  {[180, 220, 256, 300, 350, 520].map((n) => (
                    <option key={n} value={n}>
                      {n} mm cube
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Colors{" "}
                <select
                  aria-label="Print colors"
                  value={split ? "split" : "single"}
                  onChange={(e) => byColor(e.target.value === "split")}
                >
                  <option value="single">One per material</option>
                  <option value="split">Separate by color</option>
                </select>
              </label>
              <strong data-commons-simulation="virtual">{plateInfo}</strong>
              <p>{reviewNotes}</p>
            </details>
          )}
          <button
            className="bench-primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { modelPack } = await import("@/lib/model-pack");
                saveBlob(
                  await modelPack(d, "zip", width, split),
                  d.name + " - Build files.zip",
                );
                say("Build files ready. Check README.txt before slicing.");
              })
            }
          >
            <Download size={14} />
            {busy ? "Preparing…" : "Download build files"}
          </button>
          <p>
            3MF plates where parts fit, individual STL files, assembly, parts
            list and review notes.
          </p>
          <div className="bench-progress">
            <strong>Assembly guide</strong>
            <span>
              {done.length} / {guide.length}
            </span>
          </div>
          {guide.map((s, i) => (
            <article key={s.title} className={active === i ? "is-current" : ""}>
              <button
                data-commons-details=""
                aria-pressed={active === i}
                aria-label={s.title}
                onClick={() => show(i)}
              >
                <i>{done.includes(i) ? <Check size={11} /> : i + 1}</i>
                {s.title}
              </button>
              {active === i && (
                <>
                  <p>{s.detail}</p>
                  <div className="bench-actions">
                    <button
                      data-commons-details=""
                      onClick={() => pick(s.index)}
                    >
                      Focus part
                    </button>
                    <button
                      onClick={() => {
                        check(
                          done.includes(i)
                            ? done.filter((n) => n !== i)
                            : [...done, i],
                        );
                        if (i + 1 < guide.length && !done.includes(i))
                          show(i + 1);
                      }}
                    >
                      {done.includes(i) ? "Uncheck" : "Checked"}
                    </button>
                    {i + 1 < guide.length && (
                      <button
                        data-commons-details=""
                        onClick={() => show(i + 1)}
                      >
                        Next
                      </button>
                    )}
                  </div>
                </>
              )}
            </article>
          ))}
          <p>{basis}</p>
        </div>
      )}
      {status && (
        <p className="bench-status" role="status">
          {status}
        </p>
      )}
      <footer>
        <button onClick={() => run(() => printDesign(d, shot(host.current)))}>
          <FileText size={14} />
          Print / PDF
        </button>
        <button
          onClick={() =>
            run(() =>
              shot(host.current).toBlob((blob) => {
                if (blob) saveBlob(blob, d.name + ".png");
              }),
            )
          }
        >
          <Image size={14} />
          Image
        </button>
      </footer>
    </aside>
  );
}
