import type { Task } from "@agent-commons/sdk";
import type { CalendarItem } from "../../calendar/types";

export interface CalendarEvent extends CalendarItem {
  task: Task;
  status: Task["status"];
}
