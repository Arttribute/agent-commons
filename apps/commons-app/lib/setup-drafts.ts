import type { Cadence, PurposeDraft, SetupStep } from "./agent-setup";
import type { ToolCatalogItem } from "./tools/catalog";

export type RoutineDraft = {
  id: string;
  title: string;
  description: string;
  cadence?: Cadence;
  time?: string;
  day?: number;
  date?: string;
};

export type SetupDraft = {
  summary: string;
  profile?: PurposeDraft;
  tasks?: RoutineDraft[];
  apps?: string[];
  appearance?: string;
  tools?: string;
  routines?: string;
  computer?: string;
};

export function routineLabel(draft: RoutineDraft, local: boolean) {
  const { cadence, day, date, time } = draft;
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
  const clock = new Date(2000, 0, 1, Number(time.slice(0, 2)), Number(time.slice(3)))
    .toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (cadence === "daily") return `Every day at ${clock}`;
  if (cadence === "weekdays" && !local) return `Weekdays at ${clock}`;
  if (cadence === "weekly" && day !== undefined && day >= 0 && day <= 6)
    return `Every ${new Date(2023, 0, day + 1).toLocaleDateString(undefined, { weekday: "long" })} at ${clock}`;
  if (cadence === "once" && date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const at = new Date(date + "T" + time);
    if (at.getTime() > Date.now() && at.getDate() === Number(date.slice(8)))
      return `${at.toLocaleDateString(undefined, { dateStyle: "medium" })} at ${clock}`;
  }
}

const clean = (s: unknown, limit: number) =>
  typeof s === "string" && s.trim().length <= limit ? s.trim() : "";
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

// A proposal can populate an editor. Only the owner's action on that editor
// can produce a profile update or a scheduler request.
function routines(value: unknown): RoutineDraft[] | undefined {
  if (!Array.isArray(value)) return;
  const result: RoutineDraft[] = [];
  for (const item of value.slice(0, 8)) {
    if (!record(item)) continue;
    const title = clean(item.title, 96);
    const description = clean(item.description, 4000);
    if (!title || !description) continue;
    const id = clean(item.id, 64).replace(/[^\w-]/g, "") || title;
    if (result.some((task) => task.id === id)) continue;
    const { cadence, day } = item;
    result.push({
      id, title, description,
      cadence: cadence === "weekly" || cadence === "weekdays" || cadence === "once" || cadence === "daily" ? cadence : undefined,
      day: typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6 ? day : undefined,
      time: clean(item.time, 5),
      date: clean(item.date, 10),
    });
  }
  return result.length || !value.length ? result : undefined;
}

export function profileSummary(description: string) {
  const firstPerson = description.replace(/^I (?:help you |can )/i, "I’ll ");
  return /^I(?: |’|')/.test(firstPerson) ? firstPerson : description;
}

// Keep form data out of the transcript from the first streamed delimiter,
// including older two-section drafts. Never show a half-written JSON block.
export function setupDraft(text: string, streaming: boolean, legacy?: PurposeDraft): SetupDraft | undefined {
  const start = /(?:^|\n)\s*(?:`{1,3}|#{1,4}\s*(?:description\b|$)|\*\*description\b|\{(?=\s*"|\s*$))/i.exec(text);
  if (!start && !legacy) return;
  const summary = text.slice(0, start?.index ?? 0).trim();
  if (streaming) return { summary };
  if (legacy) return { summary: summary || profileSummary(legacy.description), profile: legacy };
  const raw = text.slice(start?.index).trim().replace(/^```(?:commons-setup|json)?\s*/i, "").replace(/\s*```$/, "");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    if (!/commons-setup|["](?:tasks|description|instructions)["]|^#{1,4}\s*description/i.test(raw)) return;
    return { summary: summary || "I couldn’t finish that draft. Please ask me to try again." };
  }
  if (!record(data)) return;
  const description = clean(data.description, 2000);
  const instructions = clean(data.instructions, 20000);
  const tasks = routines(data.tasks);
  if (!description && !instructions && !tasks && !text.includes("commons-setup")) return;
  return {
    summary: summary || profileSummary(description) || (tasks ? "Here’s what I suggest." : "Please ask me to try again."),
    profile: description && instructions ? { description, instructions } : undefined,
    apps: Array.isArray(data.apps) ? data.apps.slice(0, 10).map((a) => clean(a, 70)).filter(Boolean) : [],
    tasks,
    appearance: clean(data.appearance, 240),
    tools: clean(data.tools, 240),
    routines: clean(data.routines, 240),
    computer: clean(data.computer, 240),
  };
}

const aliases: Record<string, RegExp> = {
  "oauth:zoom": /\bzoom\b/i,
  "oauth:teams": /\b(?:microsoft teams|teams (?:meeting|transcript|calendar|call))\b/i,
  "meeting:recall": /\b(?:recall|meetings?|google meet|notetaker|transcribe|join (?:a |my )?(?:zoom|teams))\b/i,
  "google:gmail": /\b(?:gmail|inbox|e-?mails?|mailbox)\b/i,
  "google:meet": /\b(?:meet settings|meet room|smart notes|automatic transcripts?|auto-transcribe)\b/i,
  "google:calendar": /\b(?:calendar|meetings?|appointments?|availability)\b/i,
  "google:drive": /\b(?:drive|shared files?|folders?)\b/i,
  "google:docs": /\b(?:docs?|documents?)\b/i,
  "google:sheets": /\b(?:sheets?|spreadsheets?)\b/i,
  "google:slides": /\b(?:slides?|presentations?|decks?)\b/i,
  "oauth:github": /\b(?:github|repos?|repositories|pull requests?|commits?|prs?)\b/i,
  "oauth:slack": /\b(?:slack|channels?)\b/i,
  "oauth:hubspot": /\b(?:hubspot|crm|leads?)\b/i,
};

export function rankApps(items: ToolCatalogItem[], recommended: string[], goal: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const rank = (item: ToolCatalogItem) => {
    const name = item.displayName.toLowerCase();
    const names = [item.id, name, item.id.split(":").at(-1) ?? ""].map(norm).filter(Boolean);
    const exact = recommended.findIndex((app) => names.includes(norm(app)));
    if (exact >= 0) return exact;
    if (recommended.length) return Infinity;
    if (item.id === "meeting:recall" && /\b(join|attend|present|participate|listen in)\b/i.test(goal) &&
        /\b(meetings?|meet|zoom|teams|call)\b/i.test(goal)) return 90;
    const index = name ? goal.toLowerCase().indexOf(name) : -1;
    if (index >= 0) return 100 + index;
    const related = aliases[item.id]?.exec(goal);
    if (related) return 10000 + related.index;
    return Infinity;
  };
  return items.map((item) => ({ item, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank);
}

export function localSetupHelp(step: SetupStep) {
  const base = `We’re setting you up. Current step is ${step}. Be brief, personal and use earlier answers. Only advise. I will confirm each change on the card. Do not perform actions or start work.`;
  const tasks = "For routines reuse earlier requests. Ask about missing details, never guess timing. Each draft has id, title, description, cadence (daily, weekly or once), time (local HH:MM), day (weekly, 0 Sunday to 6 Saturday) or date (once, YYYY-MM-DD).";
  if (step === "routines") return `${base} ${tasks} For a task request, end with a fenced commons-setup JSON object containing the current tasks array.`;
  if (step !== "purpose" && step !== "review") return base;
  return `${base} Ask one focused question if needed. When ready, summarize my goal in first person, then append one fenced commons-setup JSON object with description (one sentence), instructions (specific second-person system prompt with limits), and tasks (array). ${tasks} For review refine the role with all answers, preserving my edits and approvals.`;
}
