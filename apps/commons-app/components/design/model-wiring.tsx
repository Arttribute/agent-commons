"use client";
import { useMemo, useRef, useState, useEffect } from "react";
import { ElectronicLibrary, Reference } from "./electronic-library";
import {
  traceElectronics,
  resolveParts,
  roleNames,
  attachmentError,
  mates,
  type Part,
} from "@/lib/electronics";
import {
  Focus,
  Minus,
  Plus,
  Unplug,
  Plug,
  X,
  Library,
  Activity,
  Settings2,
  Blocks,
} from "lucide-react";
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

function Symbol({ part, signal }: { part: Part; signal?: number }) {
  const kind = part.detail,
    device = part.device?.kind;
  if (
    device === "servo" ||
    device === "motor" ||
    device === "driver" ||
    device === "receiver" ||
    device === "esc" ||
    device === "controller" ||
    device === "flight" ||
    device === "camera" ||
    device === "supply" ||
    device === "battery"
  )
    return <BoardIcon part={part} signal={signal} />;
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

type Props = {
  local?: boolean;
  design: ModelDesign;
  change: (d: ModelDesign) => void;
};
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
export default function ModelWiring({ design, change, local }: Props) {
  const d = useMemo(() => resolveParts(design), [design]);
  const live = useMemo(() => traceElectronics(d), [d]);
  const [dialog, open] = useState<"add" | "save" | number>();
  const [test, testing] = useState(false);
  const [channel, tune] = useState(1);
  const [drive, setDrive] = useState(0);
  const [source, power] = useState(true);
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
  const intact = base.filter(
    (w) => live.ports.has(w.from) && live.ports.has(w.to),
  );
  const known = new Map(intact.map((w) => [keyOf(w), w] as const));
  const links = new Map(all.map((w) => [keyOf(w), w]));
  const graph = [...intact, ...all.filter((w) => !known.has(keyOf(w)))];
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
  const wired = subset.map((w) => {
    const from = live.ports.get(w.from)?.role,
      to = live.ports.get(w.to)?.role;
    return to && mates[to] && to !== from
      ? { ...w, from: w.to, to: w.from }
      : w;
  });
  const { boxes, plugs, w, h } = layoutWiring(data, wired, focus);
  useEffect(() => {
    if (focus >= 0 && !d.items[focus]?.contacts?.length) {
      filter(-1);
      fit();
    }
    if (selected && !graph.some((w) => keyOf(w) === selected)) pick(undefined);
    pen(undefined);
    aim(undefined);
    say("");
  }, [d]);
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
  const touches = useRef(new Map<number, LayoutPoint>());
  const pinch = useRef<
    | { center: LayoutPoint; distance: number; zoom: number; pan: LayoutPoint }
    | undefined
  >(undefined);
  const channels = Array.from(
    new Set(
      [...live.ports.values()].map((p) => p.channel ?? 0).filter(Boolean),
    ),
  ).sort((a, b) => a - b);
  const selectedChannel = channels.includes(channel) ? channel : channels[0];
  function zoomTo(
    z: number,
    origin = { x: 0, y: 0 },
    target = origin,
    base = { zoom, pan },
  ) {
    const next = Math.max(0.55, Math.min(14, z)),
      ratio = next / base.zoom;
    move({
      x: target.x + (base.pan.x - origin.x) * ratio,
      y: target.y + (base.pan.y - origin.y) * ratio,
    });
    scale(next);
  }
  function measure() {
    const [a, b] = Array.from(touches.current.values());
    const rect = host.current!.getBoundingClientRect();
    return {
      center: {
        x: (a.x + b.x) / 2 - rect.left - rect.width / 2,
        y: (a.y + b.y) / 2 - rect.top - rect.height / 2,
      },
      distance: Math.max(2, Math.hypot(a.x - b.x, a.y - b.y)),
      zoom,
      pan,
    };
  }
  useEffect(() => {
    const el = host.current!;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomTo(
        zoom *
          Math.exp(
            -Math.max(
              -0.32,
              Math.min(0.32, e.deltaY * (e.ctrlKey ? 0.012 : 0.0025)),
            ),
          ),
        {
          x: e.clientX - rect.left - rect.width / 2,
          y: e.clientY - rect.top - rect.height / 2,
        },
      );
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, [zoom, pan]);
  const src = start && plugs.get(start);
  return (
    <section className="model-studio" aria-label="Wiring editor">
      {dialog !== undefined && (
        <ElectronicLibrary
          mode={dialog}
          focus={focus}
          local={local}
          model={d}
          close={() => open(undefined)}
          apply={(next) => {
            change(next);
            open(undefined);
            filter(-1);
            show(5);
            fit();
            cancel();
            form(false);
          }}
        />
      )}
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
        {!circuit && (
          <>
            <button data-commons-details="" onClick={() => open("add")}>
              <Blocks size={15} /> Components
            </button>
            {!!live.devices.length && (
              <button
                data-commons-details=""
                aria-pressed={test}
                onClick={() => {
                  testing(!test);
                  setDrive(0);
                }}
              >
                <Activity size={15} />
                Test
              </button>
            )}
            {!local && live.ports.size > 0 && (
              <button onClick={() => open("save")}>
                <Library size={15} />
                Save module
              </button>
            )}
          </>
        )}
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
        {!circuit && focus >= 0 && (
          <button data-commons-details="" onClick={() => open(focus)}>
            <Settings2 size={15} />
            Edit pins
          </button>
        )}
        {!circuit && (
          <button onClick={() => form(!add)} aria-pressed={add}>
            <Plus size={14} />
            Port
          </button>
        )}
        <div className="ml-auto flex wire-zoom">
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
      {test && (
        <div className="design-bar design-trace wire-test border-b">
          <button
            data-commons-details=""
            aria-pressed={source}
            onClick={() => power(!source)}
          >
            {source ? "Power on" : "Power off"}
          </button>
          <select
            aria-label="Test channel"
            disabled={!channels.length}
            value={selectedChannel ?? ""}
            onChange={(e) => {
              tune(+e.target.value);
              setDrive(0);
            }}
          >
            {channels.length ? (
              channels.map((n) => (
                <option key={n} value={n}>
                  {live.channelName(n)}
                </option>
              ))
            ) : (
              <option value="">Continuity</option>
            )}
          </select>
          <input
            aria-label="Test signal"
            type="range"
            data-mechanism-control=""
            disabled={!source || !selectedChannel}
            min={-100}
            max={100}
            value={drive}
            onChange={(e) => setDrive(+e.target.value)}
          />
          <span data-commons-simulation="virtual">
            {selectedChannel ? (source ? drive : 0) + "% · " : ""}
            {source
              ? selectedChannel
                ? [...live.channels]
                    .filter(
                      ([i, c]) =>
                        c === selectedChannel &&
                        ["servo", "motor"].includes(d.items[i].device!.kind),
                    )
                    .map(([i]) => d.items[i].name)
                    .join(", ") || "No linked actuator"
                : live.active.size + " linked"
              : "Supply off"}{" "}
            · virtual continuity
          </span>
          <button
            data-commons-details=""
            onClick={() => {
              setDrive(0);
              power(true);
            }}
          >
            Neutral
          </button>
        </div>
      )}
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
          if (e.pointerType === "touch") {
            touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (touches.current.size > 1) {
              drag.current = undefined;
              cancel();
              pinch.current = measure();
              e.currentTarget.setPointerCapture(e.pointerId);
              return;
            }
          }
          if (e.button || !e.isPrimary) return;
          const el = (e.target as Element).closest<HTMLElement>("[data-port]");
          if ((e.target as Element).closest("[data-lead],[data-module]"))
            return;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            pan,
            port: el?.dataset.port,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (touches.current.has(e.pointerId))
            touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pinch.current && touches.current.size >= 2) {
            const base = pinch.current,
              next = measure();
            zoomTo(
              (base.zoom * next.distance) / base.distance,
              base.center,
              next.center,
              base,
            );
            return;
          }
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
        onPointerLeave={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId))
            touches.current.delete(e.pointerId);
        }}
        onPointerCancel={(e) => {
          touches.current.delete(e.pointerId);
          pinch.current = undefined;
          drag.current = undefined;
          cancel();
        }}
        onPointerUp={(e) => {
          touches.current.delete(e.pointerId);
          pinch.current = undefined;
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
              data-state={
                part.device
                  ? live.active.has(index) && (!test || source)
                    ? "linked"
                    : "open"
                  : undefined
              }
            >
              <strong>{part.name}</strong>
              <button
                className="wire-face"
                data-module=""
                data-commons-details=""
                aria-label={"Inspect " + part.name + " " + (index + 1)}
                title="Trace this component"
                onClick={() => {
                  filter(focus === index ? -1 : index);
                  fit();
                  cancel();
                }}
              >
                <Symbol
                  part={part}
                  signal={
                    test &&
                    source &&
                    selectedChannel &&
                    live.channels.get(index) === selectedChannel
                      ? drive
                      : undefined
                  }
                />
                {part.device && (
                  <small>
                    {test && !source ? "Power off" : live.reason(index)}
                  </small>
                )}
              </button>
              {[left, right].map((side, k) =>
                side.map((id) => {
                  const inPort = !k && right.includes(id);
                  const point = plugs.get(inPort ? "in:" + id : id)!;
                  const active = id === start;
                  const match =
                    start &&
                    id !== start &&
                    (circuit
                      ? known.has(plugKey(id, start))
                      : !attachmentError(live.ports, start, id, d.links));
                  const wired = all.some((w) =>
                    inPort ? w.to === id : w.from === id || w.to === id,
                  );
                  return (
                    <button
                      key={k + id}
                      data-port={id}
                      title={live.ports.get(id)?.pin ?? id}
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
            {wired.map((w) => {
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
              ? "From " +
                start +
                " · " +
                (live.ports.get(start)?.pin ?? "choose a second port")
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
            (live.devices.length
              ? " · " +
                live.active.size +
                "/" +
                live.devices.length +
                " devices linked" +
                (live.faults.length ? " · " + live.faults[0] : "")
              : " · Assign device and port roles for signal tests")}
        {!circuit &&
          cable &&
          [cable.from, cable.to].map((id) => {
            const c = live.ports.get(id);
            return c?.role ? (
              <span key={id}>
                {" "}
                · {id} {c.pin ?? roleNames[c.role]}
                {c.channel ? " (CH " + c.channel + ")" : ""}
              </span>
            ) : null;
          })}
        {!circuit && focus >= 0 && d.items[focus] && (
          <Reference part={d.items[focus]} />
        )}
        {pins?.length
          ? " · " +
            pins.map((w) => w.a + " → " + w.b + " (" + w.net + ")").join(" · ")
          : ""}
      </div>
    </section>
  );
}

function BoardIcon({ part, signal = 0 }: { part: Part; signal?: number }) {
  const { kind } = part.device!;
  const driver = kind === "driver" || kind === "receiver";
  const power = kind === "battery" || kind === "supply";
  const motor = kind === "motor",
    servo = kind === "servo";
  const cam = kind === "camera" || part.device?.part === "XIAO ESP32S3 Sense";
  const pins = driver
    ? kind === "driver"
      ? 16
      : 7
    : kind === "flight"
      ? 4
      : kind === "esc"
        ? 3
        : 7;
  return (
    <svg
      width="88"
      height="54"
      viewBox="0 0 88 54"
      fill="none"
      aria-hidden="true"
    >
      {power ? (
        <>
          <rect x="6" y="7" width="69" height="40" rx="7" fill={part.color} />
          <rect x="6" y="7" width="7" height="40" rx="3" fill="#192233" />
          <path d="M75 19h12m-12 15h12" stroke="#172b41" strokeWidth="4" />
          <path d="M75 19h12" stroke="#ea6944" strokeWidth="4" />
          <rect x="19" y="13" width="42" height="28" rx="3" fill="#fee0a2" />
          <path fill="#302e25" d="M39 17h9l-5 8h7L37 38l3-10h-7z" />
        </>
      ) : servo || motor ? (
        <>
          <rect x="2" y="19" width="84" height="16" rx="3" fill="#667481" />
          <circle cx="7" cy="27" r="2" fill="#0d1823" />
          <circle cx="81" cy="27" r="2" fill="#0d1823" />
          <rect
            x={servo ? 12 : 22}
            y="5"
            width={servo ? 64 : 44}
            height="44"
            rx={servo ? 6 : 22}
            fill={servo ? "#263754" : "#202429"}
          />
          {!servo &&
            Array.from({ length: 12 }, (_, i) => (
              <rect
                key={i}
                x="42"
                y="8"
                width="4"
                height="9"
                rx="1.8"
                fill="#ed914b"
                transform={"rotate(" + i * 30 + " 44 27)"}
              />
            ))}
          <g transform={"rotate(" + signal * (servo ? 0.6 : 1.8) + " 44 27)"}>
            <circle cx="44" cy="27" r={servo ? 11 : 9} fill="#f0f3ee" />
            <rect x="40" y="1" width="8" height="28" rx="4" fill="#f0f3ee" />
            <circle cx="44" cy="27" r="4" fill="#161e2e" />
            <circle cx="44" cy="6" r="1.6" fill="#1b2635" />
          </g>
        </>
      ) : (
        <>
          <rect
            x="4"
            y="4"
            width="80"
            height="46"
            rx="4"
            fill={
              driver
                ? "#174c98"
                : cam
                  ? "#184c44"
                  : kind === "esc"
                    ? "#273140"
                    : "#0e786e"
            }
          />
          {[9, 79].map((x) =>
            [9, 45].map((y) => (
              <circle
                key={x + "-" + y}
                cx={x}
                cy={y}
                r="2.25"
                stroke="#e5d498"
                strokeWidth="1.2"
                fill="#112f3a"
              />
            )),
          )}
          {Array.from({ length: pins }, (_, i) => {
            const x = 14 + (i * 60) / pins;
            return (
              <g key={i}>
                <path
                  d={"M" + x + " 39V30L44 17"}
                  stroke="#71bcb6"
                  strokeWidth=".7"
                />
                {[0, 1, 2].map((j) => (
                  <rect
                    key={j}
                    x={x}
                    y={36 + j * 3.7}
                    width="2.6"
                    height="2.6"
                    rx=".5"
                    fill={["#ffd666", "#f38752", "#c5dddf"][j]}
                  />
                ))}
              </g>
            );
          })}
          {cam ? (
            <>
              <rect x="27" y="6" width="34" height="30" rx="4" fill="#132328" />
              <circle
                cx="44"
                cy="21"
                r="12"
                stroke="#a0b7bd"
                strokeWidth="1.5"
                fill="#091629"
              />
              <circle cx="44" cy="21" r="8" fill="#23496c" />
              <circle cx="41" cy="18" r="3" fill="#acddee" />
            </>
          ) : (
            <>
              <rect x="31" y="9" width="28" height="21" rx="1" fill="#141e2c" />
              {Array.from({ length: 7 }, (_, i) => (
                <path
                  key={i}
                  d={"M" + (34 + i * 3.5) + " 7v4m0 17v4"}
                  stroke="#d3e0de"
                  strokeWidth="2"
                />
              ))}
              <rect
                x="13"
                y="10"
                width="12"
                height="14"
                rx="1"
                fill="#4bb49b"
              />
              <circle cx="19" cy="15" r="3" fill="#0c4643" />
              <circle cx="19" cy="21" r="2" fill="#0c4643" />
              <rect
                x="64"
                y="15"
                width="19"
                height="12"
                rx="2"
                fill="#b9c9d7"
              />
              <rect x="77" y="15" width="7" height="12" rx="1" fill="#e2e9ec" />
            </>
          )}
        </>
      )}
    </svg>
  );
}
