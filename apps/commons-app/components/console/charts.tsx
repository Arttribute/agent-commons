"use client";

import { useId, useMemo, useState } from "react";
import { AxisLabel, scale, timeName, type Bucket } from "@/components/developers/usage-chart";
import { cn } from "@/lib/utils";

export const bucketName = (seconds: number): Bucket =>
  seconds >= 86_400 ? "day" : seconds > 3_600 ? "hours" : seconds === 3_600 ? "hour" : "minute";

/** Requests by how they ended. A set that stays apart for color-blind readers. */
export const outcomes = [
  { id: "ok", label: "Succeeded", color: "bg-[#257de0] dark:bg-[#338ced]" },
  { id: "client", label: "Client errors (4xx)", color: "bg-[#e8930c] dark:bg-[#cf9000]" },
  { id: "server", label: "Server errors (5xx)", color: "bg-[#d03b3b]" },
] as const;

export type Line = { id: string; label: string; stroke: string; dot: string };
export const latencies: Line[] = [
  { id: "p50", label: "Median", stroke: "stroke-[#257de0] dark:stroke-[#338ced]", dot: "bg-[#257de0] dark:bg-[#338ced]" },
  { id: "p95", label: "95th percentile", stroke: "stroke-[#f47230] dark:stroke-[#e76624]", dot: "bg-[#f47230] dark:bg-[#e76624]" },
];

type Point = { at: string } & Record<string, number | null | string>;

/** Lines over time. Quiet stretches are gaps, because no request has no latency. */
export function Lines({ points, lines, by, format, label }: {
  points: Point[]; lines: Line[]; by: Bucket; format: (value: number) => string; label: string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const id = useId();
  const number = (point: Point, line: Line) => (typeof point[line.id] === "number" ? (point[line.id] as number) : null);
  const { top, ticks } = useMemo(() => scale(Math.max(0, ...points.flatMap((point) => lines.map((line) => number(point, line) ?? 0)))), [points, lines]);
  const x = (index: number) => ((index + 0.5) / points.length) * 100;
  const y = (value: number) => 100 - (value / top) * 100;
  const shown = picked === null ? undefined : points[picked];

  function move(event: React.KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (event.key === "Escape") return setPicked(null);
    if (!step) return;
    event.preventDefault();
    setPicked((now) => Math.min(points.length - 1, Math.max(0, now === null ? points.length - 1 : now + step)));
  }
  return (
    <div>
      <div className="flex gap-3">
        <div aria-hidden className="relative w-12 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
          {ticks.map((tick) => <span key={tick} className="absolute right-0 translate-y-1/2 whitespace-nowrap leading-none" style={{ bottom: `${(tick / top) * 100}%` }}>{format(tick)}</span>)}
        </div>
        <div tabIndex={0} role="group" onKeyDown={move} onBlur={() => setPicked(null)} onPointerLeave={() => setPicked(null)}
          aria-label={`${label}. Use the left and right arrow keys to read each step.`}
          className="relative h-52 min-w-0 flex-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4">
          {ticks.map((tick) => <span key={tick} aria-hidden className="absolute inset-x-0 border-t border-border" style={{ bottom: `${(tick / top) * 100}%` }} />)}
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {lines.map((line) => {
              let drawing = false;
              const path = points.map((point, index) => {
                const value = number(point, line);
                if (value === null) { drawing = false; return ""; }
                const step = `${drawing ? "L" : "M"}${x(index).toFixed(2)} ${y(value).toFixed(2)}`;
                drawing = true;
                return step;
              }).join("");
              return <path key={`${id}-${line.id}`} d={path} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className={line.stroke} />;
            })}
          </svg>
          {/* One lone reading has no line to belong to, so give it a dot. */}
          {lines.flatMap((line) => points.map((point, index) => {
            const value = number(point, line);
            const alone = value !== null && (index === 0 || number(points[index - 1], line) === null) && (index === points.length - 1 || number(points[index + 1], line) === null);
            return value !== null && (alone || picked === index)
              ? <span key={`${line.id}-${index}`} aria-hidden className={cn("absolute h-2 w-2 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-white dark:ring-card", line.dot)} style={{ left: `${x(index)}%`, bottom: `${(value / top) * 100}%` }} /> : null;
          }))}
          {picked !== null && <span aria-hidden className="absolute inset-y-0 w-px bg-foreground/20" style={{ left: `${x(picked)}%` }} />}
          <div className="absolute inset-0 flex">{points.map((point, index) => <span key={point.at} className="h-full min-w-0 flex-1" onPointerEnter={() => setPicked(index)} onPointerDown={() => setPicked(index)} />)}</div>
          {shown && picked !== null && (
            <div role="status" className="pointer-events-none absolute top-0 z-10 w-48 rounded-lg border border-border bg-popover p-3 text-xs shadow-floating"
              style={picked < points.length / 2 ? { left: `calc(${x(picked)}% + 12px)` } : { right: `calc(${100 - x(picked)}% + 12px)` }}>
              <p className="font-medium">{timeName(shown.at, by, true)}</p>
              {lines.map((line) => {
                const value = number(shown, line);
                return <p key={line.id} className="mt-1.5 flex items-center gap-2 text-muted-foreground"><span aria-hidden className={cn("h-0.5 w-3 rounded-full", line.dot)} /><span className="flex-1">{line.label}</span><span className="tabular-nums text-foreground">{value === null ? "No requests" : format(value)}</span></p>;
              })}
            </div>
          )}
        </div>
      </div>
      <div aria-hidden className="ml-[60px] mt-2 flex [container-type:inline-size] text-[11px] text-muted-foreground">
        {points.map((point, index) => <span key={point.at} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center"><AxisLabel index={index} count={points.length}>{timeName(point.at, by)}</AxisLabel></span>)}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {lines.map((line) => <li key={line.id} className="flex items-center gap-1.5"><span aria-hidden className={cn("h-0.5 w-3 rounded-full", line.dot)} />{line.label}</li>)}
      </ul>
    </div>
  );
}
