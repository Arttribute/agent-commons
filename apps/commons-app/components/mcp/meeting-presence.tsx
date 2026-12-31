"use client";

import { useId, useMemo } from "react";
import { AudioLines, Headphones, MessageSquare, Moon, Sun, Video, VideoOff } from "lucide-react";

import { CharacterCanvas } from "@/components/agents/character";
import { defaultLook, readLook } from "@/lib/agent-look";

const dark = "#1b1a19";
const light = "#ffffff";

export type MeetingPreview = {
  agentId?: string;
  provider: "recall" | "fireflies";
  botName: string;
  freeLimitMinutes?: number | null;
  presence?: boolean;
  motion?: boolean;
  playback?: boolean;
  cloud?: { ready: boolean; autoWake: boolean };
  avatar?: string;
  preferences?: Presence & { inviteOnCreate: boolean };
};

export type Presence = {
  mode: "listen" | "chat" | "voice";
  followUps?: boolean;
  showAvatar: boolean;
  motion?: boolean;
  background: string;
  accent?: string;
  voice: "marin" | "cedar";
  role: "questions" | "recap" | "facilitator";
};

export const defaultPresence: Presence = { mode: "listen", showAvatar: false, background: dark, voice: "marin", role: "questions" };

export function usesMotion(meeting: MeetingPreview, value: Presence) {
  return !!(meeting.motion && value.showAvatar && value.motion && meeting.avatar && !meeting.avatar.startsWith("https:"));
}

export function presenceApproval(meeting: MeetingPreview, value: Presence, liveConsent: boolean) {
  if (!meeting.presence || meeting.provider !== "recall") return {};
  return {
    botName: meeting.botName,
    mode: value.mode,
    ...(value.showAvatar && meeting.avatar && { avatar: meeting.avatar, background: value.background, ...(value.accent && { accent: value.accent }) }),
    ...(usesMotion(meeting, value) && { motion: true }),
    ...(value.mode === "voice" && { voice: value.voice, role: value.role, ...(value.followUps && { followUps: true }), liveConsent }),
  };
}

const options = [
  { id: "listen", title: "Listen", Icon: Headphones },
  { id: "chat", title: "Chat", Icon: MessageSquare },
  { id: "voice", title: "Live voice", Icon: AudioLines },
] as const;

const selectStyle = "mt-1 h-9 w-full rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground";

function MeetingCamera({ meeting, value, onChange }: {
  meeting: MeetingPreview;
  value: Presence;
  onChange: (value: Presence) => void;
}) {
  const look = useMemo(() => readLook(meeting.avatar) ?? defaultLook(meeting.agentId ?? ""), [meeting.avatar, meeting.agentId]);
  const name = meeting.botName.replace(/^AI transcription - /, "");
  const photo = meeting.avatar?.startsWith("https://");
  const moving = usesMotion(meeting, value);
  const saved = photo ? "#10b981" : look.accent;
  const accent = value.accent ?? saved;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(value.background.slice(i, i + 2), 16));
  const ink = .299 * r + .587 * g + .114 * b >= 140 ? "#151413" : "#fafaf9";
  return (
    <div className="space-y-2">
      <div aria-label="Meeting camera preview" role="img"
        className="relative mx-auto aspect-video w-full max-w-sm overflow-hidden rounded-xl"
        style={{ color: ink, background: `radial-gradient(ellipse 36% 51% at 50% 43%, ${accent}1f, transparent), ${value.background}` }}>
        <div className="absolute left-1/2 top-[12.4%] aspect-square h-[62.2%] -translate-x-1/2">
          {photo ? <img alt="" referrerPolicy="no-referrer" className="size-full object-contain" src={meeting.avatar} />
            : <CharacterCanvas live={moving} phase={moving ? "listening" : "idle"} look={look} />}
        </div>
        <div className="absolute inset-x-2 top-[81%] flex items-center justify-center gap-2 text-[10px]">
          <bdi className="truncate font-semibold">{name}</bdi>
          <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
          <span className="shrink-0 opacity-80">Agent Commons AI</span>
        </div>
      </div>
      {meeting.motion && !photo && <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={moving}
          onChange={e => onChange({ ...value, motion: e.target.checked })} />
        <span>Animate avatar
          <span className="mt-0.5 block text-muted-foreground">
            Gentle movement without lip sync. Uses a four-core Recall bot at extra cost{meeting.freeLimitMinutes === 15 ? "." : " for up to an hour."}
          </span>
        </span>
      </label>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Camera background">
          {[{ label: "Dark", color: dark, Icon: Moon }, { label: "Light", color: light, Icon: Sun }].map(({ label, color, Icon }) => (
            <button type="button" key={label} aria-pressed={value.background === color}
              onClick={() => onChange({ ...value, background: color })}
              className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
              <Icon aria-hidden className="size-3.5" />{label}
            </button>
          ))}
          <input type="color" aria-label="Custom background color" title="Custom background color"
            className="size-8 cursor-pointer rounded-md bg-transparent p-0.5"
            value={value.background} onChange={e => onChange({ ...value, background: e.target.value })} />
        </div>
        <label className="flex items-center gap-1">Accent
          <input type="color" aria-label="Accent color" className="size-8 cursor-pointer rounded-md bg-transparent"
            value={accent} onChange={e => onChange({ ...value, accent: e.target.value })} />
        </label>
        {value.accent && <button type="button" className="min-h-8 text-muted-foreground underline underline-offset-2"
          onClick={() => onChange({ ...value, accent: undefined })}>Use agent accent</button>}
      </div>
    </div>
  );
}

export function MeetingLimit({ meeting }: { meeting: MeetingPreview }) {
  if (meeting.freeLimitMinutes !== 15) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg bg-muted/60 px-3 py-2 text-xs">
      <span>Free · Up to 15 minutes per meeting{meeting.provider === "recall" ? ", including the lobby" : ""}.</span>
      <a className="inline-flex min-h-7 items-center font-medium underline underline-offset-2" href="/settings/billing"
        target="_blank" rel="noopener noreferrer">Upgrade for longer meetings</a>
    </div>
  );
}

export function MeetingPresence({ meeting, value, onChange, disabled, defaults }: {
  defaults?: boolean;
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
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
          {visible ? <Video aria-hidden className="size-4" /> : <VideoOff aria-hidden className="size-4" />}
        </span>
        <div className="min-w-[4.5rem] flex-1">
          <div className="text-sm font-medium"><bdi>{name}</bdi></div>
          <div className="text-xs text-muted-foreground">{usesMotion(meeting, value) ? "Animated avatar" : visible ? "Still avatar" : "Camera off"}</div>
        </div>
        {meeting.avatar && (
          <button type="button" role="switch" aria-label="Show avatar in meeting" aria-checked={value.showAvatar}
            onClick={() => onChange({ ...value, showAvatar: !value.showAvatar, motion: undefined })}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md font-medium">
            Avatar
            <span className={`flex h-5 w-9 items-center rounded-full p-0.5 ${value.showAvatar ? "bg-foreground" : "bg-muted-foreground/40"}`}>
              <span className={`size-4 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none ${value.showAvatar ? "translate-x-4" : ""}`} />
            </span>
          </button>
        )}
      </div>
      {visible && <MeetingCamera meeting={meeting} value={value} onChange={onChange} />}
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-sm font-medium">{defaults ? "Participation" : "In this meeting"}</legend>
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
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={!!value.followUps}
              onChange={e => onChange({ ...value, followUps: e.target.checked })} />
            <span>Answer direct follow-ups
              <span className="mt-0.5 block text-muted-foreground">After a named question, continue the exchange until someone else speaks or the topic changes.</span>
            </span>
          </label>
          <p className="rounded-lg bg-muted px-3 py-2 leading-4">
            <a href="https://docs.recall.ai/docs/meeting-agents-openai" target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">Set up OpenAI in Recall</a>{" "}
            first. Recall bills for a four-core bot. OpenAI bills for Realtime. {!meeting.freeLimitMinutes && "Recording stops after an hour."} No private memory or tools are shared.
          </p>
        </>
      )}
    </fieldset>
  );
}
