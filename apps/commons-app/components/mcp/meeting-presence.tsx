"use client";

import { useId } from "react";
import { AudioLines, Headphones, MessageSquare, VideoOff } from "lucide-react";

export type MeetingPreview = {
  provider: "recall" | "fireflies";
  botName: string;
  presence?: boolean;
  avatar?: string;
};

export type Presence = {
  mode: "listen" | "chat" | "voice";
  showAvatar: boolean;
  voice: "marin" | "cedar";
  role: "questions" | "recap" | "facilitator";
};

export const defaultPresence: Presence = { mode: "listen", showAvatar: false, voice: "marin", role: "questions" };

export function presenceApproval(meeting: MeetingPreview, value: Presence, liveConsent: boolean) {
  if (!meeting.presence || meeting.provider !== "recall") return {};
  return {
    botName: meeting.botName,
    mode: value.mode,
    ...(value.showAvatar && meeting.avatar && { avatar: meeting.avatar }),
    ...(value.mode === "voice" && { voice: value.voice, role: value.role, liveConsent }),
  };
}

const options = [
  { id: "listen", title: "Listen", Icon: Headphones },
  { id: "chat", title: "Chat", Icon: MessageSquare },
  { id: "voice", title: "Live voice", Icon: AudioLines },
] as const;

const selectStyle = "mt-1 h-9 w-full rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground";

export function MeetingPresence({ meeting, value, onChange, disabled }: {
  meeting: MeetingPreview;
  value: Presence;
  onChange: (value: Presence) => void;
  disabled: boolean;
}) {
  const group = useId();
  const name = meeting.botName.replace(/^AI transcription - /, "");
  const visible = value.showAvatar && meeting.avatar;
  return (
    <fieldset className="min-w-0 space-y-3 text-xs" disabled={disabled}>
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border p-2.5">
        {visible ? (
          <div className="flex aspect-video w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-[#10362f] text-white">
            <img alt="Still avatar shared with Recall for this meeting" src={meeting.avatar} referrerPolicy="no-referrer"
              className="size-7 rounded-full bg-[#f3f7f4] object-cover ring-1 ring-[#82e8bf] ring-offset-1 ring-offset-[#10362f]" />
            <span className="text-[7px] font-semibold leading-none">Agent Commons</span>
          </div>
        ) : (
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
            <VideoOff aria-hidden className="size-4" />
          </span>
        )}
        <div className="min-w-[4.5rem] flex-1">
          <div className="text-sm font-medium"><bdi>{name}</bdi></div>
          <div className="text-xs text-muted-foreground">{visible ? "Still avatar" : "Camera off"}</div>
        </div>
        {meeting.avatar && (
          <button type="button" role="switch" aria-label="Show avatar in meeting" aria-checked={value.showAvatar}
            onClick={() => onChange({ ...value, showAvatar: !value.showAvatar })}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md font-medium">
            Avatar
            <span className={`flex h-5 w-9 items-center rounded-full p-0.5 ${value.showAvatar ? "bg-foreground" : "bg-muted-foreground/40"}`}>
              <span className={`size-4 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none ${value.showAvatar ? "translate-x-4" : ""}`} />
            </span>
          </button>
        )}
      </div>
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-sm font-medium">In this meeting</legend>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
          {options.map(({ id, title, Icon }) => (
            <label key={id} className="relative flex cursor-pointer">
              <input type="radio" name={group} className="peer sr-only" value={id} checked={value.mode === id}
                onChange={() => onChange({ ...value, mode: id })} />
              <span className="flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-center font-medium text-muted-foreground peer-checked:bg-background peer-checked:text-foreground peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                <Icon aria-hidden className="size-4" />{title}
              </span>
            </label>
          ))}
        </div>
        <p aria-live="polite" className="mt-2 leading-4 text-muted-foreground">
          {value.mode === "listen" ? "Take notes quietly. Only the transcription notice goes to meeting chat." :
            value.mode === "chat" ? "Take notes and send messages to everyone after you approve each one. The mic stays off." :
            <>Take notes and reply aloud when addressed by name. The AI may mishear a cue. Chat needs your approval.</>}
        </p>
      </fieldset>
      {value.mode === "voice" && (
        <>
          <div className="grid grid-cols-[3fr_2fr] gap-2">
            <label className="min-w-0 text-muted-foreground">Role
              <select className={selectStyle} value={value.role} onChange={e => onChange({ ...value, role: e.target.value as Presence["role"] })}>
                <option value="questions">Answer questions</option>
                <option value="recap">Recap decisions</option>
                <option value="facilitator">Facilitate</option>
              </select>
            </label>
            <label className="min-w-0 text-muted-foreground">Voice
              <select className={selectStyle} value={value.voice} onChange={e => onChange({ ...value, voice: e.target.value as Presence["voice"] })}>
                <option value="marin">Marin</option>
                <option value="cedar">Cedar</option>
              </select>
            </label>
          </div>
          <p className="rounded-lg bg-muted px-3 py-2 leading-4">
            <a href="https://docs.recall.ai/docs/meeting-agents-openai" target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">Set up OpenAI in Recall</a>{" "}
            first. Recall bills for a four-core bot. OpenAI bills for Realtime. Recording stops after an hour. No private memory or tools are shared.
          </p>
        </>
      )}
    </fieldset>
  );
}
