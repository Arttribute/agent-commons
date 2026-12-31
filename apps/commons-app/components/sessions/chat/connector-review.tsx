'use client';

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, CircleAlert, CircleCheck, Clock3, Hand, Loader2, LockKeyhole, X } from "lucide-react";
import { reviewFields } from "@/lib/tools/review-fields";
import { privateResult } from "@/lib/tools/private-result";
import { MeetingHint } from "@/components/mcp/meeting-controls";
import { MeetingPlayback, libraryPlayback, playbackApproval, type Playback } from "@/components/mcp/meeting-playback";
import { MeetingPresenter } from "@/components/mcp/meeting-presenter";
import { MeetingLimit, MeetingPresence, defaultPresence, presenceApproval, usesMotion, type MeetingPreview } from "@/components/mcp/meeting-presence";
import { PrivateInput, type PrivateHandle } from "@/components/ui/private-input";
import { Button } from "@/components/ui/button";

export function reviewIds(results: unknown[]) {
  const ids = new Set<string>();
  for (let value of results) {
    try {
      for (let i = 0; i < 5; i++) {
        if (typeof value === "string") value = JSON.parse(value);
        const row = value as Record<string, unknown>;
        if (!row || typeof row !== "object") break;
        const id = row.connectorReviewId;
        if (typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id)) ids.add(id);
        value = row.toolData ?? row.data ?? row.output;
      }
    } catch { /* Other tool output. */ }
  }
  return Array.from(ids).slice(0, 10);
}

type MeetingOption = { key: string; platform: string; start?: string; suffix?: string };
type MeetingChoice = { choices: MeetingOption[]; kind: "scheduled" | "past" | "live"; automatic: boolean; fixed: boolean };
function meetingName(option: MeetingOption) {
  const date = option.start && new Date(option.start).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  return [option.platform, date, option.suffix && "…" + option.suffix].filter(Boolean).join(" · ");
}

type Preview = { meetingChoice?: MeetingChoice; meetingShare?: { agentId: string }; calendarInvite?: { actionId: string; joinAt: string }; generation?: { model: string }; meeting?: MeetingPreview; meetingChat?: boolean; id: string; title: string; account?: string; args: Record<string, unknown>; expiresAt: string };

type Decision = "approve" | "reject";
type Receipt = { title?: string; state: "approved" | "declined" | "expired" | "error"; message: string };

function ReviewReceipt({ receipt, result, dismiss }: {
  receipt: Receipt;
  result?: ReturnType<typeof privateResult>;
  dismiss: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const resultId = useId();
  const Icon = { approved: CircleCheck, declined: X, expired: Clock3, error: CircleAlert }[receipt.state];
  return (
    <div className="not-prose my-2 min-w-0 max-w-xl rounded-xl border border-border px-3 py-2 text-sm text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div role="status" className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
          <Icon aria-hidden className={`size-4 shrink-0 ${receipt.state === "approved" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`} />
          <div className="min-w-0">
            {receipt.title && <div className="font-medium"><bdi>{receipt.title}</bdi></div>}
            <div className="text-xs text-muted-foreground">{receipt.message}</div>
          </div>
        </div>
        {result && (
          <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-1 text-xs font-medium hover:bg-muted"
            aria-expanded={open} aria-controls={resultId} onClick={() => { setOpen(!open); setDetails(false); }}>
            <LockKeyhole aria-hidden className="size-3.5" />
            {open ? "Hide private result" : "View private result"}
            <ChevronDown aria-hidden className={`size-3.5 ${open ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>
      {result && open && (
        <div id={resultId} className="mt-2 border-t border-border pt-2">
          <div tabIndex={0} className="max-h-60 overflow-auto whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]">
            {result.summary && !details ? result.summary : result.details}
          </div>
          <div className="mt-1 flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground">
            {result.summary && (
              <button type="button" className="min-h-9 hover:underline" aria-expanded={details} onClick={() => setDetails(!details)}>
                {details ? "Hide details" : "Show provider details"}
              </button>
            )}
            <button type="button" className="min-h-9 hover:underline" onClick={dismiss}>Dismiss result</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ConnectorReview({ id }: { id: string }) {
  // Keep a decision and its private response scoped to this particular review.
  return <PendingReview key={id} id={id} />;
}

function PendingReview({ id }: { id: string }) {
  const headingId = useId();
  const [preview, setPreview] = useState<Preview>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [result, setResult] = useState<ReturnType<typeof privateResult>>();
  const [busy, setBusy] = useState<Decision>();
  const [price, setPrice] = useState("");
  const [pricing, setPricing] = useState(false);
  const [priceError, setPriceError] = useState(false);
  const joinLink = useRef<PrivateHandle>(null);
  const [playback, setPlayback] = useState<Playback>();
  const [jpeg, setJpeg] = useState("");
  const [shareConsent, setShareConsent] = useState(false);
  const [chosen, choose] = useState("");
  const [reload, refreshMeetings] = useState(0);
  const choice = preview?.meetingChoice;
  const selected = choice?.choices.find(option => option.key === chosen);
  const [briefing, setBriefing] = useState("");
  const [platform, setPlatform] = useState("");
  const [consent, setConsent] = useState(false);
  const [presence, setPresence] = useState(defaultPresence);
  const [liveConsent, setLiveConsent] = useState(false);
  const [include, setInclude] = useState(true);
  const [later, setLater] = useState(false);
  const [localTime, setLocalTime] = useState("");
  const inviting = (!preview?.calendarInvite || include) && preview?.meeting;
  const scheduled = inviting && (later || preview?.calendarInvite);
  const start = new Date(preview?.calendarInvite?.joinAt || localTime);
  const validTime = !scheduled || start.getTime() > Date.now() + 600_000;
  const live = preview?.meeting?.presence && presence.mode === "voice";
  const withinWindow = !scheduled || start.getTime() <= Date.now() + 30 * 86400_000;
  const approvedPlan = playback && playbackApproval(playback);
  const incomplete = !!playback && (!approvedPlan || !withinWindow || !preview?.meeting?.playback);
  function resetConsent() {
    setPlayback(current => current ? { ...current, shareConsent: false } : undefined);
    setConsent(false);
    setLiveConsent(false);
  }
  const submitted = useRef(false);
  const path = `/api/connected-apps/reviews/${id}`;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (controller.signal.aborted || response.status === 404) return;
      if (!response.ok) throw new Error();
      const data: Preview = await response.json();
      if (controller.signal.aborted) return;
      if (data.id !== id || !Number.isFinite(Date.parse(data.expiresAt)) ||
          typeof data.title !== "string" || !data.title || (data.account != null && typeof data.account !== "string") ||
          !data.args || typeof data.args !== "object" || Array.isArray(data.args)) throw new Error();
      if (data.meeting?.preferences) setPresence(data.meeting.preferences);
      if (data.meeting?.library && data.meeting.playback && data.meeting.preferences?.library) {
        setPlayback(libraryPlayback(data.meeting));
      }
      const option = data.meetingChoice;
      choose(option?.automatic && option.choices.length === 1 ? option.choices[0].key : "");
      setPreview(data);
    }).catch(() => {
      if (!controller.signal.aborted) setReceipt({ state: "error", message: "Could not load the review. Reload chat to try again." });
    });
    return () => controller.abort();
  }, [id, path, reload]);

  useEffect(() => {
    if (!preview || busy) return;
    const timer = setTimeout(() => {
      if (submitted.current) return;
      setPlayback(undefined);
      setJpeg("");
      setBriefing("");
      setReceipt({ title: preview.title, state: "expired", message: "Review expired." });
      setPreview(undefined);
    }, Math.max(0, Date.parse(preview.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [preview, busy]);

  async function estimate() {
    if (pricing || !preview?.generation || submitted.current || Date.parse(preview.expiresAt) <= Date.now()) return;
    setPricing(true);
    setPriceError(false);
    try {
      const response = await fetch(path + "/estimate", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!response.ok) throw new Error();
      const { usd } = await response.json();
      if (typeof usd !== "string" || !/^(?:0|[1-9]\d{0,5})(?:\.\d{1,12})?$/.test(usd)) throw new Error();
      setPrice(usd);
    } catch { setPriceError(true); }
    finally { setPricing(false); }
  }

  async function decide(action: Decision) {
    if (!preview || submitted.current || Date.parse(preview.expiresAt) <= Date.now()) return;
    if (action === "approve" && choice && !selected) return;
    const generating = action === "approve" && preview.generation;
    if (pricing || (generating && !price)) return;
    const joining = action === "approve" && inviting;
    if (joining && (incomplete || !validTime || !consent || !platform || !joinLink.current?.value.trim() || (live && !liveConsent))) return;
    const presenting = action === "approve" && preview.meetingShare;
    if (presenting && (!jpeg || !shareConsent)) return;
    const meeting = presenting ? { jpeg, shareConsent } : joining ? { url: joinLink.current?.value.trim(), consent,
      ...(scheduled && { joinAt: start.toISOString() }), ...preview.calendarInvite,
      ...(approvedPlan && { presentation: approvedPlan }),
      ...(live && briefing.trim() && { briefing: briefing.trim() }),
      ...presenceApproval(joining, presence, liveConsent) } : undefined;
    joinLink.current?.clear();
    setJpeg("");
    setPlayback(undefined);
    setBriefing("");
    submitted.current = true;
    setBusy(action);
    const { title } = preview;
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, meeting: action === "approve" && selected && !choice?.fixed ?
          { ...meeting, choice: selected.key } : meeting, approvedUsd: generating ? price : undefined }),
      });
      if (response.status === 404) {
        setReceipt({ title, state: "expired", message: "Review expired or already handled." });
        return;
      }
      if (!response.ok) throw new Error();
      const outcome = await response.json();
      if (action === "approve" && outcome.status === "completed") {
        if (outcome.calendarInvite === "unconfirmed") {
          setReceipt({ title, state: "error", message: "Event created. Check Recall for the invitation before scheduling again." });
          return;
        }
        if (outcome.result != null) setResult(privateResult(outcome.calendarInvite ? "Join and transcribe" : title, outcome.result));
        setReceipt({ title, state: "approved", message: generating ? "Submitted. Save the request ID in your private result to check progress." :
          presenting ? "Share requested. Confirm the screen in your meeting. Use Stop sharing when done." :
          joining && scheduled ? `${preview.calendarInvite ? "Event created. " : ""}Scheduled for ${start.toLocaleString()}. You can cancel in Meetings.` :
          joining ? "Invite requested. Confirm admission in the meeting." : "Action completed." });
      } else if (action === "reject" && outcome.status === "rejected") {
        setReceipt({ title, state: "declined", message: "Action declined." });
      } else throw new Error();
    } catch {
      setReceipt({ title, state: "error", message: generating ? "Couldn’t confirm generation. Check the Higgsfield Console before submitting again." : "Could not confirm the result. Check the app before trying again." });
    } finally {
      setPreview(undefined);
      setBusy(undefined);
    }
  }

  if (receipt) return <ReviewReceipt receipt={receipt} result={result} dismiss={() => setResult(undefined)} />;
  if (!preview) return null;
  const fields = reviewFields(preview.args);
  const expiry = new Date(preview.expiresAt);

  return (
    <section aria-labelledby={headingId} aria-busy={!!busy}
      className="not-prose my-3 w-full min-w-0 max-w-xl rounded-2xl border border-border bg-background px-4 py-3 text-sm leading-5 text-foreground [overflow-wrap:anywhere]">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400">
          <Hand aria-hidden className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 id={headingId} className="font-semibold"><span className="sr-only">Review </span><bdi>{preview.title}</bdi></h3>
          {preview.account && <p className="text-xs leading-4 text-muted-foreground"><bdi>{preview.account}</bdi></p>}
        </div>
      </div>
      {choice && <div className="mt-2 min-w-0 text-xs">
        {choice.automatic && selected ? <p className="font-medium">{meetingName(selected)}</p> :
          choice.choices.length ? <label className="flex min-w-0 flex-col gap-1">
            <span className="sr-only">Choose meeting</span>
            <select value={chosen} aria-label="Choose meeting" disabled={!!busy} className="h-9 w-full min-w-0 rounded-lg border bg-background px-2 text-sm"
              onChange={e => { choose(e.target.value); setShareConsent(false); setJpeg(""); }}>
              <option value="">Choose meeting</option>
              {choice.choices.map((o, i) => <option key={o.key} value={o.key}>{i + 1}. {meetingName(o)}</option>)}
            </select>
          </label> :
          <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
            <span>{choice.kind === "scheduled" ? "No scheduled invitations." : choice.kind === "past" ? "No recent recordings." :
              preview.meetingChat ? "No active call with chat enabled." : "No active meeting for this agent."}</span>
            <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" disabled={!!busy}
              onClick={() => { choose(""); setJpeg(""); setShareConsent(false); refreshMeetings(n => n + 1); }}>Refresh</Button>
          </div>}
      </div>}
      {preview.meetingShare && (!choice || selected) && (
        <div className="mt-3 space-y-3">
          <MeetingPresenter key={chosen} agentId={preview.meetingShare.agentId} disabled={!!busy}
            onFrame={value => { setJpeg(value); setShareConsent(false); }} />
          <label className="flex items-start gap-2 text-xs leading-5">
            <input type="checkbox" className="mt-1" checked={shareConsent} disabled={!!busy || !jpeg}
              onChange={e => setShareConsent(e.target.checked)} />
            Share this snapshot with Recall and everyone in this meeting.
          </label>
        </div>
      )}
      {preview.calendarInvite && preview.meeting && (
        <label className="mt-3 flex items-center gap-2 font-medium">
          <input type="checkbox" checked={include} disabled={!!busy}
            onChange={e => { setInclude(e.target.checked); setPlatform(""); setPlayback(undefined); resetConsent(); }} />
          Include <bdi>{preview.meeting.botName.replace(/^AI transcription - /, "")}</bdi> in this event
        </label>
      )}
      {inviting && preview.meeting && (
        <div className="mt-3 space-y-2.5">
          <MeetingLimit meeting={preview.meeting} />
          {preview.calendarInvite ? (
            <p className="text-xs text-muted-foreground">Join at {start.toLocaleString()}. The private link goes to Recall only. If the event changes, cancel the invitation separately.</p>
          ) : preview.meeting.provider === "recall" && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium">Join meeting</span>
              <div role="group" aria-label="When to join" className="flex gap-1 rounded-lg bg-muted p-1">
                {["Now", "Later"].map((label, index) => (
                  <button key={label} type="button" disabled={!!busy} aria-pressed={later === !!index}
                    onClick={() => { setLater(!!index); resetConsent(); }}
                    className="min-h-8 rounded-md px-3 text-xs font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">{label}</button>
                ))}
              </div>
            </div>
          )}
          {later && (
            <label className="block text-xs font-medium">Start time · {Intl.DateTimeFormat().resolvedOptions().timeZone}
              <input type="datetime-local" value={localTime} disabled={!!busy}
                onChange={e => { setLocalTime(e.target.value); resetConsent(); }}
                className="mt-1 block h-10 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-sm" />
            </label>
          )}
          {scheduled && !validTime && <p role="status" className="text-xs text-muted-foreground">Choose a time more than 10 minutes ahead.</p>}
          {preview.meeting.provider === "recall" && preview.meeting.presence && (
            <MeetingPresence meeting={preview.meeting} value={presence} disabled={!!busy}
              onChange={next => { resetConsent(); setPresence(next); }} />
          )}
          {preview.meeting.provider === "recall" && preview.meeting.playback && (
            <MeetingPlayback meeting={preview.meeting} value={playback} disabled={!!busy} validTime={withinWindow}
              setValue={draft => { setConsent(false); setLiveConsent(false); setPlayback(draft); }} />
          )}
          {preview.meeting.playback === false && <p className="text-xs text-muted-foreground">To let the agent present on its own, sync Recall and set Present a snapshot and Stop sharing to Request.</p>}
          <div className="flex items-center text-xs text-muted-foreground">
            {preview.meeting.provider === "recall" ? "Recall · 24-hour retention" : "Fireflies"} · Provider fees may apply
            <MeetingHint label="About meeting privacy">{preview.meeting.provider === "recall"
              ? "Recall receives the link and audio. Mixed video recording is off. The host can refuse or remove the bot."
              : "Fireflies receives your link. Recording, sharing and retention follow your Fireflies settings."}</MeetingHint>
          </div>
          <label className="block text-sm font-medium">
            Private join link
            <PrivateInput ref={joinLink} maxLength={3000}
              placeholder="Google Meet, Zoom or Teams" disabled={!!busy}
              className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-normal"
              onPrivateChange={value => {
                resetConsent();
                const url = value.trim();
                const service = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(?:[/?]|$)/i.test(url)
                  ? "Google Meet" : /^https:\/\/(?:[a-z0-9-]+\.)?zoom\.(?:us|com)\/j\/\d{9,11}(?:[/?]|$)/i.test(url)
                  ? "Zoom" : /^https:\/\/teams\.(?:microsoft|live)\.com\/(?:meet\/\d+|l\/meetup-join\/19)/i.test(url)
                  ? "Microsoft Teams" : "";
                setPlatform(service);
              }} />
          </label>
          {platform && <p className="text-xs text-muted-foreground">{platform} · Link stays out of chat</p>}
          {live && (
            <label className="block text-xs font-medium">Presentation notes for this call (optional)
              <input type="text" disabled={!!busy} value={briefing} autoComplete="off" maxLength={900}
                className="mt-1 block h-10 w-full rounded-lg border bg-background px-3 font-normal"
                placeholder={playback ? "Slide 1 — the design. Slide 2 — the results." : "One line of public facts, without links or email"}
                onChange={e => { setBriefing(e.target.value); resetConsent(); }} />
              <span className="mt-1 block font-normal text-muted-foreground">Recall and OpenAI receive these notes. Ask the agent by name to explain them. It cannot see the screen.</span>
            </label>
          )}
          {live && (
            <label className="flex items-start gap-2 text-xs leading-5">
              <input type="checkbox" className="mt-1" checked={liveConsent} disabled={!!busy || !platform}
                onChange={e => setLiveConsent(e.target.checked)} />
              I have permission to share everyone’s live audio with OpenAI and allow automatic AI replies. I approve the extra charges.
            </label>
          )}
          <label className="flex items-start gap-2 text-xs leading-5">
            <input type="checkbox" className="mt-1" checked={consent} disabled={!!busy || !platform}
              onChange={e => setConsent(e.target.checked)} />
            I’m authorized to invite this agent. I’ve notified participants and obtained consent for recording and transcription.
            {!live && usesMotion(preview.meeting, presence) && " I approve the extra cost for the animated camera."}
          </label>
        </div>
      )}
      {preview.generation && (
        <div className="mt-3 space-y-1.5 text-xs leading-5">
          <p className="font-medium">{preview.generation.model}</p>
          <p className="text-muted-foreground">Checking the price sends this prompt to Higgsfield. Generation uses your API balance. Download your result within one hour.</p>
        </div>
      )}
      {preview.meetingChat && (
        <p className="mt-3 text-xs text-muted-foreground">Everyone in the selected meeting can see this message.</p>
      )}
      {fields.length > 0 && (
        <dl className="mt-3 space-y-1.5">
          {fields.map(({ key, label, value }) => (
            <div key={key} className="grid grid-cols-[min(30%,6.5rem)_minmax(0,1fr)] gap-x-3">
              <dt title={key} className="text-xs leading-5 text-muted-foreground"><bdi>{label}</bdi></dt>
              <dd className="whitespace-pre-wrap"><bdi>{value}</bdi></dd>
            </div>
          ))}
        </dl>
      )}
      {preview.generation && (
        <div className="mt-3 text-xs" aria-live="polite">
          {price ? <span>Estimated charge <strong>USD {price}</strong>. A different estimate cancels the request.</span> :
            <Button type="button" size="sm" variant="outline" disabled={pricing || !!busy} onClick={() => void estimate()}>
              {pricing ? "Checking…" : "Check price"}
            </Button>}
          {priceError && <p role="alert" className="mt-1 text-destructive">Price unavailable. Check the key and API balance. No generation submitted.</p>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-2 gap-y-2 border-t border-border pt-2.5">
        <time dateTime={preview.expiresAt} title={expiry.toLocaleString()} className="mr-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock3 aria-hidden className="size-3.5" />
          Expires {expiry.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
        </time>
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button type="button" disabled={pricing || !!busy} size="sm" variant="ghost" className="rounded-lg px-2.5" onClick={() => void decide("reject")}>
            {busy === "reject" && <Loader2 aria-hidden className="animate-spin" />}Decline
          </Button>
          <Button type="button" disabled={!!busy || pricing || (!!choice && !selected) || (!!preview.meetingShare && (!jpeg || !shareConsent)) || (!!preview.generation && !price) || (!!inviting && (incomplete || !validTime || !platform || !consent || (live && !liveConsent)))} size="sm" className="gap-1.5 rounded-lg px-2.5" onClick={() => void decide("approve")}>
            {busy === "approve" ? <Loader2 aria-hidden className="animate-spin" /> : <Check aria-hidden />}{preview.generation ? (price ? `Approve $${price}` : "Generate once") : inviting ? (preview.calendarInvite ? "Create & invite" : later ? "Schedule once" : "Invite once") : preview.meetingShare ? "Share once" : preview.meetingChat ? "Send once" : "Approve once"}
          </Button>
        </div>
      </div>
    </section>
  );
}
