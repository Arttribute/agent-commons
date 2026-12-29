import type { Task } from "@agent-commons/sdk";
import type { TaskStatus } from "../schedule";
import type { CalendarItem } from "../../calendar/types";

export interface CalendarEvent extends CalendarItem {
  task: Task;
  status: TaskStatus;
}
