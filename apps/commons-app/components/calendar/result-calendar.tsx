"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { format, isSameDay, subDays } from "date-fns";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { CalendarItem } from "./types";

const Calendar = dynamic(() => import("./schedule-calendar").then((m) => m.ScheduleCalendar));

export function ResultCalendar({ events }: { events: CalendarItem[] }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<CalendarItem>();
  if (!events.length) return null;
  const first = events.find((e) => +e.end > Date.now()) || events[events.length - 1];
  const end = selected && (selected.allDay ? subDays(selected.end, 1) : selected.end);
  return (
    <div className="not-prose my-2">
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarDays /> View on calendar · {events.length === 500 ? "First 500" : events.length}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[88dvh] max-w-5xl flex-col gap-2 p-2 sm:p-4">
          <DialogHeader className="px-2 pr-8 text-left">
            <DialogTitle>Calendar</DialogTitle>
            <DialogDescription>Events in this result, in your local time.</DialogDescription>
          </DialogHeader>
          <Calendar
            events={events}
            initialDate={first.start}
            onEventClick={(id) => setSelected(events.find((e) => e.id === id))}
          />
        </DialogContent>
      </Dialog>
      {selected && end && (
        <Dialog open onOpenChange={() => setSelected(undefined)}>
          <DialogContent className="break-words">
            <DialogHeader>
              <DialogTitle className="pr-6">{selected.title}</DialogTitle>
              <DialogDescription>
                {format(selected.start, selected.allDay ? "EEE, MMM d, yyyy" : "EEE, MMM d, yyyy · h:mm a")}
                {(!isSameDay(selected.start, end) || (!selected.allDay && +end - +selected.start > 60_000)) &&
                  " – " +
                    format(
                      end,
                      selected.allDay
                        ? "MMM d, yyyy"
                        : isSameDay(selected.start, end)
                        ? "h:mm a"
                        : "MMM d, yyyy · h:mm a"
                    )}
                {selected.allDay && " · All day"}
              </DialogDescription>
            </DialogHeader>
            {selected.detail && <p className="text-sm">{selected.detail}</p>}
            {selected.status && <p className="text-xs capitalize">{selected.status}</p>}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
