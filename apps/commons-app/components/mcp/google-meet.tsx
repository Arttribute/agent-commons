"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ExternalLink, History, Loader2, Plus, SlidersHorizontal } from "lucide-react";
import type { ToolCatalogItem } from "@/lib/tools/catalog";
import { Button } from "@/components/ui/button";
import { PrivateInput } from "@/components/ui/private-input";
import { MeetingButton, MeetingHint, MeetingSwitch } from "./meeting-controls";

const manage = "/studio/customize/tools?app=google%3Ameet";
const prefix = "https://www.googleapis.com/auth/meetings.space.";
type Settings = { transcription: boolean; smartNotes: boolean };
type Room = Settings & { code: string; url: string };
type Call = { name: string; startTime?: string };
type File = Call & { url?: string; state?: string };
type Listing = { records?: Call[]; files?: File[]; nextPageToken?: string };
type Selection = { action: "records"; meeting: string } | { action: "transcripts" | "smartNotes"; record: string };

export function GoogleMeetSection() {
  const [open, setOpen] = useState(false);
  return <details className="group border-t pt-2" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm">
      <img src="/brand-icons/google-meet.png" width="16" height="16" alt="" />Google Meet
      <ChevronDown className="ml-auto size-4 text-muted-foreground group-open:rotate-180" aria-hidden />
    </summary>
    {open && <MeetAccount />}
  </details>;
}

function MeetAccount() {
  const [item, setItem] = useState<ToolCatalogItem | null>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/tools/catalog", { cache: "no-store", signal: controller.signal })
      .then(r => r.ok ? r.json() : null).then(data => {
        if (!controller.signal.aborted) setItem(data?.items?.find((i: ToolCatalogItem) => i.id === "google:meet") ?? null);
      }).catch(() => { if (!controller.signal.aborted) setItem(null); });
    return () => controller.abort();
  }, []);
  if (item === undefined) return <Loader2 aria-label="Checking Meet access" className="size-4 animate-spin" />;
  return <div className="space-y-2 py-2 text-xs">
    <p className="text-muted-foreground">Use Join or schedule for a live agent, voice or presentations.</p>
    {item?.status === "connected" && <GoogleMeetControls item={item} />}
    <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
      <a className="underline underline-offset-2" href={manage}>
        {item?.status === "connected" ? "Manage permissions" : "Connect Google Meet"}
      </a>
      {item?.status !== "connected" && <span>Room settings only</span>}
      {!!item?.pendingScopes?.length && <span>New rooms and past calls await verification.</span>}
    </div>
  </div>;
}

// Mounted only while the owner has the private controls open. Keep links and
// provider responses out of URLs, browser persistence, chat and tool results.
export function GoogleMeetControls({ item }: { item: ToolCatalogItem }) {
  const has = (key: string) => item.oauthConnectionId && item.grantedScopes?.includes(prefix + key)
    && !item.pendingScopes?.includes(prefix + key) && !item.disabledScopes?.includes(prefix + key);
  const [meeting, setMeeting] = useState("");
  const [room, setRoom] = useState<Room>();
  const [draft, setDraft] = useState<Settings>({ transcription: false, smartNotes: false });
  const [consent, setConsent] = useState(false);
  const [page, setPage] = useState<{ selection: Selection; data: Listing }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const valid = /^(?:https:\/\/meet\.google\.com\/)?[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/i.test(meeting.trim());
  const changes = {
    ...(room && room.transcription !== draft.transcription && { transcription: draft.transcription }),
    ...(room && room.smartNotes !== draft.smartNotes && { smartNotes: draft.smartNotes }),
  };
  const capture = !!(changes.transcription || changes.smartNotes);

  function clear(value: string) {
    setMeeting(value);
    setRoom(undefined);
    setConsent(false);
    setPage(undefined);
    setNotice("");
    setError("");
  }

  async function run(input: Selection | { action: "settings" | "update" | "create" }, pageToken?: string) {
    if (busy || !item.oauthConnectionId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { action } = input;
      const response = await fetch("/api/connected-apps/google-meet", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ ...input, confirmed: true, connectionId: item.oauthConnectionId, pageToken,
          ...(action === "settings" && { meeting }),
          ...(action === "update" && { meeting, ...changes, consent }),
        }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        setError(failure?.code === "MEET_FEATURE_UNAVAILABLE" ? "Google hasn’t enabled this setting for your account. Check your Workspace plan or ask your administrator." :
          response.status === 403 ? "Check your host access, permissions and Workspace plan." :
          "Couldn’t confirm this request. Check Meet and your permissions before retrying.");
        return;
      }
      const data = await response.json();
      if (input.action === "records" || input.action === "transcripts" || input.action === "smartNotes") {
        setPage({ selection: input, data });
      } else {
        clear(data.code);
        setRoom(data);
        setDraft({ transcription: data.transcription, smartNotes: data.smartNotes });
        if (action === "update") setNotice("Room settings saved");
        if (action === "create") setNotice("Room created");
      }
    } catch { setError("Check Google Meet before retrying."); }
    finally { setBusy(false); }
  }
  if (!has("created") && !has("settings") && !has("readonly")) return null;
  return <div className="min-w-0 space-y-2 text-xs [container-type:inline-size]">
    <div className="flex min-h-8 items-center gap-1">
      <span className="font-medium">Private room controls</span>
      <MeetingHint label="About Google Meet controls">Changes apply to future calls using this link. Google manages plan access and saves files in Workspace. To send an agent, use Join or schedule.</MeetingHint>
      {busy && <Loader2 aria-label="Contacting Google Meet" className="size-4 animate-spin" />}
      {has("created") && <MeetingButton className="ml-auto" label="Create room" disabled={busy} onClick={() => void run({ action: "create" })}><Plus aria-hidden /></MeetingButton>}
    </div>
    {(has("settings") || has("readonly")) && <div className="flex min-w-0 items-center gap-1.5">
      <PrivateInput aria-label="Google Meet link or code" placeholder="Meet link or code" maxLength={72}
        className="h-9 min-w-0 flex-1 text-sm" value={meeting} disabled={busy} onPrivateChange={clear} />
      {has("settings") && <MeetingButton label="Settings" disabled={!valid || busy} onClick={() => void run({ action: "settings" })}>
        <SlidersHorizontal aria-hidden /></MeetingButton>}
      {has("readonly") && <MeetingButton label="Past calls" disabled={!valid || busy} onClick={() => void run({ action: "records", meeting })}>
        <History aria-hidden /></MeetingButton>}
    </div>}
    {meeting && !valid && <p>Use a code like abc-defg-hij or a direct link without extras.</p>}
    {room && <div>
      <a className="inline-flex items-center gap-1 underline underline-offset-2" href={room.url} target="_blank" rel="noreferrer">
        Open in Google Meet <ExternalLink className="size-3" aria-hidden />
      </a>
      {has("settings") && <>
        <MeetingSwitch title="Auto-transcribe" disabled={busy} checked={draft.transcription}
          onChange={transcription => { setConsent(false); setNotice(""); setDraft({ ...draft, transcription }); }} />
        <MeetingSwitch title="Smart notes" disabled={busy} checked={draft.smartNotes}
          hint="Google takes notes with Gemini when your account and host settings allow it."
          onChange={smartNotes => { setConsent(false); setNotice(""); setDraft({ ...draft, smartNotes }); }} />
        {capture && <label className="flex items-start gap-2 py-2">
          <input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
          I have permission and will obtain participant consent for calls using this link.
        </label>}
        {!!Object.keys(changes).length && <Button type="button" size="sm" disabled={busy || (capture && !consent)}
          onClick={() => void run({ action: "update" })}>Save room settings</Button>}
      </>}
    </div>}
    {page && <div className="divide-y">
      {page.data.records?.map(call => <div key={call.name} className="flex flex-wrap items-center gap-2 py-2">
        <span className="mr-auto">{call.startTime ? new Date(call.startTime).toLocaleString() : "Call"}</span>
        <button type="button" disabled={busy} className="underline" onClick={() => void run({ action: "transcripts", record: call.name })}>Transcripts</button>
        <button type="button" disabled={busy} className="underline" onClick={() => void run({ action: "smartNotes", record: call.name })}>Notes</button>
      </div>)}
      {page.data.files?.map((file, i) => <div key={file.name} className="py-2">
        {file.url ? <a href={file.url} target="_blank" rel="noreferrer" className="underline">
          Open {page.selection.action === "transcripts" ? "transcript" : "notes"} {i + 1} in Docs
        </a> : <span>Document in progress</span>}
      </div>)}
      {!page.data.files?.length && !page.data.records?.length && <p role="status" className="py-2">Nothing available yet.</p>}
      {page.data.nextPageToken && <Button type="button" size="sm" variant="ghost" disabled={busy}
        onClick={() => void run(page.selection, page.data.nextPageToken)}>Next page</Button>}
    </div>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}
