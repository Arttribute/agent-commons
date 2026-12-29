"use client";

import { useDraggable } from "@dnd-kit/core";
import { format } from "date-fns";
import { Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { statusConfig } from "../tasks/status-config";
import type { CalendarItem } from "./types";

const BLOCK_CLASS: Record<string, string> = {
  pending: "bg-slate-500/10 border-slate-500/30 border-l-slate-500",
  started: "bg-blue-500/10 border-blue-500/30 border-l-blue-500",
  running: "bg-amber-500/10 border-amber-500/30 border-l-amber-500",
  completed: "bg-emerald-500/10 border-emerald-500/30 border-l-emerald-500",
  failed: "bg-red-500/10 border-red-500/30 border-l-red-500",
  paused: "bg-amber-500/5 border-dashed border-amber-500/40 border-l-amber-600",
  cancelled: "bg-muted border-border border-l-muted-foreground/40",
};

export function EventBlock({
  event,
  top,
  height,
  left,
  width,
  onClick,
}: {
  event: CalendarItem;
  top: number;
  height: number;
  left: number;
  width: number;
  onClick: (taskId: string) => void;
}) {
  const move = useDraggable({ id: event.id, disabled: !event.isDraggable });
  const resize = useDraggable({ id: `resize:${event.id}`, disabled: !event.isResizable });

  const config = statusConfig[event.status ?? "event"] ?? { label: "Event" };
  const moveTransform = move.transform
    ? `translate3d(${move.transform.x}px, ${move.transform.y}px, 0)`
    : undefined;

  return (
    <div
      ref={move.setNodeRef}
      {...move.listeners}
      {...(event.isDraggable ? move.attributes : {})}
      role="button"
      tabIndex={0}
      aria-label={event.title + " " + format(event.start, "h:mm a")}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onClick(event.id);
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick(event.id);
      }}
      style={{
        position: "absolute",
        top,
        height: Math.max(height, 22),
        left: `${left}%`,
        width: `${width}%`,
        transform: moveTransform,
        zIndex: move.isDragging ? 50 : 10,
      }}
      className={cn(
        "overflow-hidden rounded-md border border-l-2 px-1.5 py-1 text-left text-[11px] leading-4",
        BLOCK_CLASS[event.status ?? "event"] ?? "border-blue-500/25 border-l-blue-500 bg-blue-500/10",
        event.isHistorical && "opacity-60",
        event.isDraggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        move.isDragging && "shadow-md ring-1 ring-border"
      )}
      title={`${event.allDay ? "All day" : event.continues ? "Continued" : format(event.start, "h:mm a")} · ${
        event.title
      } · ${config.label}`}
    >
      <div className="flex items-center gap-1 truncate">
        {event.isRecurring && <Repeat className="h-2.5 w-2.5 shrink-0 text-muted-foreground" />}
        <span className="truncate text-foreground">{event.title}</span>
      </div>

      {height >= 44 && (
        <p className="truncate text-[11px]">
          {event.continues ? "Continued" : format(event.start, "h:mm a")}
        </p>
      )}
      {event.isResizable && (
        <div
          ref={resize.setNodeRef}
          {...resize.listeners}
          {...resize.attributes}
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
        />
      )}
    </div>
  );
}
