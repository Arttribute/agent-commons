"use client";

import { useState } from "react";
import { AudioLines, Play, Plus, Presentation, X } from "lucide-react";
import { PrivateInput } from "@/components/ui/private-input";
import { Button } from "@/components/ui/button";
import { MeetingPresenter } from "./meeting-presenter";
import type { MeetingPreview } from "./meeting-presence";

export type Playback = {
  frames: string[];
  computer?: { deck: string; count: number; wakeOnce: boolean };
  control: "auto" | "host" | "room";
  seconds: 15 | 30 | 60;
  verificationSecret: string;
  shareConsent: boolean;
};

export function playbackApproval(draft: Playback) {
  if (!draft.shareConsent || (!draft.computer && !draft.frames.length)) return;
  const { control, seconds, frames, verificationSecret } = draft;
  const folder = draft.computer;
  if (folder && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(folder.deck)) return;
  const common = { shareConsent: true, ...(folder ? { computer: {
    deck: folder.deck, count: folder.count, allowUpdates: true, ...(folder.wakeOnce && { wakeOnce: true }),
  } } : { frames }) };
  if (control === "auto") return { ...common, control, seconds };
  if (/^whsec_[a-zA-Z0-9+/]{22,120}={0,2}$/.test(verificationSecret)) return { ...common, control, verificationSecret };
}

export function MeetingPlayback({ meeting, value, setValue, disabled, validTime }: {
  meeting: MeetingPreview;
  value?: Playback;
  setValue: (value?: Playback) => void;
  disabled: boolean;
  validTime: boolean;
}) {
  const [frame, setFrame] = useState("");
  const name = meeting.botName.replace(/^AI transcription - /, "");
  const empty: Playback = { frames: [], seconds: 30, control: "auto", verificationSecret: "", shareConsent: false };
  const { frames, seconds, control, verificationSecret, computer } = value ?? empty;
  const change = (patch: Partial<Playback>) => setValue({ ...(value ?? empty), shareConsent: false, ...patch });
  const tooLarge = frames.reduce((n, image) => n + image.length, frame.length) > 3_000_000;
  const automatic = control === "auto";
  const count = computer?.count ?? frames.length;
  const ready = !computer || meeting.cloud?.ready || (meeting.cloud?.autoWake && computer.wakeOnce);
  return <div className="border-y py-2 text-xs">
    <button type="button" aria-expanded={!!value} disabled={disabled}
      onClick={() => { setFrame(""); setValue(value ? undefined : empty); }}
      className="flex min-h-9 w-full items-center gap-2 text-left font-medium">
      <Presentation className="size-4" aria-hidden />Present without me
      {value ? <span className="ml-auto font-normal text-muted-foreground">Remove</span> :
        <Plus className="ml-auto size-4" aria-hidden />}
    </button>
    {value && <div className="space-y-3 pb-2 pt-1">
      <p className="text-muted-foreground">Close Agent Commons after inviting. The agent can present up to 12 frames on its own if the host allows sharing.</p>
      <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Start presentation">
        {([["auto", "After admission", Play], ["host", "On cue", AudioLines]] as const).map(([key, label, Icon]) =>
          <button type="button" key={key} disabled={disabled} aria-pressed={automatic === (key === "auto")}
            onClick={() => change({ control: key, verificationSecret: "" })}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-md px-2 font-medium aria-pressed:bg-background aria-pressed:shadow-sm">
            <Icon className="size-3.5" aria-hidden />{label}
          </button>)}
      </div>
      {automatic ? <label className="flex flex-wrap items-center justify-between gap-1">
        Time per frame
        <select className="h-9 rounded-md border bg-background px-2" disabled={disabled} value={seconds}
          onChange={e => change({ seconds: Number(e.target.value) as Playback["seconds"] })}>
          {[15, 30, 60].map(n => <option value={n} key={n}>{n} seconds</option>)}
        </select>
        <span className="w-full text-muted-foreground">Starts when recording begins and stops after the last frame.</span>
      </label> : <>
        <label className="block">Who can direct the presentation?
          <select value={control} disabled={disabled} className="mt-1 h-9 w-full rounded-md border bg-background px-2"
            onChange={e => change({ control: e.target.value === "room" ? "room" : "host" })}>
            <option value="host">Only a confirmed host</option>
            <option value="room">Anyone in the meeting</option>
          </select>
        </label>
        <p>Say “<bdi>{name}</bdi>, present”, “<bdi>{name}</bdi>, next slide” or “<bdi>{name}</bdi>, stop sharing”.</p>
        <label className="block">Recall workspace verification secret
          <PrivateInput className="mt-1" placeholder="whsec_…" value={verificationSecret} maxLength={128}
            disabled={disabled} onPrivateChange={input => change({ verificationSecret: input.trim() })} />
        </label>
        <p className="text-muted-foreground">Find this in Recall → API keys. Agent Commons checks signed live transcripts for English commands without saving the transcript. Speech can be misheard. {control === "host" && "If Recall cannot confirm the host, commands are ignored."}</p>
      </>}
      {meeting.cloud && <label className="flex items-start gap-2">
        <input type="checkbox" checked={!!computer} disabled={disabled} className="mt-1"
          onChange={e => { setFrame(""); change({ computer: e.target.checked ? { deck: "", count: 1, wakeOnce: false } : undefined }); }} />
        Use a live folder on this agent’s computer
      </label>}
      {computer ? <div className="space-y-2 rounded-lg bg-muted/50 p-3">
        <div className="flex gap-2">
          <label className="min-w-0 flex-1">Meeting folder
            <input className="mt-1 h-9 w-full rounded-md border bg-background px-2" value={computer.deck}
              maxLength={40} autoComplete="off" disabled={disabled} placeholder="design-review"
              onChange={e => change({ computer: { ...computer, deck: e.target.value.toLowerCase() } })} />
          </label>
          <label>Slides
            <select className="mt-1 block h-9 rounded-md border bg-background px-2" value={computer.count}
              disabled={disabled} onChange={e => change({ computer: { ...computer, count: Number(e.target.value) } })}>
              {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>
        </div>
        <p>Ask your agent to prepare public slides in <code>meetings/{computer.deck || "design-review"}/</code> on its own computer. Use lowercase letters, digits and hyphens.</p>
        <p className="text-muted-foreground">Each slide is read at showtime. Changes by anyone with write access will be visible without another review. The agent never uses your desktop.</p>
        {meeting.cloud?.autoWake && <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" disabled={disabled} checked={computer.wakeOnce}
            onChange={e => change({ computer: { ...computer, wakeOnce: e.target.checked } })} />
          Allow one wake if needed. Normal computer charges and idle settings apply.
        </label>}
        {!ready && <p role="status">The computer is asleep. Wake it or allow automatic wake before inviting.</p>}
      </div> : <>
      <MeetingPresenter agentId={meeting.agentId} disabled={disabled} onFrame={setFrame} />
      {frame && <Button type="button" variant="outline" size="sm" disabled={disabled || tooLarge || frames.length >= 12 || frames.includes(frame)}
        onClick={() => change({ frames: [...frames, frame] })}>
        <Plus />{frames.includes(frame) ? "Frame queued" : "Add this frame"}
      </Button>}
      {tooLarge && !frames.includes(frame) && <p role="status">This frame would exceed the limit. Remove a frame or use a smaller image.</p>}
      {frames.length > 0 && <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {frames.map((image, i) => <li key={i} className="min-w-0">
          <img className="w-full rounded-md" src={"data:image/jpeg;base64," + image} alt={`Queued frame ${i + 1}`} />
          <button className="flex min-h-8 w-full items-center justify-between px-1 text-muted-foreground hover:text-foreground"
            type="button" disabled={disabled} aria-label={`Remove frame ${i + 1}`}
            onClick={() => change({ frames: frames.filter((_, j) => j !== i) })}>
            {i + 1}<X className="size-3.5" aria-hidden />
          </button>
        </li>)}
      </ol>}
      {!meeting.cloud && <p className="text-muted-foreground">For live updates, enable the agent’s cloud computer with file access and agent use.</p>}
      </>}
      {!validTime && <p role="alert">Choose a start within the next 30 days.</p>}
      <p className="text-muted-foreground">Frames and any verification secret are encrypted until playback ends or expires, up to {meeting.freeLimitMinutes ?? 60} minutes after the requested start. Stop sharing in Agent Commons cancels playback.</p>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" disabled={disabled || !validTime || !ready || !playbackApproval({ ...value, shareConsent: true })}
          checked={value.shareConsent} onChange={e => change({ shareConsent: e.target.checked })} />
        I approve showing {count || "these"} {computer ? "live slides and any updates" : count === 1 ? "frame" : "frames"} to everyone {automatic ? "automatically after admission" : control === "room" ? "when anyone asks" : "on the host’s cue"} in this meeting. {!automatic && "Participants have agreed to live transcript processing."}
      </label>
    </div>}
  </div>;
}
