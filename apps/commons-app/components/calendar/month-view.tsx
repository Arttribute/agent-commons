"use client";

import { useMemo, useRef } from "react";
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import {
  addDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isToday,
  set,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";

import { cn } from "@/lib/utils";
import { EventChip } from "./event-chip";
import type { CalendarItem } from "./types";

const MAX_VISIBLE_CHIPS = 3;
const DEFAULT_SLOT_HOUR = 9;

function dayKey(d: Date) {
  return format(d, "yyyy-MM-dd");
}

export function MonthView({
  anchorDate,
  events,
  onSlotClick,
  onEventClick,
  onReschedule,
  onOpenDay,
}: {
  anchorDate: Date;
  events: CalendarItem[];
  onSlotClick?: (date: Date) => void;
  onEventClick: (taskId: string) => void;
  onOpenDay: (date: Date) => void;
  onReschedule?: (taskId: string, newStart: Date) => void;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(anchorDate));
    const end = endOfWeek(endOfMonth(anchorDate));
    return eachDayOfInterval({ start, end });
  }, [anchorDate]);

  const weekCount = days.length / 7;

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const day of days) {
      const end = addDays(day, 1);
      map.set(
        dayKey(day),
        events.filter((e) => e.start < end && e.end > day)
      );
    }
    return map;
  }, [days, events]);

  const eventsById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const handleDragEnd = (e: DragEndEvent) => {
    const taskId = String(e.active.id);
    const event = eventsById.get(taskId);
    const grid = gridRef.current;
    if (!event?.isDraggable || !grid || !onReschedule) return;

    const rect = grid.getBoundingClientRect();
    const cellWidth = rect.width / 7;
    const cellHeight = rect.height / weekCount;
    if (!cellWidth || !cellHeight) return;

    const dayDeltaX = Math.round(e.delta.x / cellWidth);
    const dayDeltaY = Math.round(e.delta.y / cellHeight);
    const totalDayDelta = dayDeltaX + dayDeltaY * 7;
    if (totalDayDelta === 0) return;

    onReschedule(taskId, addDays(event.start, totalDayDelta));
  };

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-20 grid grid-cols-7 bg-background border-b border-border/70 text-[11px] font-medium uppercase text-muted-foreground">
          {days.slice(0, 7).map((d) => (
            <div key={d.toISOString()} className="py-2 text-center">
              {format(d, "EEE")}
            </div>
          ))}
        </div>
        <div
          ref={gridRef}
          className="grid min-h-[calc(100%-2rem)] grid-cols-7"
          style={{ gridTemplateRows: `repeat(${weekCount}, minmax(0, 1fr))` }}
        >
          {days.map((day) => (
            <DayCell
              key={day.toISOString()}
              day={day}
              isCurrentMonth={isSameMonth(day, anchorDate)}
              events={eventsByDay.get(dayKey(day)) ?? []}
              onSlotClick={onSlotClick}
              onOpenDay={onOpenDay}
              onEventClick={onEventClick}
            />
          ))}
        </div>
      </div>
    </DndContext>
  );
}

function DayCell({
  day,
  isCurrentMonth,
  events,
  onSlotClick,
  onEventClick,
  onOpenDay,
}: {
  day: Date;
  isCurrentMonth: boolean;
  events: CalendarItem[];
  onSlotClick?: (date: Date) => void;
  onEventClick: (id: string) => void;
  onOpenDay: (date: Date) => void;
}) {
  const now = new Date();
  const slot = set(day, { hours: DEFAULT_SLOT_HOUR, minutes: 0 });
  // On today's cell suggest a future quarter-hour, never yesterday or tomorrow.
  if (isToday(day) && slot <= now) slot.setTime(Math.ceil((+now + 60000) / 900000) * 900000);
  const canAdd = onSlotClick && day >= startOfDay(now) && slot < addDays(day, 1);
  const label = format(day, "EEEE, MMMM d, yyyy");
  return (
    <div
      className={cn(
        "group relative flex min-h-[64px] min-w-0 flex-col gap-0.5 border-b border-r border-border/60 px-0.5 py-1 sm:min-h-[130px] sm:px-1",
        !isCurrentMonth && "bg-muted/30",
        isToday(day) && "bg-primary/[.035]"
      )}
    >
      <button
        type="button"
        onClick={() => onOpenDay(day)}
        aria-label={label + " · " + events.length + " scheduled"}
        aria-current={isToday(day) ? "date" : undefined}
        className="absolute inset-0 flex flex-col items-center gap-1 pt-1 hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:static sm:w-fit sm:rounded-full sm:pt-0"
      >
        <span
          className={cn(
            "grid h-7 w-7 place-items-center rounded-full text-xs font-medium",
            isToday(day) && "bg-primary text-primary-foreground",
            !isCurrentMonth && !isToday(day) && "text-muted-foreground"
          )}
        >
          {format(day, "d")}
        </span>
        {events.length > 0 && (
          <span className="rounded-full bg-blue-500/10 px-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 sm:hidden">
            {events.length}
          </span>
        )}
      </button>
      {canAdd && (
        <button
          type="button"
          aria-label={"Schedule for " + label}
          onClick={() => onSlotClick(slot)}
          className="absolute right-1 top-1 hidden h-7 w-7 rounded-full text-lg leading-none text-muted-foreground opacity-0 hover:bg-muted focus:opacity-100 group-hover:opacity-100 sm:block"
        >
          +
        </button>
      )}
      <div className="hidden min-w-0 flex-1 flex-col gap-0.5 sm:flex">
        {events.slice(0, MAX_VISIBLE_CHIPS).map((event) => (
          <EventChip
            key={event.id}
            event={event.start < day ? { ...event, isDraggable: false, continues: true } : event}
            onClick={onEventClick}
          />
        ))}
        {events.length > MAX_VISIBLE_CHIPS && (
          <button
            type="button"
            className="truncate rounded p-1 text-left text-xs text-muted-foreground hover:bg-muted"
            onClick={() => onOpenDay(day)}
          >
            +{events.length - MAX_VISIBLE_CHIPS} more
          </button>
        )}
        <div
          aria-hidden="true"
          className="flex-1 cursor-pointer"
          onClick={() => (canAdd ? onSlotClick(slot) : onOpenDay(day))}
        />
      </div>
    </div>
  );
}
