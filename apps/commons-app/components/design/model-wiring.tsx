"use client";
import { useMemo, useRef, useState, useEffect } from "react";
import { ElectronicLibrary, Reference } from "./electronic-library";
import {
  traceElectronics,
  resolveParts,
  roleNames,
  attachmentError,
  mates,
  protocol,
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

import { Hardware, BenchDefs } from "./wiring-hardware";
import { conductorList, pinChanged } from "@/lib/model-conductors";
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
    | {
        x: number;
        y: number;
        part?: number;
        port?: string;
        pan: LayoutPoint;
        moved?: boolean;
      }
    | undefined
  >(undefined);
  // Keep the last observed route of each unplugged lead visible for reattachment.
  // A repatch supersedes the previous route at either terminal.
  const [base, remember] = useState<Lead[]>(() => reference(d));
  useEffect(() => {
    if (d.rig === "stride-v1") return;
    remember((previous) => {
      const next = d.links ?? [];
      const retained = previous.filter(
        (w) =>
          live.ports.has(w.from) &&
          live.ports.has(w.to) &&
          !next.some((t) =>
            [t.from, t.to].some((p) => p === w.from || p === w.to),
          ),
      );
      return [...retained, ...next];
    });
  }, [d, live]);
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
  const graph = [
    ...intact
      .map((w) => links.get(keyOf(w)) ?? w)
      .filter(
        (w) =>
          circuit ||
          links.has(keyOf(w)) ||
          !all.some((t) =>
            [t.from, t.to].some((p) => p === w.from || p === w.to),
          ),
      ),
    ...all.filter((w) => !known.has(keyOf(w))),
  ];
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
    // Camera and USB peripherals receive their connection from a host.
    const peripheral =
      protocol(live.ports.get(w.from)) && (from === "data" || to === "data");
    return (peripheral ? from === "data" : to && mates[to] && to !== from)
      ? { ...w, from: w.to, to: w.from }
      : w;
  });
  const [placement, place] = useState<{
    index: number;
    offset: [number, number];
  }>();
  const [hover, highlight] = useState<string>();
  const layout = placement
    ? {
        ...data,
        items: data.items.map((p, i) =>
          placement.index === i ? { ...p, diagramOffset: placement.offset } : p,
        ),
      }
    : data;
  const { boxes, plugs, w, h } = layoutWiring(layout, wired, focus);
  function inspect(i: number) {
    filter(i === focus ? -1 : i);
    fit();
    cancel();
  }
  function placeOffset(
    index: number,
    dx: number,
    dy: number,
  ): [number, number] {
    const old = d.items[index].diagramOffset ?? [0, 0];
    const clamp = (v: number) =>
      Math.min(10000, Math.max(-10000, Math.round(v)));
    return [clamp(old[0] + dx), clamp(old[1] + dy)];
  }
  function locate(index: number, offset: [number, number]) {
    change({
      ...d,
      items: d.items.map((p, i) =>
        i === index ? { ...p, diagramOffset: offset } : p,
      ),
    });
  }
  function nearest(e: React.PointerEvent) {
    const q = here(e);
    let best: LayoutPoint | undefined,
      id: string | undefined,
      r = Math.min(
        25,
        Math.max(11, (e.pointerType === "touch" ? 24 : 14) / factor),
      );
    for (const [key, p] of plugs) {
      const distance = Math.hypot(p.x - q.x, p.y - q.y);
      if (distance < r) {
        r = distance;
        id = key.replace(/^in:/, "");
        best = p;
      }
    }
    return { id, point: best ?? q };
  }
  function hoverEnd(e: React.PointerEvent) {
    const { id, point } = nearest(e);
    highlight(id);
    aim(point);
  }
  function fitLayout() {
    if (!boxes.length) return fit();
    const minX = Math.min(...boxes.map((b) => b.x)) - 40,
      maxX = Math.max(...boxes.map((b) => b.x)) + 246;
    const minY = Math.min(...boxes.map((b) => b.y)) - 50,
      maxY = Math.max(...boxes.map((b) => b.y + b.h)) + 50;
    const s = Math.min(1.38, size.w / (maxX - minX), size.h / (maxY - minY));
    scale(s / Math.min(1.38, size.w / w, size.h / h));
    move({ x: ((w - minX - maxX) * s) / 2, y: (-(minY + maxY) * s) / 2 });
  }
  useEffect(() => {
    if (focus >= 0 && !d.items[focus]?.contacts?.length) {
      filter(-1);
      fit();
    }
    if (selected && !graph.some((w) => keyOf(w) === selected)) pick(undefined);
    pen(undefined);
    highlight(undefined);
    aim(undefined);
    say("");
  }, [d]);
  const factor = Math.min(1.38, size.w / w, size.h / h) * zoom;
  const x = size.w / 2 + pan.x - (w * factor) / 2,
    y = size.h / 2 + pan.y;
  const cable = graph.find((w) => keyOf(w) === selected);
  const connected = !!selected && links.has(selected);
  const cores = cable ? conductorList(cable, live.ports, circuit) : [];
  const pins = circuit?.wires.filter((p) => selected === plugKey(p.from, p.to));
  const lost = circuit?.channels.filter((c) => c.open.length);
  function cancel() {
    place(undefined);
    highlight(undefined);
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
  function movingLead(id: string) {
    if (
      circuit ||
      !live.ports.get(id)?.role ||
      live.ports.get(id)?.role === "bus"
    )
      return;
    return all.find((w) => w.from === id || w.to === id);
  }
  function matchTarget(from: string, id: string) {
    if (from === id) return false;
    if (circuit) return known.has(plugKey(id, from));
    const wire = movingLead(from);
    if (!wire) return !attachmentError(live.ports, from, id, d.links);
    const far = wire.from === from ? wire.to : wire.from;
    return (
      id === far ||
      !attachmentError(
        live.ports,
        far,
        id,
        all.filter((w) => w !== wire),
      )
    );
  }
  function terminal(id: string, from = start) {
    highlight(undefined);
    if (!from) {
      cancel();
      const linked = all.filter((w) => w.from === id || w.to === id);
      if (linked.length === 1) pick(keyOf(linked[0]));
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
    // Drag an occupied endpoint onto another compatible terminal to
    // repatch the far end in a single undoable operation.
    if (!circuit) {
      const wire = movingLead(from);
      if (wire) {
        const next = {
          ...wire,
          from: wire.from === from ? id : wire.from,
          to: wire.to === from ? id : wire.to,
        };
        try {
          change(wireModel(wireModel(d, wire, true), next));
          cancel();
          pick(keyOf(next));
        } catch (err) {
          say((err as Error).message);
        }
        return;
      }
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
      <BenchDefs />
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
        {d.items.some((p) => p.diagramOffset) && (
          <button
            data-commons-details=""
            onClick={() => {
              change({
                ...d,
                items: d.items.map((p) => ({ ...p, diagramOffset: undefined })),
              });
              fit();
            }}
          >
            Auto layout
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
          <button
            data-commons-details=""
            aria-label="Fit wiring"
            onClick={fitLayout}
          >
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
          if ((e.target as Element).closest("[data-lead]")) return;
          const index = (e.target as Element).closest<HTMLElement>(
            "[data-module]",
          )?.dataset.module;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            pan,
            part: index !== undefined ? +index : undefined,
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
            if (start) hoverEnd(e);
            return;
          }
          const dx = e.clientX - g.x,
            dy = e.clientY - g.y;
          if (!g.moved && Math.hypot(dx, dy) < 4) return;
          g.moved = true;
          if (g.port) {
            pen(g.port);
            hoverEnd(e);
          } else if (g.part !== undefined) {
            place({
              index: g.part,
              offset: placeOffset(g.part, dx / factor, dy / factor),
            });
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
            const socket = nearest(e).id;
            if (!g.moved) terminal(g.port);
            else if (socket) terminal(socket, g.port);
            else cancel();
          } else if (g.part !== undefined) {
            place(undefined);
            if (!g.moved) inspect(g.part);
            else
              locate(
                g.part,
                placeOffset(
                  g.part,
                  (e.clientX - g.x) / factor,
                  (e.clientY - g.y) / factor,
                ),
              );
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
                data-module={index}
                data-commons-details=""
                aria-label={"Inspect " + part.name + " " + (index + 1)}
                title="Drag to move · Click to trace"
                onClick={(e) => {
                  if (e.detail === 0) inspect(index);
                }}
                onKeyDown={(e) => {
                  if (
                    ![
                      "ArrowUp",
                      "ArrowDown",
                      "ArrowLeft",
                      "ArrowRight",
                    ].includes(e.key)
                  )
                    return;
                  e.preventDefault();
                  const n = e.shiftKey ? 24 : 4;
                  locate(
                    index,
                    placeOffset(
                      index,
                      e.key === "ArrowLeft"
                        ? -n
                        : e.key === "ArrowRight"
                          ? n
                          : 0,
                      e.key === "ArrowUp" ? -n : e.key === "ArrowDown" ? n : 0,
                    ),
                  );
                }}
              >
                <Hardware
                  part={part}
                  height={h}
                  powered={live.active.has(index) && (!test || source)}
                  pads={[left, right].flatMap((side, k) =>
                    side.map((id) => {
                      const p = plugs.get(
                        !k && right.includes(id) ? "in:" + id : id,
                      )!;
                      return { id, x: p.x - x, y: p.y - y, right: k === 1 };
                    }),
                  )}
                  signal={
                    test &&
                    source &&
                    selectedChannel &&
                    live.channels.get(index) === selectedChannel
                      ? drive
                      : undefined
                  }
                />
              </button>
              {part.device &&
                (test || focus === index || !live.active.has(index)) && (
                  <small>
                    {test && !source ? "Power off" : live.reason(index)}
                  </small>
                )}
              {[left, right].map((side, k) =>
                side.map((id) => {
                  const inPort = !k && right.includes(id);
                  const point = plugs.get(inPort ? "in:" + id : id)!;
                  const active = id === start;
                  const match = start && matchTarget(start, id);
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
                      style={{ top: point.y - y, left: point.x - x }}
                      aria-pressed={active}
                      data-match={match || undefined}
                      data-open={!wired || undefined}
                      data-hover={hover === id || undefined}
                      onClick={(e) => {
                        if (e.detail === 0) terminal(id);
                      }}
                    >
                      <span>{id}</span>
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
                    strokeDasharray={
                      link ? (link.openPins?.length ? "9 5" : undefined) : "6 8"
                    }
                    stroke={
                      link?.openPins?.length
                        ? "#ca643a"
                        : link
                          ? colors[link.color ?? "blue"]
                          : "#a7a9af"
                    }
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
      {cable && connected && cores.length > 1 && (
        <div
          className="design-bar border-t wire-cores"
          role="group"
          aria-label="Connector pins"
        >
          <span>
            {cable.from} ↔ {cable.to}
          </span>
          {cores.map((pin, i) => {
            const joined = !cable.openPins?.includes(i + 1);
            return (
              <button
                key={i}
                data-commons-details=""
                aria-label={(joined ? "Disconnect " : "Connect ") + pin.name}
                title={pin.source + " → " + pin.target}
                aria-pressed={joined}
                onClick={() =>
                  change({
                    ...d,
                    links: all.map((w) =>
                      keyOf(w) === selected ? pinChanged(w, i + 1, !joined) : w,
                    ),
                  })
                }
              >
                {joined ? <Plug size={13} /> : <Unplug size={13} />} {pin.name}
              </button>
            );
          })}
          <span data-commons-simulation="virtual">
            {cable.openPins?.length
              ? cable.openPins.length + " open"
              : "All connected"}
          </span>
        </div>
      )}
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
              {links.has(keyOf(w)) && !w.openPins?.length ? "" : " · open"}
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
            pins
              .map(
                (w) =>
                  w.a +
                  " → " +
                  w.b +
                  " (" +
                  w.net +
                  (w.ok ? "" : " · open") +
                  ")",
              )
              .join(" · ")
          : ""}
      </div>
    </section>
  );
}
