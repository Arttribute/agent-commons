export type CalendarViewMode = "month" | "week" | "day" | "agenda";

export interface CalendarItem {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay?: boolean;
  continues?: boolean;
  status?: string;
  detail?: string;
  isRecurring?: boolean;
  isHistorical?: boolean;
  isDraggable?: boolean;
  isResizable?: boolean;
}

export const DEFAULT_EVENT_DURATION_MS = 30 * 60_000;
export const MIN_EVENT_DURATION_MS = 15 * 60_000;
