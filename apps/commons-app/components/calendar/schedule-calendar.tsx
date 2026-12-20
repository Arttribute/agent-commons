"use client";

import { useEffect, useMemo, useState } from "react";
import { addDays, addMonths, eachDayOfInterval, endOfWeek, format, startOfWeek } from "date-fns";
import { CalendarToolbar, modes } from "./calendar-toolbar";
import { MonthView } from "./month-view";
import { TimeGrid } from "./time-grid";
import { Agenda } from "./agenda";
import type { CalendarItem, CalendarViewMode } from "./types";

export function ScheduleCalendar({
  events,
  onEventClick,
  onSlotClick,
  onReschedule,
  onResize,
  initialDate,
  preferenceKey,
}: {
  events: CalendarItem[];
  onEventClick: (id: string) => void;
  onSlotClick?: (date: Date) => void;
  onReschedule?: (id: string, newStart: Date) => void;
  onResize?: (id: string, newDurationMs: number) => void;
  initialDate?: Date;
  preferenceKey?: string;
}) {
  const [view, setView] = useState<CalendarViewMode>("month");
  const [anchor, setAnchor] = useState(() => initialDate ?? new Date());
  const key = preferenceKey && `commons.calendar.${preferenceKey}`;
  useEffect(() => {
    if (!key) return;
    try {
      const saved = modes.find((m) => m === localStorage.getItem(key));
      if (saved) setView(saved);
    } catch {
      /* Storage is optional. */
    }
  }, [key]);
  function changeView(mode: CalendarViewMode) {
    setView(mode);
    try {
      if (key) localStorage.setItem(key, mode);
    } catch {
      /* Private browsing */
    }
  }
  function openDay(date: Date) {
    setAnchor(date);
    setView("day");
  }
  const days = useMemo(
    () =>
      view === "day" ? [anchor] : eachDayOfInterval({ start: startOfWeek(anchor), end: endOfWeek(anchor) }),
    [anchor, view]
  );
  const range =
    view === "month"
      ? format(anchor, "MMMM yyyy")
      : view === "day"
      ? format(anchor, "EEE, MMM d, yyyy")
      : `${format(
          days[0],
          days[0].getFullYear() === days[6].getFullYear() ? "MMM d" : "MMM d, yyyy"
        )} – ${format(days[6], "MMM d, yyyy")}`;
  const ordered = useMemo(() => [...events].sort((a, b) => +a.start - +b.start), [events]);
  const props = { events: ordered, onEventClick, onSlotClick, onReschedule, onOpenDay: openDay };
  return (
    <section aria-label="Calendar" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <CalendarToolbar
        view={view}
        rangeLabel={range}
        date={anchor}
        onViewChange={changeView}
        onDateChange={setAnchor}
        onMove={(n) => setAnchor((d) => (view === "month" ? addMonths(d, n) : addDays(d, n * days.length)))}
      />
      {view === "month" ? (
        <MonthView {...props} anchorDate={anchor} />
      ) : view === "agenda" ? (
        <Agenda {...props} days={days} />
      ) : (
        <TimeGrid {...props} days={days} onResize={onResize} />
      )}
      <div className="flex shrink-0 flex-wrap justify-between gap-x-3 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
        <span suppressHydrationWarning>
          {Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ")}
        </span>
        {events.some((e) => e.isRecurring) && <span>Recurring tasks show the next run only.</span>}
      </div>
    </section>
  );
}
