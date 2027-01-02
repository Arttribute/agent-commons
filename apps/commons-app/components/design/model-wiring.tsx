"use client";
import { useMemo, useRef, useState, useEffect } from "react";
import { Focus, Minus, Plus, Unplug, Plug, X } from "lucide-react";
import { colors } from "../../../commons-courses/lib/code-lab/project";
import type { ModelDesign } from "@/lib/designs";
import {
  layoutWiring,
  plugKey,
  wireModel,
  type Lead,
  type LayoutPoint,
} from "@/lib/model-wiring";
import { strideCircuit } from "@/lib/stride-circuit";
import "./model-wiring.css";

function Symbol({ kind }: { kind?: string }) {
  const motor = kind?.startsWith("bus") || kind === "micro";
  const battery = kind === "battery";
  return (
    <svg width="65" height="48" viewBox="0 0 65 48" aria-hidden="true">
      <rect
        x="2"
        y="4"
        width="61"
        height="40"
        rx="5"
        fill={motor ? "#313d50" : battery ? "#edb943" : "#0d8175"}
      />
      {[7, 58].map((x) =>
        [9, 39].map((y) => (
          <circle key={x + "-" + y} cx={x} cy={y} r="2" fill="#dae5df" />
        )),
      )}
      {motor || kind === "optic" ? (
        <>
          <circle cx="32" cy="24" r="16" fill="#151c27" />
          <circle
            cx="32"
            cy="24"
            r={motor ? 13 : 10}
            fill={motor ? "#cdd8df" : "#355875"}
          />
          <circle cx="32" cy="24" r="5" fill="#17222d" />
          <circle cx="29" cy="22" r="1.5" fill="white" />
        </>
      ) : kind === "range" ? (
        [18, 47].map((cx) => (
          <circle
            key={cx}
            cx={cx}
            cy={24}
            r={11}
            fill="#394454"
            stroke="#dbe3ea"
            strokeWidth="4"
          />
        ))
      ) : battery ? (
        <path d="M17 24h8m-4-4v8m18-4h8" stroke="#111" strokeWidth="2" />
      ) : (
        <>
          <rect x="15" y="13" width="21" height="19" rx="2" fill="#222b37" />
          {[12, 26].map((y) => (
            <rect
              key={y}
              x="43"
              y={y}
              width="19"
              height="10"
              rx="1"
              fill="#bdcacf"
            />
          ))}
          {Array.from({ length: 9 }, (_, i) => (
            <rect
              key={i}
              x={12 + i * 3.4}
              y={36}
              width={2}
              height={6}
              fill="#edbc55"
            />
          ))}
        </>
      )}
    </svg>
  );
}

type Props = { design: ModelDesign; change: (d: ModelDesign) => void };
const keyOf = (w: Lead) => plugKey(w.from, w.to);
function reference(d: ModelDesign): Lead[] {
  if (d.rig !== "stride-v1") return d.links ?? [];
  const map = strideCircuit(d);
  return Array.from(map.bundles.keys(), (k) => {
    const [from, to] = k.split("-");
    const color: Lead["color"] =
      to.endsWith("P") || ["INPUT", "VIN", "CIN", "GPW"].includes(to)
        ? "red"
        : to.startsWith("M")
          ? "violet"
          : "green";
    return { from, to, color };
  });
}
const pages = [
  "Controller",
  "Left leg",
  "Right leg",
  "Left arm",
  "Right arm",
  "All",
];
export default function ModelWiring({ design: d, change }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [size, resize] = useState({ w: 1, h: 1 });
  const [pan, move] = useState({ x: 0, y: 0 }),
    [zoom, scale] = useState(1);
  const [page, show] = useState(d.rig === "stride-v1" ? 0 : 5);
  const [selected, pick] = useState<string>();
  const [start, pen] = useState<string>();
  const [cursor, aim] = useState<LayoutPoint>();
  const [note, say] = useState("");
  const [color, tint] = useState<keyof typeof colors>("blue");
  const [add, form] = useState(!d.items.some((p) => p.contacts?.length));
  const [target, choose] = useState(0),
    [port, enter] = useState("");
  const [focus, filter] = useState(-1);
  const drag = useRef<
    | { x: number; y: number; port?: string; pan: LayoutPoint; moved?: boolean }
    | undefined
  >(undefined);
  const [base] = useState<Lead[]>(() => reference(d));
  const circuit = useMemo(
    () => (d.rig === "stride-v1" ? strideCircuit(d) : undefined),
    [d],
  );
  const all = d.links ?? [];
  const known = new Map(base.map((w) => [keyOf(w), w] as const));
  const links = new Map(all.map((w) => [keyOf(w), w]));
  const graph = [...base, ...all.filter((w) => !known.has(keyOf(w)))];
  const subset = graph.filter((w) => {
    if (!circuit || page === 5) return true;
    const motor = /^M(\d+)P?$/.exec(w.to);
    if (!motor) return page === 0;
    const n = Number(motor[1]);
    return (n <= 6 ? 1 : n <= 12 ? 2 : n < 16 || n === 19 ? 3 : 4) === page;
  });
  const visible = new Set(subset.flatMap((w) => [w.from, w.to]));
  const data =
    page === 5
      ? d
      : {
          ...d,
          items: d.items.map((p) => ({
            ...p,
            contacts: p.contacts?.filter((c) => visible.has(c.id)),
          })),
        };
  const { boxes, plugs, w, h } = layoutWiring(data, subset, focus);
  const factor = Math.min(1.38, size.w / w, size.h / h) * zoom;
  const x = size.w / 2 + pan.x - (w * factor) / 2,
    y = size.h / 2 + pan.y;
  const cable = graph.find((w) => keyOf(w) === selected);
  const connected = !!selected && links.has(selected);
  const pins = circuit?.wires.filter((p) => selected === plugKey(p.from, p.to));
  const lost = circuit?.channels.filter((c) => c.open.length);
  function cancel() {
    pick(undefined);
    pen(undefined);
    aim(undefined);
    say("");
  }
  function fit() {
    move({ x: 0, y: 0 });
    scale(1);
  }
  useEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(() =>
      resize({ w: el.clientWidth, h: el.clientHeight }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  function patch(w: Lead, remove = false) {
    const key = keyOf(w);
    try {
      if (!remove && circuit && !known.has(key))
        throw Error(
          "Those ports do not match this wiring plan. Choose the marked socket.",
        );
      change(wireModel(d, w, remove));
      pick(key);
      pen(undefined);
      aim(undefined);
      say((remove ? "Unplugged " : "Linked ") + w.from + " ↔ " + w.to);
    } catch (e) {
      say((e as Error).message);
    }
  }
  function terminal(id: string, from = start) {
    if (!from) {
      cancel();
      pen(id);
      return;
    }
    if (id === from) {
      cancel();
      return;
    }
    const key = plugKey(id, from);
    if (links.has(key)) {
      cancel();
      pick(key);
      return;
    }
    patch(known.get(key) ?? { from, to: id, color });
  }
  function addPort() {
    const id = port.trim().toUpperCase(),
      p = d.items[target];
    if (
      !p ||
      !/^[A-Z0-9]{1,5}$/.test(id) ||
      d.items.some((m) => m.contacts?.some((c) => c.id === id))
    ) {
      say("Use a unique port name with 1 to 5 letters or digits.");
      return;
    }
    const current = p.contacts ?? [];
    if (current.length >= 40) {
      say("This part already has 40 ports.");
      return;
    }
    const offset: [number, number, number] = [0, 0, p.size[2] / 2];
    change({
      ...d,
      items: d.items.map((m, i) =>
        i === target ? { ...p, contacts: [...current, { id, offset }] } : m,
      ),
    });
    form(false);
    enter("");
    filter(-1);
    show(5);
    cancel();
    fit();
  }
  function here(e: React.PointerEvent) {
    const r = host.current!.getBoundingClientRect();
    return {
      x: (e.clientX - r.left - x) / factor,
      y: (e.clientY - r.top - y) / factor,
    };
  }
  function zoomTo(z: number) {
    scale(Math.max(0.55, Math.min(8, z)));
  }
  const src = start && plugs.get(start);
  return (
    <section className="model-studio" aria-label="Wiring editor">
      <div className="design-bar border-b">
        {circuit &&
          pages.map((p, i) => (
            <button
              key={p}
              data-commons-details=""
              aria-pressed={page === i && focus < 0}
              onClick={() => {
                show(i);
                filter(-1);
                fit();
                cancel();
              }}
            >
              {p}
            </button>
          ))}
        <select
          value={focus}
          aria-label="Wiring focus"
          onChange={(e) => {
            filter(+e.target.value);
            show(5);
            fit();
            cancel();
          }}
        >
          <option value={-1}>Trace a part</option>
          {d.items.map(
            (p, i) =>
              !!p.contacts?.length && (
                <option key={i} value={i}>
                  {p.name}
                </option>
              ),
          )}
        </select>
        {!circuit && (
          <button onClick={() => form(!add)} aria-pressed={add}>
            <Plus size={14} />
            Port
          </button>
        )}
        <div className="ml-auto flex">
          <button
            data-commons-details=""
            aria-label="Zoom out"
            onClick={() => zoomTo(zoom / 1.25)}
          >
            <Minus size={14} />
          </button>
          <button data-commons-details="" aria-label="Fit wiring" onClick={fit}>
            <Focus size={14} />
          </button>
          <button
            data-commons-details=""
            aria-label="Zoom in"
            onClick={() => zoomTo(zoom * 1.25)}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>
      {add && (
        <div className="design-bar border-b">
          <select
            aria-label="Part for port"
            value={target}
            onChange={(e) => choose(+e.target.value)}
          >
            {d.items.map((p, i) => (
              <option key={i} value={i}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            value={port}
            aria-label="Port ID"
            placeholder="GND"
            maxLength={5}
            style={{ width: 78 }}
            onChange={(e) => enter(e.target.value)}
          />
          <button onClick={addPort} disabled={!port.trim()}>
            Add port
          </button>
          <button aria-label="Close ports" onClick={() => form(false)}>
            <X size={14} />
          </button>
        </div>
      )}
      <div
        className="harness"
        ref={host}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
          if (
            (e.key === "Backspace" || e.key === "Delete") &&
            cable &&
            connected
          ) {
            e.preventDefault();
            e.stopPropagation();
            patch(cable, true);
          }
        }}
        onPointerDown={(e) => {
          if (e.button || !e.isPrimary) return;
          const el = (e.target as Element).closest<HTMLElement>("[data-port]");
          if ((e.target as Element).closest("[data-lead]")) return;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            pan,
            port: el?.dataset.port,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const g = drag.current;
          if (!g) {
            if (start) aim(here(e));
            return;
          }
          const dx = e.clientX - g.x,
            dy = e.clientY - g.y;
          if (!g.moved && Math.hypot(dx, dy) < 4) return;
          g.moved = true;
          if (g.port) {
            pen(g.port);
            aim(here(e));
          } else move({ x: g.pan.x + dx, y: g.pan.y + dy });
        }}
        onPointerCancel={() => {
          drag.current = undefined;
          cancel();
        }}
        onPointerUp={(e) => {
          const g = drag.current;
          drag.current = undefined;
          if (!g) return;
          if (g.port) {
            const socket = document
              .elementFromPoint(e.clientX, e.clientY)
              ?.closest<HTMLElement>("[data-port]")?.dataset.port;
            if (!g.moved) terminal(g.port);
            else if (socket) terminal(socket, g.port);
            else cancel();
          } else if (!g.moved) cancel();
        }}
      >
        <div
          style={{
            transform: `translate(${x}px,${y}px) scale(${factor})`,
            transformOrigin: "0 0",
            position: "absolute",
          }}
        >
          {boxes.map(({ x, y, h, index, part, left, right }) => (
            <div
              className="wire-module"
              key={index}
              style={{ left: x, top: y, height: h }}
              title={part.name}
            >
              <strong>{part.name}</strong>
              <Symbol kind={part.detail} />
              {[left, right].map((side, k) =>
                side.map((id) => {
                  const inPort = !k && right.includes(id);
                  const point = plugs.get(inPort ? "in:" + id : id)!;
                  const active = id === start;
                  const match =
                    start && (!circuit || known.has(plugKey(id, start)));
                  const wired = all.some((w) =>
                    inPort ? w.to === id : w.from === id || w.to === id,
                  );
                  return (
                    <button
                      key={k + id}
                      data-port={id}
                      data-commons-details=""
                      aria-label={"Port " + id + (inPort ? " input" : "")}
                      className={k ? "wire-right" : "wire-left"}
                      style={{ top: point.y - y }}
                      aria-pressed={active}
                      data-match={match || undefined}
                      data-open={!wired || undefined}
                      onClick={(e) => {
                        if (e.detail === 0) terminal(id);
                      }}
                    >
                      {id}
                    </button>
                  );
                }),
              )}
            </div>
          ))}
          <svg
            className="wire-lines"
            width={w}
            height={h}
            style={{ top: -h / 2 }}
            viewBox={`0 ${-h / 2} ${w} ${h}`}
          >
            {subset.map((w) => {
              const key = keyOf(w),
                link = links.get(key);
              const a = plugs.get(w.from),
                b = plugs.get("in:" + w.to) ?? plugs.get(w.to);
              if (!a || !b) return null;
              const dx = Math.max(36, (b.x - a.x) * 0.52);
              const path = `M${a.x} ${a.y}C${a.x + dx} ${a.y},${b.x - dx} ${b.y},${b.x} ${b.y}`;
              return (
                <g
                  key={key}
                  data-lead={key}
                  onClick={() => {
                    cancel();
                    pick(key);
                  }}
                >
                  <path
                    d={path}
                    strokeWidth={18}
                    stroke="transparent"
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                  />
                  <path
                    d={path}
                    strokeWidth={selected === key ? 11 : 7}
                    stroke={
                      selected === key ? "#78ceff" : "var(--design-paper,white)"
                    }
                  />
                  <path
                    d={path}
                    strokeWidth={4}
                    strokeDasharray={link ? undefined : "6 8"}
                    stroke={link ? colors[link.color ?? "blue"] : "#a7a9af"}
                  />
                </g>
              );
            })}
            {src && cursor && (
              <path
                d={`M${src.x} ${src.y}L${cursor.x} ${cursor.y}`}
                strokeWidth={3}
                stroke={colors[color]}
                strokeDasharray="7 4"
              />
            )}
          </svg>
        </div>
        {!boxes.length && (
          <p className="p-6">Add a named port to two parts to start wiring.</p>
        )}
      </div>
      <div className="design-bar border-t">
        <select
          aria-label="Cable"
          value={selected ?? ""}
          onChange={(e) => {
            cancel();
            pick(e.target.value || undefined);
          }}
        >
          <option value="">Choose a cable</option>
          {subset.map((w) => (
            <option key={keyOf(w)} value={keyOf(w)}>
              {w.from} ↔ {w.to}
              {links.has(keyOf(w)) ? "" : " · open"}
            </option>
          ))}
        </select>
        {cable && (
          <button
            data-commons-details=""
            onClick={() => patch(cable, connected)}
          >
            {connected ? (
              <>
                <Unplug size={14} />
                Unplug
              </>
            ) : (
              <>
                <Plug size={14} />
                Reattach
              </>
            )}
          </button>
        )}
        {connected || !circuit ? (
          <select
            aria-label="Wire color"
            value={selected ? (links.get(selected)?.color ?? "blue") : color}
            onChange={(e) => {
              const value = e.target.value as keyof typeof colors;
              tint(value);
              if (cable && connected)
                change({
                  ...d,
                  links: all.map((w) =>
                    selected === keyOf(w) ? { ...w, color: value } : w,
                  ),
                });
            }}
          >
            {Object.keys(colors).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        ) : null}
        {start && <button onClick={cancel}>Cancel</button>}
        <span data-commons-simulation="virtual">
          {note ||
            (start
              ? "From " + start + " · choose a second port"
              : "Select a cable or drag between ports")}
        </span>
      </div>
      <div className="border-t p-2 text-xs" data-commons-simulation="virtual">
        {circuit
          ? Array.from(circuit.bundles.values()).filter(Boolean).length +
            "/" +
            circuit.bundles.size +
            " cables · " +
            (lost?.length
              ? lost.map((c) => c.ref).join(", ") + " offline"
              : "20 joint paths linked")
          : all.length +
            (all.length === 1 ? " cable" : " cables") +
            " · Layout only"}
        {pins?.length
          ? " · " +
            pins.map((w) => w.a + " → " + w.b + " (" + w.net + ")").join(" · ")
          : ""}
      </div>
    </section>
  );
}
