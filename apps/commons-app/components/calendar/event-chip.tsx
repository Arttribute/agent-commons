"use client";

import { useDraggable } from "@dnd-kit/core";
import { format } from "date-fns";
import { Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { statusConfig } from "../tasks/status-config";
import type { CalendarItem } from "./types";

const DOT_CLASS: Record<string, string> = {
  pending: "bg-slate-400",
  started: "bg-blue-500",
  running: "bg-amber-500",
  completed: "bg-emerald-500",
  failed: "bg-red-500",
  paused: "bg-amber-600",
  cancelled: "bg-muted-foreground",
};

/** Soft status-tinted pill so the month grid reads at a glance */
const CHIP_CLASS: Record<string, string> = {
  pending: "bg-slate-500/10 hover:bg-slate-500/20",
  started: "bg-blue-500/10 hover:bg-blue-500/20",
  running: "bg-amber-500/10 hover:bg-amber-500/20",
  completed: "bg-emerald-500/10 hover:bg-emerald-500/20",
  failed: "bg-red-500/10 hover:bg-red-500/20",
  paused: "bg-amber-500/5 hover:bg-amber-500/15",
  cancelled: "bg-muted hover:bg-muted/80",
};

export function EventChip({ event, onClick }: { event: CalendarItem; onClick: (taskId: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: event.id,
    disabled: !event.isDraggable,
  });

  const config = statusConfig[event.status ?? "event"] ?? { label: "Event" };

  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...(event.isDraggable ? attributes : {})}
      onClick={(e) => {
        e.stopPropagation();
        onClick(event.id);
      }}
      style={
        transform
          ? {
              transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
              zIndex: isDragging ? 50 : undefined,
            }
          : undefined
      }
      className={cn(
        "flex w-full items-center gap-1.5 truncate rounded-md px-1.5 py-0.5 text-left text-[11px] leading-4 transition-colors",
        CHIP_CLASS[event.status ?? "event"] ?? "bg-blue-500/10 hover:bg-blue-500/20",
        event.isHistorical && "opacity-60",
        event.isDraggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        isDragging && "shadow-md ring-1 ring-border"
      )}
      title={`${event.allDay ? "All day" : event.continues ? "Continued" : format(event.start, "h:mm a")} · ${
        event.title
      } · ${config.label}`}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 shrink-0 rounded-full",
          DOT_CLASS[event.status ?? "event"] ?? "bg-blue-500"
        )}
      />
      {event.isRecurring && <Repeat className="h-2.5 w-2.5 shrink-0 text-muted-foreground" />}
      <span className="truncate text-foreground">
        {!event.allDay && (
          <span className="mr-1 tabular-nums">{event.continues ? "↳" : format(event.start, "HH:mm")}</span>
        )}
        {event.title}
      </span>
    </button>
  );
}
