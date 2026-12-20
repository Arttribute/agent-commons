import { addDays, format, isToday, startOfDay } from "date-fns";
import { cn } from "@/lib/utils";
import type { CalendarItem } from "./types";

export function Agenda({
  days,
  events,
  onOpenDay,
  onEventClick,
}: {
  days: Date[];
  events: CalendarItem[];
  onOpenDay: (day: Date) => void;
  onEventClick: (id: string) => void;
}) {
  return (
    <div className="min-h-0 flex-1 divide-y overflow-auto">
      {days.map((day) => {
        const start = startOfDay(day);
        const end = addDays(start, 1);
        const items = events.filter((e) => e.start < end && e.end > start);
        return (
          <div key={+day} className="flex items-start gap-2 px-2 py-2 sm:gap-5 sm:px-4">
            <button
              className={cn(
                "w-20 shrink-0 rounded-md py-2 text-sm hover:bg-muted",
                isToday(day) && "bg-primary font-medium text-primary-foreground hover:bg-primary/90"
              )}
              onClick={() => onOpenDay(day)}
            >
              {format(day, "EEE d")}
            </button>
            <div className="min-w-0 flex-1 space-y-1">
              {items.length === 0 && (
                <div className="p-2 text-xs text-muted-foreground">Nothing scheduled</div>
              )}
              {items.map((e) => (
                <button
                  key={e.id}
                  onClick={() => onEventClick(e.id)}
                  className="flex w-full flex-col gap-x-3 rounded-lg px-2 py-2 text-left hover:bg-muted focus-visible:ring-2 sm:flex-row sm:items-center"
                >
                  <span className="sm:w-40 shrink-0 text-xs tabular-nums text-muted-foreground">
                    {e.allDay
                      ? "All day"
                      : `${e.start < start ? "Earlier" : format(e.start, "h:mm a")} – ${
                          e.end > end ? "Continues" : format(e.end, "h:mm a")
                        }`}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-sm font-medium">{e.title}</span>
                  <span className="max-w-full truncate text-xs capitalize text-muted-foreground sm:max-w-[30%]">
                    {e.detail || e.status}
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
