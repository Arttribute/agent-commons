"use client";
import { useEffect, useMemo, useState } from "react";
import { Download, LocateFixed } from "lucide-react";
import { strToU8, zipSync } from "fflate";
import type { PanelProps } from "../../../commons-courses/components/code-lab/model-studio";
import type { ModelDesign } from "@/lib/designs";
import { hookupNotes, strideCircuit, strideFiles } from "@/lib/stride-circuit";

type Props = PanelProps & {
  design: ModelDesign;
  save: (blob: Blob, name: string) => void;
};
export default function StrideCircuit({
  design: d,
  pick,
  pulse,
  save,
  selected,
}: Props) {
  const { board, channels, bundles, wires } = useMemo(
    () => strideCircuit(d),
    [d],
  );
  const [joint, setJoint] = useState(13);
  const [angle, move] = useState(0);
  const [stopped, stop] = useState(false);
  const [fault, disconnect] = useState(false);
  const c = channels[joint - 1];
  const thumb = c.id > 18;
  const blocked = stopped || fault || !!c.open.length;
  const [expanded, expand] = useState(false);
  const rows = expanded
    ? wires
    : wires.filter((w) => c.path.includes(w.from + "-" + w.to));
  const [selectedChannel] = channels.filter(
    (x) => x.index === selected && selected >= 0,
  );
  useEffect(() => {
    if (selectedChannel && selectedChannel.id !== joint) {
      setJoint(selectedChannel.id);
      move(0);
      disconnect(false);
    }
  }, [selectedChannel, joint]);
  // Ignore callback identity. The studio owns the pose and clears it on exit.
  useEffect(() => {
    pulse(c.id, blocked ? 0 : angle);
  }, [c.id, blocked, angle]);
  function choose(n: number) {
    setJoint(n);
    move(0);
    disconnect(false);
    const i = channels[n - 1].index;
    if (i >= 0) pick(i);
  }
  function locate(ref: string) {
    const i = board.get(ref);
    if (i !== undefined) pick(i);
  }
  const controller = thumb ? "B3" : "B2";
  const state = c.open.length
    ? "Missing " + c.open.join(", ")
    : stopped
      ? "Stop latched"
      : fault
        ? "Signal open"
        : angle
          ? "Testing " + c.signal
          : "Ready to test";
  const count = Array.from(bundles.values()).filter(Boolean).length;
  return (
    <>
      <div className="bench-scroll stride-wiring design-trace">
        <select
          aria-label="Test joint"
          value={joint}
          onChange={(e) => choose(+e.target.value)}
        >
          {channels.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
              {a.open.length ? " · open" : ""}
            </option>
          ))}
        </select>
        <svg
          viewBox="0 0 248 162"
          role="img"
          aria-label={"Control path for " + c.label}
        >
          <g fill="none" strokeWidth="2" strokeLinejoin="round">
            <path d="M58 19H95M153 19H190M220 31V65" stroke="#dc8844" />
            <path
              d="M124 32H160V51H246V153H42V146"
              stroke="#dc8844"
              strokeDasharray={stopped ? "4 5" : undefined}
            />
            <path
              d="M31 65V45H124V36"
              stroke="#d36b78"
              strokeDasharray={stopped ? "4 5" : undefined}
            />
            <path d="M190 82H153" stroke="#6784dc" />
          </g>
          {(
            [
              ["P1", 32, 19, "Pack"],
              ["V2", 124, 19, "Protection"],
              ["V1", 216, 19, "Supply"],
              ["E1", 32, 82, "NC stop"],
              [controller, 124, 82, thumb ? "PWM" : "TTL"],
              ["A1", 216, 82, "Pi 5"],
              [c.ref, 40, 129, thumb ? "MG90S" : "ST3215"],
            ] as const
          ).map(([ref, x, y, label]) => (
            <g
              key={ref}
              transform={`translate(${x} ${y})`}
              onClick={() => locate(ref)}
              style={{ cursor: "pointer" }}
            >
              <rect
                x="-29"
                y="-17"
                width="58"
                height="34"
                rx="6"
                fill="var(--design-paper,#fff)"
                stroke={
                  board.has(ref)
                    ? selected === board.get(ref)
                      ? "#149783"
                      : "var(--line)"
                    : "#d36b78"
                }
              />
              <text
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                y="-2"
                fill="currentColor"
              >
                {ref}
              </text>
              <text
                y="10"
                fontSize="9.5"
                textAnchor="middle"
                fill="currentColor"
              >
                {label}
              </text>
            </g>
          ))}
          <path
            fill="none"
            d="M100 98V129H69"
            stroke="#149783"
            strokeWidth="2"
            strokeDasharray={fault ? "4 5" : undefined}
          />
          <text x="138" y="120" fontSize="10" fill="currentColor">
            {c.signal}
          </text>
          <text x="138" y="143" fontSize="10" fill="currentColor">
            {thumb ? "5 V via B3" : c.rail}
          </text>
        </svg>
        <div className="bench-actions">
          <strong role="status">{state}</strong>
          <button onClick={() => locate(c.ref)} data-commons-details="">
            <LocateFixed size={14} /> Locate
          </button>
        </div>
        <label>
          Test angle{" "}
          <input
            aria-label="Test angle"
            type="range"
            min="-20"
            max="20"
            value={blocked ? 0 : angle}
            disabled={blocked}
            onChange={(e) => move(+e.target.value)}
          />
          <output>{blocked ? 0 : angle}°</output>
        </label>
        <div className="bench-actions">
          <button
            disabled={blocked}
            data-commons-details=""
            onClick={() => move(angle ? 0 : 18)}
          >
            {angle ? "Reset angle" : "Test signal"}
          </button>
          <button
            data-commons-details=""
            aria-pressed={stopped}
            onClick={() => {
              stop(!stopped);
              move(0);
            }}
          >
            {stopped ? "Reset stop" : "Trip stop"}
          </button>
        </div>
        <label>
          <input
            type="checkbox"
            checked={fault}
            onChange={(e) => {
              disconnect(e.target.checked);
              move(0);
            }}
          />
          Simulate lost signal
        </label>
        <p>
          Virtual test only. The pose resets when inhibited. No hardware is
          driven.
        </p>
        <details open>
          <summary>
            Pin map{" "}
            <span>
              {count}/{bundles.size} cables
            </span>
          </summary>
          <label>
            <input
              type="checkbox"
              checked={expanded}
              onChange={(e) => expand(e.target.checked)}
            />
            All joints and sensors
          </label>
          <table>
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th>Net</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w, i) => (
                <tr key={i}>
                  {[w.a, w.b].map((pin, j) => (
                    <td key={j}>
                      <button
                        title={"Locate " + pin}
                        onClick={() => locate(pin.split(".")[0])}
                      >
                        {pin}
                      </button>
                    </td>
                  ))}
                  <td>{w.ok ? w.net : "Open"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <details>
          <summary>Hardware notes</summary>
          {hookupNotes.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </details>
      </div>
      <footer>
        <button
          className="bench-primary"
          onClick={() => {
            const data = Object.entries(strideFiles(d)).map(([k, v]) => [
              k,
              strToU8(v),
            ]);
            save(
              new Blob(
                [zipSync(Object.fromEntries(data)) as Uint8Array<ArrayBuffer>],
                { type: "application/zip" },
              ),
              d.name + " - Circuit.zip",
            );
          }}
        >
          <Download size={14} />
          Download circuit
        </button>
      </footer>
    </>
  );
}
