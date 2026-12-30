"use client";

import { Presence, type PresencePhase } from "@agent-commons/sdk/presence";
import { useEffect, useState, useSyncExternalStore } from "react";
import { RotateCcw } from "lucide-react";
import { CharacterCanvas } from "@/components/agents/character";
import { Choices, labelOf, LookControls } from "@/components/agents/look-controls";
import { Button } from "@/components/ui/button";
import { avatarSide, presetLook, type AvatarSide } from "@/lib/agent-look";
import { MOODS, type View } from "@/lib/commons-motion/agent";
import { WORK, type WorkKind } from "@/lib/commons-motion/work";
import { ConsoleLink } from "../context";
import { useKept } from "./call";
import { PlayFrame } from "./parts";

const phases: PresencePhase[] = ["idle", "listening", "hearing", "thinking", "speaking", "paused"];
const moods = Object.keys(MOODS);
const jobs = Object.keys(WORK) as WorkKind[];
const task = "demo";

export function PresencePlay({ projectId }: { projectId?: string }) {
  const [stage] = useState(() => new Presence());
  const state = useSyncExternalStore(stage.subscribe, stage.get, stage.get);
  const [look, setLook] = useKept(`character:${projectId}`, () => presetLook("plain"));
  const [view, setView] = useState<View>("face");
  const [side, setFacing] = useState<AvatarSide>();
  const facing = side ?? avatarSide(look);
  const [tab, setTab] = useState<"expression" | "work" | "voice">("expression");
  const [phase, setPhase] = useState<PresencePhase>("idle");
  const [volume, setVolume] = useState(65);
  const [tone, setTone] = useState(40);
  const [log, setLog] = useState<string[]>([]);
  const record = (line: string) => setLog((lines) => [...lines.slice(-11), line]);
  const select = (next: PresencePhase) => {
    setPhase(next);
    stage.set(next);
    record(`presence.set("${next}");`);
  };
  const work = (kind: WorkKind) => {
    if (state.activity) {
      stage.finish(task);
      record('presence.finish("demo");');
    }
    select("idle");
    stage.activity(task, { kind, progress: 0 });
    record(`presence.activity("demo", { kind: "${kind}", progress: 0 });`);
  };
  const reset = () => {
    stage.reset();
    setFacing(undefined);
    setPhase("idle");
    setVolume(65);
    setTone(40);
    setLog([]);
  };
  useEffect(() => {
    stage.levels.user = phase === "hearing" ? volume / 100 : 0;
    stage.levels.agent = phase === "speaking" ? volume / 100 : 0;
    stage.levels.tone = tone / 100;
  }, [stage, volume, tone, phase]);
  const example = [
    'import { Presence } from "@agent-commons/sdk/presence";',
    "", "const presence = new Presence();",
    "presence.subscribe(() => console.log(presence.get()));",
    'presence.on("cue", ({ name }) => console.log(name));', "",
    ...(log.length ? log : ['presence.set("listening");', 'presence.express("hello");']),
    ...(["hearing", "speaking"].includes(phase) ? [
      `presence.levels.${phase === "speaking" ? "agent" : "user"} = ${volume / 100};`,
      `presence.levels.tone = ${tone / 100};`,
    ] : []),
  ].join("\n");
  return (
    <PlayFrame kind="presence"
      code={[
        { id: "events", label: "Events", language: "typescript", code: example },
        { id: "look", label: "Character", language: "json", code: JSON.stringify({ ...look, view, facing }, null, 2) },
        { id: "live", label: "Live call", language: "typescript", code: `import { Presence } from "@agent-commons/sdk/presence";

// After startLiveCall() connects
const presence = new Presence();
const detach = presence.follow(call);
presence.subscribe(() => console.log(presence.get()));
call.on("ended", detach);` },
      ]}
      settings={<>
        <LookControls look={look} onChange={setLook} compact />
        <div><p className="mb-2 text-sm font-medium">Facing</p><Choices label="Facing" options={["left", "right"] as const} value={facing} onChange={setFacing} /></div>
        <ConsoleLink className="block text-sm underline underline-offset-4" href="/developers/play/live">Try a metered live call</ConsoleLink>
      </>}>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 sm:px-6">
          <Choices label="View" value={view} options={["face", "body", "eyes"] as const} onChange={setView} />
          <Button variant="ghost" size="sm" onClick={reset} className="gap-1.5"><RotateCcw className="h-4 w-4" />Reset</Button>
        </div>
        <div className="relative min-h-[120px] flex-1 overflow-hidden" style={{ background: `radial-gradient(ellipse closest-side, ${look.accent}13, transparent)` }}>
          <CharacterCanvas look={look} view={view} facing={facing} stage={stage} voice className="absolute inset-0 m-auto h-[92%] w-[95%] max-w-[36rem]" />
        </div>
        <p className="shrink-0 pb-3 text-center text-xs text-muted-foreground" role="status">
          <span className="font-medium text-foreground">{labelOf(state.phase)}{state.activity && ` · ${labelOf(state.activity.kind)}`}</span>
          <span className="mx-2">·</span>Local preview · No credits used
        </p>
        <div className="max-h-[46%] shrink-0 overflow-y-auto overscroll-contain border-t border-border bg-background px-4 pb-16 pt-4 sm:px-6 lg:pb-6">
          <div className="mx-auto max-w-2xl space-y-4">
            <Choices label="Phase" value={phase} options={phases} onChange={select} />
            <div className="flex items-center gap-4 border-b border-border">
              {(["expression", "work", "voice"] as const).map((item) => (
                <button key={item} aria-pressed={item === tab} onClick={() => setTab(item)}
                  className="-mb-px h-9 border-b-2 border-transparent text-sm text-muted-foreground aria-pressed:border-foreground aria-pressed:text-foreground">{labelOf(item)}</button>
              ))}
            </div>
            {tab === "expression" && <Choices label="Expression" options={moods} value={state.expression?.name ?? ""}
              onChange={(name) => { stage.express(name); record(`presence.express("${name}");`); }} />}
            {tab === "work" && <>
              <Choices label="Activity" options={jobs} value={state.activity?.kind ?? ""} onChange={(kind) => work(kind as WorkKind)} />
              {state.activity && <div className="flex flex-wrap items-center gap-2">
                <input type="range" aria-label="Progress" className="min-w-20 flex-1 accent-foreground" value={Math.round((state.activity.progress ?? 0) * 100)}
                  onChange={(e) => { const progress = Number(e.target.value) / 100; stage.activity(task, { progress }); }}
                  onPointerUp={(e) => record(`presence.activity("demo", { progress: ${Number(e.currentTarget.value) / 100} });`)} />
                <span className="text-xs tabular-nums">{Math.round((state.activity.progress ?? 0) * 100)}%</span>
                {[true, false].map((ok) => <Button key={String(ok)} size="sm" variant="outline" onClick={() => {
                  stage.finish(task, ok); record(`presence.finish("demo", ${ok});`);
                }}>{ok ? "Finish" : "Fail"}</Button>)}
              </div>}
            </>}
            {tab === "voice" && <div className="grid gap-4 text-sm">
              <label className="flex items-center gap-4">Volume
                <input type="range" className="min-w-0 flex-1 accent-foreground" value={volume} onChange={(event) => {
                  if (phase !== "hearing" && phase !== "speaking") select("speaking");
                  setVolume(Number(event.target.value));
                }} /><span className="w-9 text-right tabular-nums">{volume}%</span>
              </label>
              <label className="flex items-center gap-4">Tone
                <input type="range" className="min-w-0 flex-1 accent-foreground" value={tone} onChange={(event) => {
                  if (phase !== "speaking") select("speaking");
                  setTone(Number(event.target.value));
                }} /><span className="w-9 text-right tabular-nums">{tone}%</span>
              </label>
              <Button variant="outline" className="w-fit" onClick={() => { stage.cue("interrupted"); record('presence.cue("interrupted");'); select("hearing"); }}>Interrupt</Button>
            </div>}
          </div>
        </div>
      </div>
    </PlayFrame>
  );
}
