"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { addDays, addMinutes, format, isSameDay, isToday, startOfDay } from "date-fns";
import { cn } from "@/lib/utils";
import { EventBlock } from "./event-block";
import { layoutOverlappingEvents } from "./layout-overlaps";
import { MIN_EVENT_DURATION_MS, type CalendarItem } from "./types";

const HOUR_HEIGHT = 64; // px per hour
const TOTAL_HEIGHT = HOUR_HEIGHT * 24;
const SNAP_MINUTES = 15;

function minutesSinceMidnight(d: Date) {
  return d.getHours() * 60 + d.getMinutes();
}

function snap(minutes: number) {
  return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
}

export function TimeGrid({
  days,
  events,
  onSlotClick,
  onEventClick,
  onReschedule,
  onResize,
  onOpenDay,
}: {
  days: Date[];
  events: CalendarItem[];
  onOpenDay: (day: Date) => void;
  onSlotClick?: (date: Date) => void;
  onEventClick: (taskId: string) => void;
  onReschedule?: (taskId: string, newStart: Date) => void;
  onResize?: (taskId: string, newDurationMs: number) => void;
}) {
  const columnsRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const eventsByDay = useMemo(
    () =>
      days.map((day) => {
        const start = startOfDay(day),
          end = addDays(start, 1);
        const items = events.filter((e) => e.start < end && e.end > start);
        return {
          allDay: items.filter((e) => e.allDay),
          timed: layoutOverlappingEvents(
            items
              .filter((e) => !e.allDay)
              .map((e) => {
                const from = e.start < start ? 0 : minutesSinceMidnight(e.start);
                const to = e.end >= end ? 1440 : minutesSinceMidnight(e.end);
                // Position on the wall clock, including local daylight-saving transitions.
                const top = (from * HOUR_HEIGHT) / 60;
                const height = Math.max(23, ((to - from) * HOUR_HEIGHT) / 60);
                return {
                  from,
                  top,
                  height,
                  start: top,
                  end: top + height,
                  continues: e.start < start,
                  event: {
                    ...e,
                    continues: e.start < start,
                    isDraggable: e.isDraggable && e.start >= start,
                    isResizable: e.isResizable && e.end <= end,
                  },
                };
              })
          ),
        };
      }),
    [days, events]
  );

  // A continuation just after midnight on a later day should not bury
  // the first day's work below the fold when opening a week.
  const firstEvent =
    eventsByDay.flatMap((d) => d.timed).find((e) => !e.continues) ?? eventsByDay.flatMap((d) => d.timed)[0];
  const firstMinute = firstEvent?.from ?? 480;
  useEffect(() => {
    const grid = scrollRef.current;
    if (!grid) return;
    grid.scrollTop = Math.max(0, (firstMinute / 60 - 1.25) * HOUR_HEIGHT);
    const index = days.findIndex((day) => isSameDay(day, new Date()));
    const first = firstEvent
      ? eventsByDay.findIndex((d) => d.timed.includes(firstEvent))
      : eventsByDay.findIndex((d) => d.allDay.length);
    const focus = first >= 0 ? first : index;
    if (focus >= 0)
      grid.scrollLeft = Math.max(
        0,
        ((grid.scrollWidth - 56) / days.length) * (focus + 0.5) - (grid.clientWidth - 56) / 2
      );
  }, [days, firstEvent, firstMinute, eventsByDay]);

  const eventsById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const handleDragEnd = (e: DragEndEvent) => {
    const id = String(e.active.id);
    const container = columnsRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const columnWidth = rect.width / days.length;
    if (!columnWidth) return;

    if (id.startsWith("resize:")) {
      const taskId = id.slice("resize:".length);
      const event = eventsById.get(taskId);
      if (!event?.isResizable || !onResize) return;
      const deltaMinutes = snap((e.delta.y / HOUR_HEIGHT) * 60);
      const currentDurationMs = event.end.getTime() - event.start.getTime();
      const newDurationMs = Math.max(MIN_EVENT_DURATION_MS, currentDurationMs + deltaMinutes * 60_000);
      if (newDurationMs === currentDurationMs) return;
      onResize(taskId, newDurationMs);
      return;
    }

    const event = eventsById.get(id);
    if (!event?.isDraggable || !onReschedule) return;
    const dayDelta = days.length > 1 ? Math.round(e.delta.x / columnWidth) : 0;
    const minuteDelta = snap((e.delta.y / HOUR_HEIGHT) * 60);
    if (dayDelta === 0 && minuteDelta === 0) return;
    onReschedule(event.id, addMinutes(addDays(event.start, dayDelta), minuteDelta));
  };

  const handleColumnClick = (day: Date, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const minutes = snap((offsetY / TOTAL_HEIGHT) * 24 * 60);
    const target = startOfDay(day);
    const minute = Math.max(0, Math.min(minutes, 1440 - SNAP_MINUTES));
    target.setMinutes(minute);
    if (minutesSinceMidnight(target) === minute) onSlotClick?.(target);
  };

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <div className={days.length === 1 ? "" : "min-w-[1050px] sm:min-w-[790px]"}>
          <div className="sticky top-0 z-30 flex max-h-[35%] overflow-y-auto border-b bg-background">
            <div className="sticky left-0 z-10 w-14 shrink-0 bg-background" />
            {days.map((day, i) => (
              <div className="min-w-0 flex-1 border-l border-border/60 p-1" key={+day}>
                <button
                  onClick={() => onOpenDay(day)}
                  type="button"
                  aria-label={format(day, "EEEE, MMMM d")}
                  className="flex w-full items-center justify-center gap-1 rounded-md py-1 text-xs hover:bg-muted"
                >
                  {format(day, "EEE")}
                  <span
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full text-sm font-medium",
                      isToday(day) && "bg-primary text-primary-foreground"
                    )}
                  >
                    {format(day, "d")}
                  </span>
                </button>
                {eventsByDay[i].allDay.map((event) => (
                  <button
                    key={event.id}
                    className="mb-1 block w-full truncate rounded bg-blue-500/10 p-1 text-left text-xs"
                    onClick={() => onEventClick(event.id)}
                  >
                    {event.title}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="flex">
            <div className="sticky left-0 z-20 w-14 shrink-0 bg-background">
              {Array.from({ length: 24 }, (_, hour) => (
                <div
                  key={hour}
                  style={{ height: HOUR_HEIGHT }}
                  className="pr-2 text-right text-[11px] text-muted-foreground"
                >
                  <span className={hour ? "relative -top-2" : ""}>
                    {format(new Date(2000, 0, 1, hour), "h a")}
                  </span>
                </div>
              ))}
            </div>
            <div ref={columnsRef} className="relative flex flex-1" style={{ height: TOTAL_HEIGHT }}>
              {days.map((day, i) => (
                <div
                  key={+day}
                  className="relative min-w-0 flex-1 border-l border-border/60"
                  onClick={onSlotClick ? (e) => handleColumnClick(day, e) : undefined}
                >
                  {Array.from({ length: 24 }, (_, hour) => (
                    <div
                      key={hour}
                      style={{ height: HOUR_HEIGHT }}
                      className={cn(
                        "border-b border-border/50",
                        onSlotClick && "cursor-pointer hover:bg-muted/50"
                      )}
                    />
                  ))}
                  {isToday(day) && (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-20 h-px bg-red-500"
                      style={{ top: (minutesSinceMidnight(now) / 60) * HOUR_HEIGHT }}
                    />
                  )}
                  {eventsByDay[i].timed.map((item) => (
                    <EventBlock
                      key={item.event.id}
                      event={item.event}
                      top={item.top}
                      height={Math.min(item.height, TOTAL_HEIGHT - item.top)}
                      width={100 / item.columnCount}
                      left={(item.column * 100) / item.columnCount}
                      onClick={onEventClick}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </DndContext>
  );
}
