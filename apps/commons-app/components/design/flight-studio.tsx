"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  ChevronLeft,
  Pause,
  Play,
  RotateCcw,
  Download,
  SlidersHorizontal,
} from "lucide-react";
import type { ModelDesign } from "@/lib/designs";
import {
  advance,
  airframe,
  stepTime,
  trimmed,
  type FlightState,
  type Frame,
  type Launch,
  type Pilot,
  type FlightSpec,
} from "../../../commons-courses/components/code-lab/flight-dynamics";
import {
  airfield,
  type FlightView,
} from "../../../commons-courses/components/code-lab/flight-scene";
import { flightWiring } from "@/lib/electronics";
import "./flight-studio.css";

type Props = {
  design: ModelDesign;
  exit: () => void;
  change: (model: ModelDesign) => void;
};
const round = (x: number) => +x.toFixed(2);
type Axis = Exclude<keyof Pilot, "failed" | "powerLoss">;
const axes: [Axis, string, number, number, string][] = [
  ["throttle", "Throttle", 0, 100, "%"],
  ["roll", "Roll", -22, 22, "°"],
  ["pitch", "Pitch", -20, 20, "°"],
  ["yaw", "Yaw", -25, 25, "°"],
  ["flaps", "Flaps", 0, 25, "°"],
  ["wind", "Crosswind", -12, 12, " m/s"],
];
function configure(design: ModelDesign, spec: FlightSpec) {
  try {
    return { f: airframe(design, spec, flightWiring(design)) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Check the assembly." };
  }
}
export default function FlightStudio({ design, exit, change }: Props) {
  const spec = design.flight!;
  const result = useMemo(() => configure(design, spec), [design, spec]);
  return (
    <section className="flight-studio">
      <div className="design-bar border-b">
        <button data-commons-details="" onClick={exit}>
          <ChevronLeft size={14} />
          Editor
        </button>
        <strong>Flight</strong>
        <span className="flight-muted" data-commons-simulation="virtual">
          {result.f?.fault
            ? "Check circuit · " +
              result.f.enabled.filter(Boolean).length +
              "/" +
              result.f.enabled.length +
              " motors linked · untrimmed launch"
            : "Simulation only"}
        </span>
      </div>
      {result.f ? (
        <Simulator
          key={JSON.stringify(design)}
          f={result.f}
          design={design}
          change={change}
        />
      ) : (
        <p role="status" className="m-auto p-6">
          {result.error}
        </p>
      )}
    </section>
  );
}
function initialReading(f: Frame, s: FlightState) {
  const sample = {
    ...s,
    pos: s.pos.clone(),
    orientation: s.orientation.clone(),
    rates: s.rates.clone(),
    vel: s.vel.clone(),
    motors: [...s.motors],
  };
  advance(f, sample);
  return reading({
    ...s,
    alpha: sample.alpha,
    load: sample.load,
    thrust: sample.thrust,
    lift: sample.lift,
    power: sample.power,
    stalled: sample.stalled,
  });
}
function reading(s: FlightState) {
  return {
    clock: s.time.toFixed(1),
    height: s.pos.y.toFixed(1),
    speed: s.airSpeed.toFixed(1),
    vertical: s.vel.y.toFixed(1),
    lift: s.lift.toFixed(1),
    alpha: s.alpha.toFixed(1),
    thrust: s.thrust.toFixed(1),
    power: s.power.toFixed(1),
    load: s.load.toFixed(2),
    energy: round(s.energy / 3600),
    status:
      s.contact ||
      (s.stalled
        ? "Stalled"
        : s.energy <= 0
          ? "Battery depleted"
          : s.pilot.powerLoss
            ? "Power cut"
            : s.pilot.failed >= 0
              ? "Motor out"
              : ""),
  };
}
function Track({
  rows,
  plan,
  pos,
}: {
  rows: string[];
  plan: boolean;
  pos: FlightState["pos"];
}) {
  const path = rows.slice(-1200).map((row) => {
    const [, x, y, z] = row.split(",").map(Number);
    return [z, plan ? x : y];
  });
  path.push([pos.z, plan ? pos.x : pos.y]);
  const x = path.map((p) => p[0]),
    y = path.map((p) => p[1]);
  const left = Math.min(0, ...x),
    right = Math.max(left + 10, ...x);
  const bottom = plan ? Math.min(-5, ...y) : 0,
    top = Math.max(bottom + 10, ...y);
  const sx = (v: number) => 65 + (480 * (v - left)) / (right - left);
  const sy = (v: number) => 254 - (186 * (v - bottom)) / (top - bottom);
  return (
    <svg
      className="flight-track"
      viewBox="0 0 600 320"
      aria-label={
        plan ? "Ground track in metres" : "Altitude profile in metres"
      }
    >
      {Array.from({ length: 5 }, (_, i) => (
        <g key={i} fill="currentColor">
          <path
            d={`M65 ${254 - i * 46.5}h480 M${65 + 120 * i} 68v186`}
            fill="none"
            stroke="currentColor"
            opacity=".13"
          />
          <text x="56" y={258 - i * 46.5} textAnchor="end">
            {round(bottom + ((top - bottom) * i) / 4)}
          </text>
          <text x={65 + 120 * i} y="274" textAnchor="middle">
            {round(left + ((right - left) * i) / 4)}
          </text>
        </g>
      ))}
      <text x="65" y="54" fill="currentColor">
        {plan ? "Lateral position" : "Altitude"} (m)
      </text>
      <text x="306" y="300" textAnchor="middle" fill="currentColor">
        Downrange (m) · Last 60 s
      </text>
      <polyline
        points={path.map(([a, b]) => sx(a) + "," + sy(b)).join(" ")}
        fill="none"
        stroke="#119f90"
        strokeWidth="2.5"
      />
      <circle
        cx={sx(pos.z)}
        cy={sy(plan ? pos.x : pos.y)}
        r="5"
        fill="#fa773f"
      />
    </svg>
  );
}
function Simulator({
  f,
  design,
  change,
}: {
  f: Frame;
  design: ModelDesign;
  change: Props["change"];
}) {
  const base: Launch = f.quad ? "Hover" : "Cruise";
  const state = useRef<FlightState | null>(null);
  if (!state.current) state.current = trimmed(f, base);
  const [r, set] = useState(() => initialReading(f, state.current!));
  const [pilot, show] = useState(() => ({ ...state.current!.pilot }));
  const [run, running] = useState(false);
  const [projection, project] = useState<"Profile" | "Plan">();
  const [view, look] = useState<FlightView>("Orbit");
  const [setup, tune] = useState(false);
  const [error, fail] = useState("");
  const [slow, slowDown] = useState(false);
  const [scene, choose] = useState<Launch>(base);
  const [live, viewState] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<ReturnType<typeof airfield> | null>(null);
  const tail = useRef<string[]>([]);
  const active = useRef(false),
    rate = useRef(1),
    camera = useRef(view);
  const rest = useRef({ ...state.current.pilot });
  const held = useRef(new Set<string>());
  function play(v: boolean) {
    active.current = v;
    running(v);
  }
  function start(mode: Launch) {
    const s = trimmed(f, mode);
    state.current = s;
    rest.current = { ...s.pilot };
    show({ ...s.pilot });
    set(initialReading(f, s));
    choose(mode);
    tail.current = [];
    held.current.clear();
    play(false);
  }
  function drive(p: Partial<Pilot>) {
    Object.assign(state.current!.pilot, p);
    show({ ...state.current!.pilot });
  }
  useEffect(() => {
    if (!canvas.current) return;
    let disposed = false;
    try {
      field.current = airfield(canvas.current, design, f);
    } catch {
      fail("Flight requires WebGL 2. Return to the editor to view the design.");
      return;
    }
    const heldKeys = held.current;
    let last = 0,
      remainder = 0,
      frame = 0,
      reported = 0,
      sampled = -1,
      dirty = true;
    const redraw = () => {
      dirty = true;
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas.current);
    canvas.current.addEventListener("pointermove", redraw);
    canvas.current.addEventListener("wheel", redraw);
    const surface = canvas.current;
    const pause = () => {
      heldKeys.clear();
      play(false);
      drive({
        roll: rest.current.roll,
        pitch: rest.current.pitch,
        yaw: rest.current.yaw,
      });
    };
    const hide = () => {
      if (document.hidden) pause();
      last = 0;
    };
    document.addEventListener("visibilitychange", hide);
    const release = () => {
      if (heldKeys.size) {
        heldKeys.clear();
        drive({
          roll: rest.current.roll,
          pitch: rest.current.pitch,
          yaw: rest.current.yaw,
        });
      }
    };
    window.addEventListener("blur", release);
    function animate(time: number) {
      if (disposed) return;
      const s = state.current!;
      const dt = last ? Math.min(0.1, (time - last) / 1000) : 0;
      last = time;
      if (active.current) {
        const delta =
          Number(heldKeys.has("KeyW")) - Number(heldKeys.has("KeyS"));
        if (delta)
          s.pilot.throttle = Math.min(
            100,
            Math.max(0, s.pilot.throttle + delta * 32 * dt),
          );
        remainder += dt * rate.current;
        while (remainder >= stepTime && !s.contact) {
          advance(f, s);
          remainder -= stepTime;
          if (s.time < sampled) sampled = -1;
          if (s.time - sampled >= 0.05) {
            sampled = s.time;
            const p = s.pilot;
            tail.current.push(
              [
                s.time,
                ...s.pos.toArray(),
                ...s.vel.toArray(),
                ...s.orientation.toArray(),
                ...s.rates.toArray(),
                s.airSpeed,
                s.alpha,
                s.thrust,
                s.lift,
                s.load,
                s.power,
                s.energy,
                p.throttle,
                p.roll,
                p.pitch,
                p.yaw,
                p.flaps,
                p.wind,
                Number(p.powerLoss),
                p.failed,
              ]
                .map((n) => +n.toFixed(5))
                .join(","),
            );
            if (tail.current.length > 12000) tail.current.splice(0, 500);
          }
        }
        if (s.contact) {
          remainder = 0;
          play(false);
        }
        if (time - reported > 85 || s.contact) {
          set(reading(s));
          reported = time;
          if (delta) show({ ...s.pilot });
        }
        dirty = true;
      }
      if (dirty) {
        field.current?.draw(s, camera.current);
        dirty = false;
      }
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    viewState(true);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      field.current?.dispose();
      field.current = null;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("blur", release);
      surface.removeEventListener("pointermove", redraw);
      surface.removeEventListener("wheel", redraw);
    };
  }, [design, f]);
  useEffect(() => {
    camera.current = view;
    field.current?.draw(state.current!, view);
  }, [pilot, view, scene, live]);
  function keys(e: React.KeyboardEvent, down: boolean) {
    if (e.target !== canvas.current) return;
    if (e.code === "Space") {
      e.preventDefault();
      if (down && !e.repeat) play(!active.current);
      return;
    }
    if (
      ![
        "KeyW",
        "KeyS",
        "KeyA",
        "KeyD",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
      ].includes(e.code)
    )
      return;
    e.preventDefault();
    const h = held.current;
    if (down) h.add(e.code);
    else h.delete(e.code);
    const pair = (l: string, r: string) => Number(h.has(r)) - Number(h.has(l));
    drive({
      roll: rest.current.roll + pair("ArrowLeft", "ArrowRight") * 8,
      pitch: rest.current.pitch + pair("ArrowUp", "ArrowDown") * 7,
      yaw: pair("KeyA", "KeyD") * 8,
    });
  }
  function download() {
    const header =
      "seconds,x_m,y_m,z_m,vx_mps,vy_mps,vz_mps,qx,qy,qz,qw,wx_radps,wy_radps,wz_radps,airspeed_mps,alpha_deg,thrust_N,lift_N,load_g,power_W,energy_J,throttle_pct,roll_deg,pitch_deg,yaw_deg,flaps_deg,wind_mps,power_cut,failed_motor_index";
    const url = URL.createObjectURL(
      new Blob([[header, ...tail.current].join("\n")], { type: "text/csv" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "flight-data.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  return (
    <>
      <div className="design-bar border-b">
        <button
          className="design-save"
          data-commons-details=""
          disabled={!!state.current.contact || !!error}
          onClick={() => {
            play(!run);
            canvas.current?.focus({ preventScroll: true });
          }}
        >
          {run ? <Pause size={13} /> : <Play size={13} />}
          {run ? "Pause" : "Play"}
        </button>
        <button
          data-commons-details=""
          aria-label="Restart flight"
          onClick={() => start(scene)}
        >
          <RotateCcw size={14} />
        </button>
        {([base, f.quad ? "Drop" : "Slow flight"] as Launch[]).map((name) => (
          <button
            key={name}
            data-commons-details=""
            aria-pressed={scene === name}
            onClick={() => start(name)}
          >
            {name}
          </button>
        ))}
        <button
          data-commons-details=""
          aria-pressed={slow}
          onClick={() => {
            rate.current = slow ? 1 : 0.25;
            slowDown(!slow);
          }}
        >
          ¼ speed
        </button>
        <button
          data-commons-details=""
          aria-pressed={setup}
          className="ml-auto"
          onClick={() => {
            tune(!setup);
            play(false);
          }}
        >
          <SlidersHorizontal size={14} />
          Inputs
        </button>
        <button
          disabled={!tail.current.length}
          title="Download flight data"
          onClick={download}
        >
          <Download size={14} />
          CSV
        </button>
      </div>
      <div className="flight-body">
        <div className="flight-field">
          <canvas
            ref={canvas}
            tabIndex={0}
            aria-label="Flight controls. Focus to steer with arrows, W and S for power, A and D for yaw."
            onKeyDown={(e) => keys(e, true)}
            onKeyUp={(e) => keys(e, false)}
            onBlur={() => {
              if (held.current.size) {
                held.current.clear();
                drive({
                  roll: rest.current.roll,
                  pitch: rest.current.pitch,
                  yaw: 0,
                });
              }
            }}
          />
          {projection && (
            <Track
              rows={tail.current}
              pos={state.current.pos}
              plan={projection === "Plan"}
            />
          )}
          <div className="flight-head" data-commons-simulation="virtual">
            <b>{r.status || (run ? "Flying" : "Paused")}</b> · {r.clock} s ·{" "}
            {r.height} m altitude · {r.speed} m/s airspeed
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="flight-views">
            {(["Orbit", "Chase", "Overhead", "Profile", "Plan"] as const).map(
              (name) => (
                <button
                  data-commons-details=""
                  key={name}
                  aria-pressed={(projection ?? view) === name}
                  onClick={() => {
                    if (name === "Profile" || name === "Plan") project(name);
                    else {
                      project(undefined);
                      look(name);
                    }
                    canvas.current?.focus({ preventScroll: true });
                  }}
                >
                  {name}
                </button>
              ),
            )}
          </div>
        </div>
        {setup ? (
          <Inputs
            f={f}
            apply={(spec) => {
              change({ ...design, flight: spec });
              tune(false);
            }}
          />
        ) : (
          <div className="flight-deck design-trace">
            <div className="flight-top">
              <strong>Transmitter</strong>
              <button
                data-commons-details=""
                onClick={() =>
                  drive({
                    ...rest.current,
                    wind: pilot.wind,
                    failed: pilot.failed,
                    powerLoss: pilot.powerLoss,
                  })
                }
              >
                Centre sticks
              </button>
            </div>
            {axes
              .filter(([k]) => k !== "flaps" || !f.quad)
              .map(([k, label, min, max, unit]) => (
                <label className="flight-axis" key={k}>
                  {label}
                  <input
                    type="range"
                    aria-label={label}
                    min={min}
                    max={max}
                    data-mechanism-control=""
                    step=".1"
                    value={pilot[k]}
                    onChange={(e) => drive({ [k]: +e.currentTarget.value })}
                  />
                  <span>
                    {+pilot[k].toFixed(1)}
                    {unit}
                  </span>
                </label>
              ))}
            <div className="flight-actions">
              <button
                data-commons-details=""
                aria-pressed={pilot.powerLoss}
                onClick={() => drive({ powerLoss: !pilot.powerLoss })}
              >
                {pilot.powerLoss ? "Restore power" : "Cut power"}
              </button>
              {f.quad && (
                <button
                  data-commons-details=""
                  aria-pressed={pilot.failed === 0}
                  onClick={() => drive({ failed: pilot.failed === 0 ? -1 : 0 })}
                >
                  {pilot.failed === 0 ? "Recover motor" : "Motor out"}
                </button>
              )}
            </div>
            <div className="flight-info" data-commons-simulation="virtual">
              {r.thrust} N thrust · {r.vertical} m/s climb · {r.power} W ·{" "}
              {r.energy} Wh left
            </div>
            {!f.quad && (
              <div className="flight-info" data-commons-simulation="virtual">
                {r.alpha}° angle of attack · {r.lift} N lift · {r.load} g
              </div>
            )}
            <span className="sr-only" data-commons-simulation="virtual">
              {axes
                .filter(([k]) => !f.quad || k !== "flaps")
                .map(([k, l]) => l + " " + round(pilot[k]))
                .join(" · ")}
            </span>
            <small>
              {f.quad
                ? "Virtual attitude stabilizer"
                : "Elevator, ailerons and rudder"}{" "}
              · Estimated inputs. No physical connection.
            </small>
            <small>
              Focus the view to steer with arrows. W / S adjust power, A / D
              turn. Space pauses.
            </small>
          </div>
        )}
      </div>
    </>
  );
}
function Inputs({ f, apply }: { f: Frame; apply: (spec: FlightSpec) => void }) {
  const [cfg, edit] = useState(f.spec);
  const rows: [
    keyof Omit<FlightSpec, "cgOffset" | "type">,
    string,
    number,
    number,
    number,
  ][] = [
    ["massG", "Total mass · g", 10, 100000, 0],
    ["thrustN", "Static N / motor", 0.01, 2000, 0],
    ["powerW", "Max W / motor", 0.1, 100000, 0],
    ["energyWh", "Usable energy · Wh", 0.01, 5000, 0],
    ["drag", "Drag coefficient", 0.005, 2, f.quad ? 0.95 : 0.043],
    ...(!f.quad
      ? ([
          ["stallDeg", "Stall angle · °", 5, 35, 14],
          ["liftSlope", "Lift slope / rad", 0.1, 8, 4.8],
          ["pitchSpeed", "Pitch speed · m/s", 2, 150, 26],
        ] as typeof rows)
      : []),
  ];
  const valid =
    rows.every(
      ([k, , min, max, def]) =>
        (cfg[k] ?? def) >= min && (cfg[k] ?? def) <= max,
    ) &&
    cfg.cgOffset?.some((n) => !Number.isFinite(n) || Math.abs(n) > 500) !==
      true;
  return (
    <div className="flight-deck">
      <strong>Model inputs</strong>
      <small>
        Replace estimates with measured values. Changes restart the simulation.
      </small>
      {rows.map(([k, label, min, max, def]) => (
        <label key={k}>
          {label}
          <input
            type="number"
            min={min}
            max={max}
            step="any"
            defaultValue={cfg[k] ?? def}
            onChange={(e) =>
              edit({ ...cfg, [k]: e.currentTarget.valueAsNumber })
            }
          />
        </label>
      ))}
      {["X", "Y", "Z"].map((axis, i) => (
        <label key={axis}>
          CG shift {axis} · mm
          <input
            type="number"
            min={-500}
            max={500}
            step="any"
            defaultValue={cfg.cgOffset?.[i] ?? 0}
            onChange={(e) => {
              const v: [number, number, number] = [
                ...(cfg.cgOffset ?? [0, 0, 0]),
              ];
              v[i] = e.currentTarget.valueAsNumber;
              edit({ ...cfg, cgOffset: v });
            }}
          />
        </label>
      ))}
      <button
        className="flight-apply"
        disabled={!valid}
        onClick={() => apply(cfg)}
      >
        Apply inputs
      </button>
      <p>
        {f.quad
          ? "Estimated hover " + round(f.hover) + "%"
          : "Wing area " +
            round(f.area * 100) +
            " dm² · Estimated stall " +
            round(f.stall) +
            " m/s"}
      </p>
      <small>
        Current centre of mass ·{" "}
        {f.cg
          .toArray()
          .map((n) => round(n * 1000))
          .join(", ")}{" "}
        mm. Relative part masses distribute the measured total. Missing masses
        use estimated shares.
      </small>
      <small>
        Rigid body, fixed air density, simplified lift, drag and motor curves.
        No structural, radio, prop wash or ground handling model. Check real
        components and independent test data before relying on predictions.
      </small>
    </div>
  );
}
