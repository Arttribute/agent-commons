"use client";

import { useState } from "react";
import type { Task } from "@agent-commons/sdk";
import { Loader2, Pause, Play } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { patchTaskSchedule } from "@/hooks/use-tasks";
import { isLocalDesktopMode } from "@/lib/desktop-api-fetch";
import { hasSchedule, pausedSchedule, resumeNeedsConfirmation } from "./schedule";

export function ScheduleControl({ task, busy, onSchedule, menu }: {
  task: Task;
  busy: boolean;
  onSchedule: (task: Task) => void;
  menu?: boolean;
}) {
  if (!hasSchedule(task) || isLocalDesktopMode()) return null;
  const paused = pausedSchedule(task);
  const Icon = paused ? Play : Pause;
  const label = paused ? "Resume schedule" : "Pause schedule";
  const content = <>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}{label}</>;
  if (menu) return (
    <DropdownMenuItem disabled={busy} onClick={(event) => event.stopPropagation()} onSelect={() => onSchedule(task)}>
      {content}
    </DropdownMenuItem>
  );
  return <Button variant={paused ? "default" : "outline"} size="sm" className="gap-2" disabled={busy} onClick={() => onSchedule(task)}>{content}</Button>;
}

/** Keep confirmation outside menus and calendar popovers that close on selection. */
export function useScheduleControl(onSaved: (task: Task) => void) {
  const { toast } = useToast();
  const [pending, setPending] = useState<string | null>(null);
  const [overdue, setOverdue] = useState<Task | null>(null);

  async function save(task: Task, runIfOverdue = false) {
    const paused = !pausedSchedule(task);
    setPending(task.taskId);
    try {
      const updated = await patchTaskSchedule(task.taskId, { paused, runIfOverdue });
      if (updated.taskId !== task.taskId || Boolean(pausedSchedule(updated)) !== paused) {
        throw new Error("The schedule has changed. Refresh this page and try again.");
      }
      onSaved(updated);
      toast({
        title: paused ? "Schedule paused" : "Schedule resumed",
        description: paused
          ? updated.status === "running" ? "The current run will finish. Future runs are paused." : "Your task and past results are saved."
          : runIfOverdue ? "The task is queued to run now."
          : updated.nextRunAt ? "Next run " + new Date(updated.nextRunAt).toLocaleString() : undefined,
      });
    } catch (error) {
      toast({ title: "Couldn’t change this schedule", variant: "destructive",
        description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setPending(null);
    }
  }
  function toggle(task: Task) {
    if (resumeNeedsConfirmation(task)) setOverdue(task);
    else void save(task);
  }
  const confirmation = (
    <AlertDialog open={Boolean(overdue)} onOpenChange={(open) => { if (!open) setOverdue(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Run this task now?</AlertDialogTitle>
          <AlertDialogDescription>
            The scheduled time for “{overdue?.title}” has passed. Resuming will queue this one-time task immediately.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep paused</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (overdue) void save(overdue, true); }}>Resume and run now</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { pending, toggle, confirmation };
}
