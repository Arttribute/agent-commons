"use client";

import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { groups, type GroupId } from "./services";

export type Column = { at: string; parts: Partial<Record<GroupId, number>> };

/** Round steps, so the scale reads 0, 50, 100 whatever the data. */
function scale(max: number) {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? rough;
  const count = Math.ceil(max / step - 1e-9);
  return { top: step * count, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

const total = (column: Column) => Object.values(column.parts).reduce((sum, n) => sum + (n ?? 0), 0);

export function StackedColumns({ columns, by, format, tick: axis = format, label }: {
  columns: Column[]; by: "hour" | "day"; format: (value: number) => string; label: string;
  /** Shorter numbers for the scale. */
  tick?: (value: number) => string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const used = useMemo(() => groups.filter((group) => columns.some((column) => (column.parts[group.id] ?? 0) > 0)), [columns]);
  const { top, ticks } = useMemo(() => scale(Math.max(0, ...columns.map(total))), [columns]);
  const name = (at: string, long = false) => new Date(at).toLocaleString(undefined, by === "hour"
    ? { hour: "numeric", minute: "2-digit", ...(long ? { weekday: "short", day: "numeric", month: "short" } : {}) }
    : { day: "numeric", month: "short", ...(long ? { weekday: "short" } : {}), timeZone: "UTC" });
  const every = Math.max(1, Math.ceil(columns.length / 7));
  const shown = picked === null ? undefined : columns[picked];

  function move(event: React.KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (event.key === "Escape") return setPicked(null);
    if (!step) return;
    event.preventDefault();
    setPicked((now) => Math.min(columns.length - 1, Math.max(0, now === null ? columns.length - 1 : now + step)));
  }

  return (
    <div>
      <div className="flex gap-3">
        <div aria-hidden className="relative w-12 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(tick / top) * 100}%` }}>{axis(tick)}</span>
          ))}
        </div>
        <div ref={plot} tabIndex={0} role="group" onKeyDown={move} onBlur={() => setPicked(null)} onPointerLeave={() => setPicked(null)}
          aria-label={`${label}. Use the left and right arrow keys to read each ${by}.`}
          className="relative h-52 min-w-0 flex-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4">
          {ticks.map((tick) => (
            <span key={tick} aria-hidden className="absolute inset-x-0 border-t border-border" style={{ bottom: `${(tick / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end">
            {columns.map((column, index) => {
              const parts = used.filter((group) => (column.parts[group.id] ?? 0) > 0);
              return (
                <div key={column.at} onPointerEnter={() => setPicked(index)} onPointerDown={() => setPicked(index)}
                  className={cn("flex h-full min-w-0 flex-1 items-end justify-center px-px transition-colors", picked === index && "bg-foreground/[0.04]")}>
                  <div className="flex w-full max-w-6 flex-col-reverse gap-0.5" style={{ height: `${(total(column) / top) * 100}%` }}>
                    {parts.map((group, i) => (
                      <span key={group.id} className={cn("block min-h-px w-full", group.color, i === parts.length - 1 && "rounded-t")}
                        style={{ flexGrow: column.parts[group.id], flexBasis: 0 }} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {shown && picked !== null && (
            <div role="status" className="pointer-events-none absolute top-0 z-10 w-52 rounded-lg border border-border bg-popover p-3 text-xs shadow-floating"
              style={picked < columns.length / 2
                ? { left: `calc(${((picked + 1) / columns.length) * 100}% + 8px)` }
                : { right: `calc(${(1 - picked / columns.length) * 100}% + 8px)` }}>
              <p className="flex justify-between gap-3 font-medium"><span>{name(shown.at, true)}</span><span className="tabular-nums">{format(total(shown))}</span></p>
              {used.filter((group) => (shown.parts[group.id] ?? 0) > 0).map((group) => (
                <p key={group.id} className="mt-1.5 flex items-center gap-2 text-muted-foreground">
                  <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", group.color)} />
                  <span className="flex-1 truncate">{group.label}</span>
                  <span className="tabular-nums text-foreground">{format(shown.parts[group.id] ?? 0)}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
      <div aria-hidden className="ml-[60px] mt-2 flex text-[11px] text-muted-foreground">
        {columns.map((column, index) => (
          <span key={column.at} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
            <span className="inline-block w-0"><span className="-translate-x-1/2 inline-block">{index % every === 0 && index <= columns.length - every / 2 ? name(column.at) : ""}</span></span>
          </span>
        ))}
      </div>
      {used.length > 1 && (
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          {used.map((group) => (
            <li key={group.id} className="flex items-center gap-1.5"><span aria-hidden className={cn("h-2 w-2 rounded-full", group.color)} />{group.label}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Every hour or day in the range, so quiet times show as gaps and not as nothing. */
export function fill(from: string, to: string, by: "hour" | "day", rows: { at: string; service: string }[],
  value: (row: any) => number, group: (service: string) => GroupId): Column[] {
  const step = by === "hour" ? 3_600_000 : 86_400_000;
  const columns = new Map<number, Column>();
  for (let at = Math.floor(Date.parse(from) / step) * step; at < Date.parse(to); at += step)
    columns.set(at, { at: new Date(at).toISOString(), parts: {} });
  for (const row of rows) {
    const column = columns.get(Math.floor(Date.parse(row.at) / step) * step);
    if (!column) continue;
    const id = group(row.service);
    column.parts[id] = (column.parts[id] ?? 0) + value(row);
  }
  return [...columns.values()];
}
