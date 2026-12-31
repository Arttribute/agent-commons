"use client";

import { useId, useMemo } from "react";
import { AudioLines, Headphones, MessageSquare, Moon, Sun, Video, VideoOff } from "lucide-react";

import { MeetingHint, MeetingSwitch, MeetingLabel, MeetingTip } from "./meeting-controls";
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
  library?: boolean;
  verifiedCues?: boolean;
  cloud?: { ready: boolean; autoWake: boolean };
  avatar?: string;
  preferences?: Presence & { inviteOnCreate: boolean };
};

export type Presence = {
  mode: "listen" | "chat" | "voice";
  followUps?: boolean;
  showAvatar: boolean;
  library?: boolean;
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
      {meeting.motion && !photo && <MeetingSwitch title="Animate avatar" checked={moving}
        onChange={motion => onChange({ ...value, motion })}
        hint="Gentle movement without lip sync. Uses a four-core bot. Uploaded photos stay still." />}
      {moving && <p className="text-xs text-muted-foreground">Extra Recall charges{meeting.freeLimitMinutes === 15 ? "" : " · Up to 1 hour"}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 [container-type:inline-size]">
        <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label="Camera background">
          {[{ label: "Dark", color: dark, Icon: Moon }, { label: "Light", color: light, Icon: Sun }].map(({ label, color, Icon }) => (
            <MeetingTip label={label} key={label}>
              <button type="button" aria-label={label} aria-pressed={value.background === color}
                onClick={() => onChange({ ...value, background: color })}
                className="inline-flex h-8 min-w-9 items-center justify-center gap-1.5 rounded-md px-2 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
                <Icon aria-hidden className="size-3.5" /><MeetingLabel>{label}</MeetingLabel>
              </button>
            </MeetingTip>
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
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center">Free · 15 min per meeting
        <MeetingHint label="About the time limit">{meeting.provider === "recall" ? "Time starts at the requested join time, including the lobby. " : ""}Provider fees and limits still apply.</MeetingHint>
      </span>
      <a className="inline-flex min-h-7 items-center font-medium underline underline-offset-2" href="/settings/billing"
        target="_blank" rel="noopener noreferrer">Upgrade</a>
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
    <fieldset className="min-w-0 space-y-2 text-xs" disabled={disabled}>
      <div className="flex items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          {visible ? <Video aria-hidden className="size-4" /> : <VideoOff aria-hidden className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium"><bdi>{name}</bdi></div>
          <div className="text-xs text-muted-foreground">{usesMotion(meeting, value) ? "Animated avatar" : visible ? "Still avatar" : "Camera off"}</div>
        </div>
        {meeting.avatar && <MeetingSwitch title="Avatar" label="Show avatar in meeting" checked={value.showAvatar}
          onChange={showAvatar => onChange({ ...value, showAvatar, motion: undefined })} />}
      </div>
      {visible && <MeetingCamera meeting={meeting} value={value} onChange={onChange} />}
      <fieldset className="min-w-0 [container-type:inline-size]">
        <legend className="sr-only">{defaults ? "Participation" : "In this meeting"}</legend>
        <div className="flex items-center justify-between gap-2">
          <div className="flex shrink-0 items-center text-sm">
            <span className="[@container(max-width:15rem)]:sr-only">Participation</span>
            <MeetingHint label="About participation">Listen takes notes. Chat adds messages you approve. Live voice answers aloud when addressed by name and may mishear a cue.</MeetingHint>
          </div>
          <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
            {options.map(({ id, title, Icon }) => (
              <MeetingTip key={id} label={title}>
                <label className="relative flex cursor-pointer">
                  <input type="radio" name={group} aria-label={title} className="peer sr-only" value={id} checked={value.mode === id}
                    onChange={() => onChange({ ...value, mode: id })} />
                  <span className="inline-flex h-8 min-w-9 items-center justify-center gap-1.5 rounded-md px-2 font-medium text-muted-foreground peer-checked:bg-background peer-checked:text-foreground peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                    <Icon aria-hidden className="size-4" /><MeetingLabel>{title}</MeetingLabel>
                  </span>
                </label>
              </MeetingTip>
            ))}
          </div>
        </div>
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
          <MeetingSwitch title="Answer direct follow-ups" checked={!!value.followUps}
            onChange={followUps => onChange({ ...value, followUps })}
            hint="After a named question, keep answering until the topic changes or another speaker takes over." />
          <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
            <a href="https://docs.recall.ai/docs/meeting-agents-openai" target="_blank" rel="noreferrer" className="underline underline-offset-2">Set up OpenAI in Recall</a>
            <span>· Extra charges</span>
            <MeetingHint label="About voice costs">Recall bills for a four-core bot and OpenAI for Realtime. Recording lasts up to an hour or your shorter free allowance. No private agent memory is sent.</MeetingHint>
          </div>
        </>
      )}
    </fieldset>
  );
}
