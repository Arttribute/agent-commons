import { progressOf, type Presence, type PresenceState } from "@agent-commons/sdk/presence";
import { MOODS, type Agent, type Mood, type Phase } from "./agent";
import { Shaper, TextMouth } from "./lipsync";
import { followWords } from "../agent-presence";
import { WORK, kindForTool, type WorkKind } from "./work";

const phases: Record<string, Phase> = {
  connecting: "thinking", hearing: "listening", listening: "listening", thinking: "thinking",
  speaking: "speaking", working: "thinking", paused: "sleeping",
};

// Like Olii, sample the SDK levels on the drawing clock. Audio packets
// shouldn't cause the surrounding conversation to render again.
export function follow(agent: Agent, stage: Presence, voice: boolean) {
  let job: string | undefined;
  const shaper = new Shaper();
  const text = new TextMouth();
  const unsubscribe = !voice && followWords(stage, (delta) => text.say(delta));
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
    if (!voice) return text.sample(now);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    return shaper.next(volume, tone, dt);
  });
  let feeling = stage.get().expression;
  const change = ({ phase, activity, expression }: PresenceState) => {
    if (feeling && !expression) agent.clearMood();
    feeling = expression;
    if (phase !== "speaking") text.stop();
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
    if (unsubscribe) unsubscribe();
    off.forEach((stop) => stop());
    job = undefined;
    agent.makeEnd();
    agent.setInputLevel(0);
    agent.setMouthSource(null);
    agent.clearMood();
    agent.setPhase("idle");
  };
}
