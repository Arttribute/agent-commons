"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarPlus, ChevronDown, ExternalLink, FileText, Loader2, Search, X } from "lucide-react";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import { Input } from "@/components/ui/input";
import { PrivateInput } from "@/components/ui/private-input";
import { MeetingButton, MeetingHint } from "./meeting-controls";

const platforms = {
  zoom: { name: "Zoom", schedule: "https://zoom.us/meeting/schedule",
    create: "meeting:write:meeting", details: "meeting:read:meeting", transcript: "cloud_recording:read:meeting_transcript" },
  teams: { name: "Microsoft Teams", schedule: "https://teams.microsoft.com/l/meeting/new",
    create: "Calendars.ReadWrite", details: "OnlineMeetings.Read", transcript: "OnlineMeetingTranscript.Read.All" },
};
type Platform = keyof typeof platforms;
type Result = {
  title?: string; startsAt?: string; meetingId?: string; joinUrl?: string; text?: string;
  transcripts?: { transcriptId: string; createdAt?: string }[];
};
export const directApp = (item: ToolCatalogItem) => item.id === "oauth:zoom" || item.id === "oauth:teams";

export function DirectMeetingSection() {
  const [open, setOpen] = useState(false);
  return <details className="group border-t pt-2" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm">
      <img width="16" height="16" src="/brand-icons/zoom.png" alt="" />
      <img width="16" height="16" src="/brand-icons/teams.png" alt="" /> Zoom &amp; Teams
      <ChevronDown className="ml-auto size-4 text-muted-foreground group-open:rotate-180" aria-hidden />
    </summary>
    {open && <DirectAccounts />}
  </details>;
}

function DirectAccounts() {
  const [items, setItems] = useState<ToolCatalogItem[]>();
  const [selected, select] = useState<Platform>("zoom");
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/tools/catalog", { cache: "no-store", signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (!controller.signal.aborted) setItems(data?.items ?? []); })
      .catch(() => { if (!controller.signal.aborted) setItems([]); });
    return () => controller.abort();
  }, []);
  if (!items) return <Loader2 className="size-4 animate-spin" aria-label="Checking accounts" />;
  const item = items.find(i => i.id === "oauth:" + selected);
  return <div className="space-y-3 py-2 text-xs">
    <div className="flex w-fit items-center gap-0.5 rounded-lg bg-muted p-0.5">
      {(["zoom", "teams"] as const).map(key => <button key={key} type="button" aria-pressed={selected === key}
        onClick={() => select(key)} className="h-8 rounded-md px-3 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
        {key === "zoom" ? "Zoom" : "Teams"}
      </button>)}
    </div>
    {item ? <>
      <DirectMeetingControls key={item.id} item={item} />
      {item.status !== "needs_configuration" &&
        <a href={"/studio/customize/tools?app=" + encodeURIComponent(item.id)} className="inline-block underline underline-offset-2">
          {item.status === "connected" ? "Manage permissions" : "Connect " + item.displayName}
        </a>}
    </> : <span className="text-muted-foreground">Account status unavailable</span>}
  </div>;
}

export function DirectMeetingControls({ item }: { item: ToolCatalogItem }) {
  const platform = item.id === "oauth:teams" ? "teams" : "zoom";
  if (item.status !== "connected") {
    return <div className="flex flex-wrap items-center gap-1 text-xs">
      <a className="inline-flex h-8 items-center gap-1.5 text-foreground underline underline-offset-2" href={platforms[platform].schedule}
        rel="noreferrer" target="_blank"><ExternalLink className="size-3.5" />Schedule in {platforms[platform].name}</a>
      <MeetingHint label="About scheduling">{item.status === "needs_configuration" && item.statusLabel + ". "}
        Create the meeting there. To invite an agent, use the private join field after participants agree.
      </MeetingHint>
    </div>;
  }
  return <Controls key={platform + item.oauthConnectionId} item={item} platform={platform} />;
}

// Nothing here is sent to a model. Dispose of private results on account or tab changes.
function Controls({ item, platform }: { item: ToolCatalogItem; platform: Platform }) {
  const config = platforms[platform];
  const teams = platform === "teams";
  const can = (key: "create" | "details" | "transcript") => !!item.oauthConnectionId && item.grantedScopes?.includes(config[key]);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [minutes, setMinutes] = useState(30);
  const [meeting, setMeeting] = useState("");
  const [result, show] = useState<Result>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const schedule = useRef<HTMLDetailsElement>(null);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const valid = teams ? !!meeting.trim() : /^\d{9,11}$/.test(meeting);
  const meetingId = result?.meetingId || (!teams || !can("details") ? meeting : "");
  const transcripts = teams && result?.transcripts;

  async function run(action: "create" | "details" | "transcripts" | "transcript", input: object) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setNotice("");
    setBusy(true);
    try {
      const response = await fetch("/api/connected-apps/" + platform, {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal: controller.signal,
        body: JSON.stringify({ connectionId: item.oauthConnectionId, confirmed: true, action, ...input }),
      });
      if (!response.ok) throw new Error();
      const data: Result = await response.json();
      if (action === "create") {
        setMeeting(teams ? (can("details") ? data.joinUrl || "" : "") : data.meetingId || "");
        setTitle(""); setStart("");
        if (schedule.current) schedule.current.open = false;
      }
      show(action === "create" || action === "details" ? data : { ...result, text: undefined, ...data });
    } catch {
      if (!controller.signal.aborted) setNotice(action === "create" ?
        "Couldn’t confirm creation. Check " + config.name + " before trying again." :
        "Check meeting access and transcript availability.");
    } finally {
      current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="@container min-w-0 space-y-2 text-xs">
    <fieldset disabled={busy} className="min-w-0 space-y-2">
      {can("create") && <details ref={schedule} className="group/new">
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 font-medium">
          <CalendarPlus className="size-4" />Schedule a meeting
          <ChevronDown className="ml-auto size-3.5 group-open/new:rotate-180" />
        </summary>
        <div className="space-y-2 py-2">
          <Input value={title} aria-label="Meeting title" placeholder="Meeting title" maxLength={160} autoComplete="off"
            className="h-9 text-sm" onChange={e => setTitle(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <Input type="datetime-local" aria-label="Start in your time zone" value={start} onChange={e => setStart(e.target.value)}
              className="h-9 min-w-0 max-w-full flex-[1_1_13rem] [@container(max-width:26rem)]:basis-full text-xs [color-scheme:light] dark:[color-scheme:dark]" />
            <select aria-label="Duration" value={minutes} onChange={e => setMinutes(Number(e.target.value))}
              className="h-9 rounded-md border bg-background px-2 [@container(max-width:26rem)]:flex-1">
              {[15, 30, 45, 60, 90, 120].map(n => <option key={n} value={n}>{n} min</option>)}
            </select>
            <MeetingButton label="Create meeting" variant="default"
              disabled={!title.trim() || !(Date.parse(start) > Date.now())}
              onClick={() => void run("create", { title: title.trim(), startsAt: new Date(start).toISOString(), minutes })}>
              <CalendarPlus className="size-4" />
            </MeetingButton>
          </div>
          <p className="text-muted-foreground">Your local time · No guests or agent invited</p>
        </div>
      </details>}
      {(can("details") || can("transcript")) && <div className="flex flex-wrap items-center gap-1.5">
        <PrivateInput placeholder={teams ? can("details") ? "Teams meeting link" : "Graph meeting ID" : "Zoom meeting ID"}
          aria-label={teams ? can("details") ? "Teams meeting link" : "Graph meeting ID" : "Zoom meeting ID"}
          value={meeting} maxLength={teams ? 3000 : 16}
          onPrivateChange={s => { setMeeting(teams ? s : s.replace(/\s/g, "")); show(undefined); setNotice(""); }}
          className="h-9 min-w-0 flex-[1_1_8rem] text-xs" />
        {can("details") && <MeetingButton label="View details" disabled={!valid}
          onClick={() => void run("details", teams ? { joinUrl: meeting } : { meetingId: meeting })}><Search className="size-4" /></MeetingButton>}
        {can("transcript") && <MeetingButton label={teams ? "Find transcripts" : "Open transcript"} disabled={!meetingId || (!teams && !valid)}
          onClick={() => void run(teams ? "transcripts" : "transcript", { meetingId })}><FileText className="size-4" /></MeetingButton>}
      </div>}
      {result && <div className="min-w-0 space-y-2 rounded-lg bg-muted/50 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 break-words font-medium">{result.title || "Private result"}</span>
          <MeetingButton label="Clear" variant="ghost" onClick={() => { setMeeting(""); show(undefined); setNotice(""); }}><X className="size-4" /></MeetingButton>
        </div>
        {result.startsAt && <p>{new Date(result.startsAt).toLocaleString()}</p>}
        {result.joinUrl && <button className="inline-flex h-7 items-center gap-1 underline underline-offset-2" type="button"
          onClick={() => window.open(result.joinUrl, "_blank", "noopener,noreferrer")}>
          Open in {config.name}<ExternalLink className="size-3.5" />
        </button>}
        {transcripts && !transcripts.length && <p>No transcripts available.</p>}
        {transcripts && transcripts.map((row, i) => <button key={row.transcriptId} type="button"
          className="flex min-h-8 items-center gap-1.5 underline underline-offset-2"
          onClick={() => void run("transcript", { meetingId, transcriptId: row.transcriptId })}>
          <FileText className="size-3.5" />{row.createdAt ? new Date(row.createdAt).toLocaleString() : "Transcript " + (i + 1)}
        </button>)}
        {result.text && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans">{result.text}</pre>}
      </div>}
    </fieldset>
    {busy && <Loader2 className="size-4 animate-spin" aria-label="Working" />}
    {notice && <p role="alert" className="text-muted-foreground">{notice}</p>}
  </div>;
}
