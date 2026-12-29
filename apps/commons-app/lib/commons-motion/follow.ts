import { progressOf, type Presence, type PresenceState } from "@agent-commons/sdk/presence";
import { MOODS, type Agent, type Mood, type Phase } from "./agent";
import { clamp } from "./springs";
import { WORK, kindForTool, type WorkKind } from "./work";

const phases: Record<string, Phase> = {
  connecting: "thinking", hearing: "listening", listening: "listening", thinking: "thinking",
  speaking: "speaking", working: "thinking", paused: "sleeping",
};

// Like Olii, sample the SDK levels on the drawing clock. Audio packets
// shouldn't cause the surrounding conversation to render again.
export function follow(agent: Agent, stage: Presence, voice: boolean) {
  let job: string | undefined;
  let peak = 0.12;
  let last = 0;
  agent.setMouthSource((now) => {
    const { activity, phase } = stage.get();
    const { user, agent: volume, tone } = stage.levels;
    agent.setInputLevel(phase === "hearing" || phase === "listening" ? user : 0);
    if (activity) {
      const progress = progressOf(activity);
      if (progress !== undefined) agent.setProgress(progress);
    }
    if (phase !== "speaking") return null;
    if (!voice) {
      const beat = now / 78;
      return { open: 0.4 + 0.3 * Math.sin(beat) + 0.15 * Math.sin(beat * 2.35), wide: 0.3, round: 0.25, active: true };
    }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    peak = Math.max(volume, peak * (1 - 0.12 * dt), 0.12);
    const open = clamp((volume - 0.02) / (peak * 0.8));
    return { open: open ** 0.72, wide: clamp((tone - 0.42) * 2.6), round: clamp((0.3 - tone) * 3.4), active: open > 0 };
  });
  let feeling = stage.get().expression;
  const change = ({ phase, activity, expression }: PresenceState) => {
    if (feeling && !expression) agent.clearMood();
    feeling = expression;
    if (activity && activity.id !== job) {
      job = activity.id;
      const kind = activity.kind === "audio" ? "music" : activity.kind;
      agent.make(Object.hasOwn(WORK, kind) ? kind as WorkKind : kindForTool(activity.label ?? kind));
    }
    if (!activity && job) {
      // finish() emits a cue after the state change. reset() has no cue.
      const ended = job;
      queueMicrotask(() => {
        if (job === ended && !stage.get().activity) { agent.makeEnd(); job = undefined; }
      });
    }
    agent.setPhase(phase === "working" && activity ? "idle" : phases[phase] ?? "idle");
  };
  const express = ({ name }: { name: string }) => {
    if (Object.hasOwn(MOODS, name)) agent.express(name as Mood);
  };
  const off = [
    stage.on("change", change),
    stage.on("expression", express),
    stage.on("cue", ({ name, activity }) => {
      if (name === "heard") agent.nod();
      if (name === "reply") agent.blinkNow();
      if (name === "interrupted" || name === "blocked") agent.clearMood();
      if (activity && activity.id === job) {
        job = undefined;
        if (name === "done") agent.made();
        else agent.makeFailed();
      } else if (name === "failed" && !activity) agent.express("worried");
    }),
  ];
  change(stage.get());
  const expression = stage.get().expression;
  if (expression) express(expression);
  return () => {
    off.forEach((stop) => stop());
    job = undefined;
    agent.makeEnd();
    agent.setInputLevel(0);
    agent.setMouthSource(null);
    agent.clearMood();
    agent.setPhase("idle");
  };
}
