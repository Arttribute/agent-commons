"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { ModelDesign } from "@/lib/designs";
import { strideCircuit } from "@/lib/stride-circuit";
import {
  training,
  type FieldOptions,
} from "../../../commons-courses/components/code-lab/stride-scene";
import {
  measureLegs,
  frameWidth,
  frameHeight,
} from "../../../commons-courses/components/code-lab/stride-field";

export default function StrideField({ design }: { design: ModelDesign }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    eye = useRef<HTMLCanvasElement>(null);
  const game = useRef<ReturnType<typeof training> | undefined>(undefined);
  const [status, say] = useState("");
  const [finished, end] = useState(false);
  const [opts, set] = useState<FieldOptions>({
    camera: true,
    x: 0,
    pace: 1,
    z: 895,
    obstacle: false,
    view: "Follow",
    slow: false,
    running: false,
  });
  const options = useRef({ ...opts });
  const issue = useMemo(() => {
    const { channels, bundles } = strideCircuit(design);
    const open = channels.filter((c) => c.open.length);
    if (
      open.length ||
      !bundles.get("CSI-CAM") ||
      !bundles.get("IO-ECHO") ||
      !bundles.get("I2C-IMU")
    )
      return "Check the missing sensor or actuator connections in Circuit.";
    if (!measureLegs(design))
      return "Check both six-axis leg chains. Keep the hip, knee and ankle pivots aligned above level soles on the floor.";
  }, [design]);
  useEffect(() => {
    if (issue || !canvas.current || !eye.current) return;
    const g = training(
      canvas.current,
      eye.current,
      design,
      options.current,
      (v, done) => {
        say(v);
        if (done) {
          end(true);
          set((o) => (o.running ? { ...o, running: false } : o));
        }
      },
    );
    game.current = g;
    return () => {
      game.current = undefined;
      g.dispose();
    };
  }, [design, issue]);
  useEffect(() => {
    Object.assign(options.current, opts);
    game.current?.refresh();
  }, [opts]);
  function reset(next: Partial<FieldOptions> = {}) {
    const values = { ...opts, running: false, ...next };
    end(false);
    Object.assign(options.current, values);
    game.current?.restart();
    set(values);
  }
  if (issue)
    return (
      <p role="alert" className="p-4">
        {issue}
      </p>
    );
  return (
    <div className="model-studio">
      <div className="design-bar border-b">
        <button
          className="design-save"
          data-commons-details=""
          onClick={() =>
            finished
              ? reset({ running: true })
              : set({ ...opts, running: !opts.running })
          }
        >
          {opts.running ? <Pause size={14} /> : <Play size={14} />}
          {finished ? "Replay" : opts.running ? "Pause" : "Start walk"}
        </button>
        <button
          data-commons-details=""
          onClick={() => reset()}
          aria-label="Reset trial"
        >
          <RotateCcw size={15} />
        </button>
        {(["Follow", "Side", "Orbit"] as const).map((view) => (
          <button
            data-commons-details=""
            key={view}
            aria-pressed={opts.view === view}
            onClick={() => set({ ...opts, view })}
          >
            {view}
          </button>
        ))}
        <button
          data-commons-details=""
          aria-pressed={opts.slow}
          onClick={() => set({ ...opts, slow: !opts.slow })}
        >
          Slow motion
        </button>
        <button
          data-commons-details=""
          aria-pressed={opts.camera}
          onClick={() => set({ ...opts, camera: !opts.camera })}
        >
          Vision
        </button>
        <button
          data-commons-details=""
          aria-pressed={opts.obstacle}
          onClick={() =>
            reset({ obstacle: !opts.obstacle, running: opts.running })
          }
        >
          Obstacle
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <canvas
          className="absolute inset-0 h-full w-full"
          aria-label="Simulated football pitch"
          ref={canvas}
        />
        <figure
          style={{
            width: "clamp(94px,21%,192px)",
            position: "absolute",
            top: 10,
            right: 10,
            margin: 0,
            overflow: "hidden",
            borderRadius: 10,
            color: "#fff",
            background: "#14282f",
            boxShadow: "0 2px 8px #0002",
          }}
        >
          <canvas
            style={{ width: "100%", display: "block" }}
            ref={eye}
            width={frameWidth}
            height={frameHeight}
            aria-label="Virtual head camera"
          />
          <figcaption style={{ padding: "3px 7px", fontSize: 11 }}>
            {opts.camera ? "Head camera" : "Vision off"}
          </figcaption>
        </figure>
      </div>
      <div className="design-bar border-t">
        <strong>Ball</strong>
        {(
          [
            ["Left", 180],
            ["Centre", 0],
            ["Right", -180],
          ] as const
        ).map(([name, x]) => (
          <button
            data-commons-details=""
            aria-pressed={x === opts.x}
            key={name}
            onClick={() => reset({ x })}
          >
            {name}
          </button>
        ))}
        <input
          aria-label="Ball distance in millimetres"
          data-mechanism-control=""
          type="range"
          min={575}
          step={10}
          max={1515}
          value={opts.z}
          onChange={(e) => reset({ z: +e.target.value })}
        />
        <span>{opts.z} mm</span>
        <label className="inline-flex items-center gap-2">
          Step speed
          <input
            aria-label="Step speed"
            data-mechanism-control=""
            className="w-20"
            type="range"
            min={30}
            max={130}
            step={5}
            value={Math.round(opts.pace * 100)}
            onChange={(e) => set({ ...opts, pace: +e.target.value / 100 })}
          />
          {Math.round(opts.pace * 100)}%
        </label>
      </div>
      <div className="border-t px-3 py-2">
        <strong data-commons-simulation="virtual">{status}</strong>
        <details>
          <summary className="cursor-pointer opacity-75">
            Simulation assumptions
          </summary>
          <p>
            Virtual wide camera pitched down 47° on a 20 mm offset. Colour
            tracking estimates the position of a 104 mm ball. Range checks the
            forward path. Leg reach and foot contact use the current pivots and
            sole dimensions. The trial stops at a joint limit or self-contact.
            Gravity, bounce and rolling resistance move the ball. Balance is
            assumed. Motor torque, footing, sensor calibration and the camera
            mount need physical validation.
          </p>
        </details>
      </div>
    </div>
  );
}
