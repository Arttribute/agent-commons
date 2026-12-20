"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CalendarViewMode } from "./types";

export const modes = ["day", "week", "month", "agenda"] as const;

export function CalendarToolbar({
  rangeLabel,
  view,
  onViewChange,
  date,
  onDateChange,
  onMove,
}: {
  rangeLabel: string;
  view: CalendarViewMode;
  onViewChange: (view: CalendarViewMode) => void;
  date: Date;
  onDateChange: (date: Date) => void;
  onMove: (amount: number) => void;
}) {
  const step = view === "agenda" ? "week" : view;
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 p-2 sm:px-3">
      <div className="flex flex-wrap items-center gap-1">
        <Button variant="outline" size="sm" className="h-9 px-2.5" onClick={() => onDateChange(new Date())}>
          Today
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-8"
          onClick={() => onMove(-1)}
          aria-label={`Previous ${step}`}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-8"
          onClick={() => onMove(1)}
          aria-label={`Next ${step}`}
        >
          <ChevronRight />
        </Button>
        <label
          className="relative grid h-9 w-8 place-items-center rounded-md hover:bg-muted focus-within:ring-2 focus-within:ring-ring"
          title="Jump to date"
        >
          <CalendarDays className="h-4 w-4" />
          <input
            type="date"
            aria-label="Jump to date"
            min="0001-01-01"
            max="9999-12-31"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            value={format(date, "yyyy-MM-dd")}
            onClick={(e) => {
              try {
                e.currentTarget.showPicker?.();
              } catch {
                e.currentTarget.focus();
              }
            }}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid) onDateChange(parseISO(e.target.value));
            }}
          />
        </label>
        <h3 aria-live="polite" className="ml-1 text-sm font-semibold tracking-tight">
          {rangeLabel}
        </h3>
      </div>
      <div
        role="group"
        aria-label="Calendar view"
        className="flex rounded-lg border border-border bg-muted/50 p-0.5"
      >
        {modes.map((mode) => (
          <Button
            key={mode}
            variant="ghost"
            size="sm"
            aria-pressed={view === mode}
            className={cn(
              "h-8 rounded-md px-2.5 text-xs capitalize text-muted-foreground",
              view === mode && "bg-background text-foreground shadow-sm hover:bg-background"
            )}
            onClick={() => onViewChange(mode)}
          >
            {mode}
          </Button>
        ))}
      </div>
    </div>
  );
}
