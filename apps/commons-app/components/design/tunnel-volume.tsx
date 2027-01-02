import { useEffect, useRef, useState, type RefObject } from "react";
import {
  renderVolume,
  type Options,
} from "../../../commons-courses/components/code-lab/tunnel-scene";
import type { ModelDesign } from "../../lib/designs";
type Props = Pick<Options, "field" | "lines" | "paused"> & {
  drawing: RefObject<HTMLCanvasElement | null>;
  design: ModelDesign;
  angle: number;
  inlet: number;
  run: number;
  colors: number[][];
};
export default function TunnelVolume({
  drawing,
  design,
  angle,
  inlet,
  lines,
  paused,
  field,
  colors,
  run,
}: Props) {
  const [plane, pick] = useState<Options["plane"]>("Vertical");
  const [cut, move] = useState(50);
  const [visible, display] = useState(false);
  const [error, warn] = useState("");
  const status = useRef<HTMLSpanElement>(null);
  const scene = useRef<ReturnType<typeof renderVolume> | undefined>(undefined);
  const options = useRef<Options>({
    plane,
    cut,
    visible,
    lines,
    paused,
    field,
  });
  useEffect(() => {
    options.current = { plane, cut, visible, lines, paused, field };
    scene.current?.edit(options.current);
  }, [plane, cut, visible, lines, paused, field]);
  useEffect(() => {
    warn("");
    const report = (message: string) => {
      if (status.current) status.current.textContent = message;
    };
    report("Preparing grid…");
    const timer = setTimeout(() => {
      if (!drawing.current) return;
      try {
        scene.current = renderVolume(
          drawing.current,
          design,
          angle,
          inlet,
          colors,
          options.current,
          report,
          warn,
        );
      } catch (e) {
        warn((e as Error).message);
      }
    }, 100);
    return () => {
      clearTimeout(timer);
      scene.current?.stop();
      scene.current = undefined;
    };
  }, [design, angle, inlet, run, drawing, colors]);
  return (
    <>
      <div className="wind-view">
        <canvas
          ref={drawing}
          aria-label="Three-dimensional flow around the assembly. Drag to orbit and scroll to zoom."
        />
        <div className="study-row">
          <span ref={status} data-commons-simulation="virtual" />
          <span>Drag to orbit</span>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="wind-actions wind-cuts">
        <button
          data-commons-details=""
          className="study-button"
          aria-pressed={visible}
          onClick={() => display(!visible)}
        >
          Slice
        </button>
        {visible && (
          <>
            {(["Vertical", "Horizontal", "Across"] as const).map((v) => (
              <button
                key={v}
                data-commons-details=""
                className="study-button"
                aria-pressed={plane === v}
                onClick={() => pick(v)}
              >
                {v}
              </button>
            ))}
            <input
              type="range"
              data-mechanism-control=""
              aria-label="Tunnel slice"
              min="0"
              max="100"
              value={cut}
              onChange={(e) => move(+e.target.value)}
            />
            <span>{cut}%</span>
          </>
        )}
      </div>
    </>
  );
}
