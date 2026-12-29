"use client";

import { useMemo, useState } from "react";
import type { Task } from "@agent-commons/sdk";
import { useToast } from "@/hooks/use-toast";
import { ScheduleCalendar } from "@/components/calendar/schedule-calendar";
import { TaskEventPopover } from "./task-event-popover";
import { EditTaskDialog } from "./edit-task-dialog";
import { useTaskCalendarEvents } from "./use-task-calendar-events";

export function TaskCalendarView({
  tasks,
  agentMap,
  actionLoading,
  onOpenTask,
  onExecute,
  onCancel,
  onSchedule,
  onDelete,
  onCreateAt,
  rescheduleTask,
  updateTask,
}: {
  tasks: Task[];
  agentMap: Map<string, string>;
  actionLoading: string | null;
  onOpenTask: (taskId: string) => void;
  onExecute: (taskId: string) => void;
  onCancel: (taskId: string) => void;
  onSchedule: (task: Task) => void;
  onDelete: (taskId: string) => void;
  onCreateAt: (date: Date) => void;
  rescheduleTask: (taskId: string, patch: { scheduledFor?: Date; estimatedDuration?: number }) => Promise<Task | null>;
  updateTask: (taskId: string, patch: { title?: string; description?: string; priority?: number }) => Promise<Task | null>;
}) {
  const { toast } = useToast();
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  const events = useTaskCalendarEvents(tasks);
  const eventsById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const selectedEvent = selectedTaskId ? eventsById.get(selectedTaskId) : undefined;
  const editingTask = editingTaskId ? tasks.find((t) => t.taskId === editingTaskId) : undefined;

  const handleReschedule = async (taskId: string, newStart: Date) => {
    if (newStart.getTime() < Date.now()) {
      toast({ title: "Can't schedule a task in the past", variant: "destructive" });
      return;
    }
    const result = await rescheduleTask(taskId, { scheduledFor: newStart });
    if (!result) {
      toast({
        title: "Couldn't reschedule task",
        description: "The task may be running or already finished.",
        variant: "destructive",
      });
    }
  };

  const handleSlotClick = (date: Date) => {
    if (date.getTime() < Date.now()) {
      toast({ title: "Can't schedule a task in the past", variant: "destructive" });
      return;
    }
    onCreateAt(date);
  };

  const handleResize = async (taskId: string, newDurationMs: number) => {
    const result = await rescheduleTask(taskId, { estimatedDuration: newDurationMs });
    if (!result) {
      toast({
        title: "Couldn't resize task",
        variant: "destructive",
      });
    }
  };

  const handleEditSave = async (patch: { title?: string; description?: string; priority?: number }) => {
    if (!editingTaskId) return;
    const result = await updateTask(editingTaskId, patch);
    if (!result) {
      toast({ title: "Couldn't save task changes", variant: "destructive" });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScheduleCalendar
        events={events}
        preferenceKey="tasks"
        onEventClick={setSelectedTaskId}
        onSlotClick={handleSlotClick}
        onReschedule={handleReschedule}
        onResize={handleResize}
      />

      {selectedEvent && (
        <TaskEventPopover
          event={selectedEvent}
          agentName={agentMap.get(selectedEvent.task.agentId) ?? "Unknown agent"}
          isActing={actionLoading === selectedEvent.id}
          onClose={() => setSelectedTaskId(null)}
          onEdit={(taskId) => {
            setSelectedTaskId(null);
            setEditingTaskId(taskId);
          }}
          onExecute={(taskId) => {
            onExecute(taskId);
            setSelectedTaskId(null);
          }}
          onSchedule={(task) => {
            setSelectedTaskId(null);
            onSchedule(task);
          }}
          onCancel={(taskId) => {
            onCancel(taskId);
            setSelectedTaskId(null);
          }}
          onDelete={(taskId) => {
            onDelete(taskId);
            setSelectedTaskId(null);
          }}
          onOpenTask={onOpenTask}
        />
      )}

      {editingTask && (
        <EditTaskDialog task={editingTask} onClose={() => setEditingTaskId(null)} onSave={handleEditSave} />
      )}
    </div>
  );
}
