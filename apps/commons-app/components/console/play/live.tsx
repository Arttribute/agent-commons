"use client";

import { useState } from "react";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { commonExpressions } from "@agent-commons/sdk/presence";
import { callLabels as says, useLiveCall } from "@/hooks/use-live-call";
import { presetLook } from "@/lib/agent-look";
import { CharacterCanvas } from "@/components/agents/character";
import { Choices, LookControls } from "@/components/agents/look-controls";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Segmented, money } from "@/components/developers/kit";
import { cn } from "@/lib/utils";
import { useParam } from "../context";
import { liveSamples } from "../models/samples";
import { Pick } from "../pick";
import { Field } from "../ui";
import { PlayError, useKept, usePlayCall } from "./call";
import { ErrorNote, PlayFrame, SideNote, useFollow } from "./parts";
import type { PlayProps } from "./playground";

const voices = ["marin", "cedar", "coral", "alloy", "ash", "ballad", "echo", "sage", "shimmer", "verse"];
const roles = [
  { label: "Receptionist", text: "You are the receptionist at a small dental clinic. Help callers book, move or cancel a visit. Ask one question at a time and keep replies short." },
  { label: "Language partner", text: "You are a patient Spanish tutor. Talk in simple Spanish, and explain a word in English when the person sounds stuck." },
  { label: "Interviewer", text: "You are interviewing a candidate for a junior support role. Be warm, ask one question at a time and follow up on what they say." },
];

type Options = { model: string; voice: string; pace: "quick" | "balanced" | "patient"; instructions: string; opening: string };

export function LivePlay({ project, catalog }: PlayProps) {
  const call = usePlayCall(project.id);
  const [asked] = useParam("model");
  const models = catalog.models.filter((model) => model.kind === "live" && model.access === "ready");
  const [options, setOptions] = useKept<Options>(`live:${project.id}`, () => ({ model: models.find((model) => model.id === asked)?.id ?? models[0]?.id ?? "live-fast", voice: "marin", pace: "quick", instructions: roles[0].text, opening: "Greet the caller and ask how you can help." }));
  const set = (next: Partial<Options>) => setOptions((now) => ({ ...now, ...next }));
  const [look, setLook] = useKept(`character:${project.id}`, () => presetLook("plain"));
  const [view, setView] = useState<"face" | "body" | "eyes">("face");
  const model = models.find((item) => item.id === options.model);
  const perMinute = model?.prices[0]?.usd;
  const instructions = options.instructions.trim() || roles[0].text;
  const body = { model: options.model, voice: options.voice, pace: options.pace, instructions, ...(options.opening.trim() ? { opening: options.opening.trim() } : {}), seconds: 600, expressions: commonExpressions };
  const { stage, state, turns, muted, seconds, reply, start, stop, mute, on, error: failure } = useLiveCall({
    connect: async (offer) => {
      const response = await call("realtime/calls", { method: "POST", body: JSON.stringify({ ...body, ...offer }), signal: AbortSignal.timeout(20000) });
      return (await response.json()).data;
    },
    close: (id) => call(`realtime/calls/${encodeURIComponent(id)}`, { method: "DELETE", keepalive: true }),
  });
  const error = failure && (failure instanceof PlayError ? failure : new PlayError(failure.message, 0, null, null));
  const follow = useFollow(turns);

  return (
    <PlayFrame kind="live" code={liveSamples(body)}
      settings={<><LookControls look={look} onChange={setLook} compact /><fieldset disabled={on} className="space-y-5 disabled:opacity-60">
        <Field label="Model" htmlFor="live-model"><Pick id="live-model" label="Model" className="w-full" disabled={on} value={options.model} onChange={(next) => set({ model: next })} options={models.map((item) => ({ id: item.id, label: item.name }))} />{model && <p className="mt-2 text-xs leading-5 text-muted-foreground">{model.description}</p>}</Field>
        <Field label="Voice" htmlFor="live-voice"><Pick id="live-voice" label="Voice" className="w-full" disabled={on} value={options.voice} onChange={(voice) => set({ voice })} options={voices.map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }))} /></Field>
        <Field label="Role" htmlFor="live-role" docs="live" hint="Who the voice is, what it helps with and how it talks."><Textarea id="live-role" rows={6} className="rounded-lg bg-white text-sm" value={options.instructions} onChange={(event) => set({ instructions: event.target.value })} />
          <div className="mt-2 flex flex-wrap gap-1.5">{roles.map((role) => <button key={role.label} type="button" onClick={() => set({ instructions: role.text, opening: "" })} className="rounded-md border border-border bg-white px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">{role.label}</button>)}</div></Field>
        <Field label="Opening line" htmlFor="live-open" docs="liveOptions" hint="What to do first. Leave it empty to wait for the person to speak."><Input id="live-open" className="h-9 rounded-lg bg-white" value={options.opening} placeholder="Wait for the person" onChange={(event) => set({ opening: event.target.value })} /></Field>
        <Field label="Pace" docs="liveInterrupt" hint="How long the voice waits during a pause before it answers."><Segmented label="Pace" value={options.pace} onChange={(pace) => set({ pace })} options={[{ id: "quick", label: "Quick" }, { id: "balanced", label: "Balanced" }, { id: "patient", label: "Patient" }]} className="flex w-full [&>button]:flex-1" /></Field>
        <SideNote>Calls can also ask yes or no questions while people talk, stop unsafe speech, and hand work to an agent. The code shows how to start; the guide covers the rest.</SideNote>
      </fieldset></>}>
      <div className="flex min-h-0 flex-1 flex-col items-center px-4 py-6 sm:px-8">
        <div className={cn("flex shrink-0 flex-col items-center text-center", turns.length ? "pt-0" : "my-auto")}>
          <div className={cn("flex items-center justify-center transition-[height] duration-300", turns.length ? "h-24" : "h-44")}>
            <CharacterCanvas look={look} view={view} stage={stage} voice className="w-56" />
          </div>
          <div className="my-2"><Choices label="Call view" options={["face", "body", "eyes"] as const} value={view} onChange={setView} /></div>
          <h2 className="text-lg font-medium tracking-tight" aria-live="polite">{state ? says[state] : "Have a live call"}</h2>
          <p className="mt-1 text-sm tabular-nums text-muted-foreground">
            {on || state === "ended" ? <>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}{perMinute !== undefined && <span className="ml-3">About {money((seconds / 60) * perMinute)}</span>}{reply !== null && <span className="ml-3">Replied in {(reply / 1000).toFixed(1)}s</span>}</>
              : <>Talk to it like a person. You can cut in at any time.{perMinute !== undefined && ` ${money(perMinute)} a minute.`}</>}
          </p>
          <div className="mt-5 flex gap-2">
            {on ? <>
              <Button variant="outline" className="h-10 rounded-full px-4" aria-pressed={muted} disabled={state === "connecting"} onClick={mute}>{muted ? <MicOff strokeWidth={1.75} /> : <Mic strokeWidth={1.75} />}{muted ? "Unmute" : "Mute"}</Button>
              <Button className="h-10 rounded-full bg-red-600 px-4 text-white hover:bg-red-700" onClick={stop}><PhoneOff strokeWidth={1.75} />End call</Button>
            </> : <Button className="h-10 rounded-full px-5" onClick={() => void start()}><Phone strokeWidth={1.75} />{state === "ended" ? "Call again" : "Start call"}</Button>}
          </div>
        </div>
        {error && <ErrorNote error={error} className="mt-6 w-full max-w-xl" />}
        {turns.length > 0 && <div {...follow} className="mt-6 min-h-0 w-full max-w-2xl flex-1 space-y-3 overflow-y-auto overscroll-contain" aria-label="Captions">
          {turns.map((turn) => <p key={turn.id} className={cn("w-fit max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-6", turn.who === "user" ? "ml-auto bg-indigo-100 text-stone-900 dark:bg-secondary dark:text-secondary-foreground" : "bg-muted")}>{turn.text}{turn.interrupted && <span className="ml-2 text-xs text-muted-foreground">cut short</span>}</p>)}
        </div>}
      </div>
    </PlayFrame>
  );
}
