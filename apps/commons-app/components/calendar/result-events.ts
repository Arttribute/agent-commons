import { addDays, isValid, parseISO } from "date-fns";
import type { CalendarItem } from "./types";

type Row = Record<string, unknown>;
const object = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const string = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function time(value: unknown) {
  const raw = string(object(value) ? value.dateTime ?? value.date : value);
  if (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d.*)?$/.test(raw)) return;
  const date = parseISO(raw);
  if (isValid(date)) return { date, allDay: raw.length === 10 };
}

/** Only explicit event fields qualify. Don't infer dates from chat prose, IDs or audit timestamps. */
export function resultEvents(values: unknown[]): CalendarItem[] {
  const events = new Map<string, CalendarItem>();
  let remaining = 5000;
  function visit(value: unknown, depth: number) {
    if (depth > 5 || events.size >= 500 || --remaining < 0) return;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (remaining <= 0 || events.size >= 500) break;
        visit(item, depth + 1);
      }
      return;
    }
    if (!object(value)) return;
    const title =
      string(value.summary) ||
      string(value.title) ||
      string(value.eventTitle) ||
      string(value.name) ||
      string(value.serviceName);
    const from = time(
      value.start ?? value.startTime ?? value.startsAt ?? value.startDate ?? value.start_time
    );
    if (!from || !title) {
      for (const key of ["data", "toolData", "result", "items", "events", "appointments", "output"]) {
        if (key in value) visit(value[key], depth + 1);
      }
      return;
    }
    const until = time(value.end ?? value.endTime ?? value.endsAt ?? value.endDate ?? value.end_time);
    const detail = string(value.location) || string(value.place);
    const id = JSON.stringify([string(value.id) || string(value._id) || title, +from.date, detail]);
    events.set(id, {
      id,
      title,
      detail,
      start: from.date,
      allDay: from.allDay,
      status: string(value.status) || undefined,
      end:
        until && until.date > from.date
          ? until.date
          : from.allDay
          ? addDays(from.date, 1)
          : new Date(+from.date + 60_000),
    });
  }
  visit(values, 0);
  return [...events.values()].sort((a, b) => +a.start - +b.start);
}
