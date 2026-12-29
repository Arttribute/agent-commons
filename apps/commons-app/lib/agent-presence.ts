import { Presence } from "@agent-commons/sdk/presence";
import { inferMood } from "./commons-motion/mood";
import { useSyncExternalStore } from "react";

// A call takes precedence over text. Finishing one run must not reset a
// different conversation with the same agent, or another agent's face.
type Performance = { stage: Presence; voice: boolean };
const active = new Map<string, Performance[]>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// Each canvas has its own TextMouth. Deliver the tokens exactly as received,
// without retaining a transcript or causing a React update on every token.
const streams = new WeakMap<Presence, Set<(delta: string) => void>>();
export function followWords(stage: Presence, receive: (delta: string) => void) {
  const words = streams.get(stage) ?? new Set();
  words.add(receive);
  streams.set(stage, words);
  return () => void words.delete(receive);
}
export function sendWords(stage: Presence, text: string) {
  streams.get(stage)?.forEach((receive) => receive(text));
}

export function sharePresence(id: string, stage: Presence, voice = false) {
  const entry = { stage, voice };
  const stack = active.get(id) ?? [];
  stack.push(entry);
  active.set(id, stack);
  listeners.forEach((notify) => notify());
  return () => {
    const index = stack.indexOf(entry);
    if (index < 0) return;
    stack.splice(index, 1);
    if (!stack.length) active.delete(id);
    listeners.forEach((notify) => notify());
  };
}

export function useAgentPresence(id?: string | null) {
  return useSyncExternalStore(subscribe, () => {
    const stack = id ? active.get(id) : undefined;
    return stack?.find((item) => item.voice) ?? stack?.at(-1);
  }, () => undefined);
}

// Keep the raw text stream intact. An inferred mood is only a visual cue.
export async function* presentRun<T extends { type: string; content?: unknown; text?: unknown }>(
  agentId: string | undefined, events: AsyncIterable<T>, stage = new Presence(),
) {
  const release = agentId ? sharePresence(agentId, stage) : undefined;
  let words = "";
  let acted = false;
  try {
    for await (const event of stage.run(events)) {
      if (event.type === "expression") acted = true;
      const delta = event.text ?? event.content;
      const speaking = (event.type === "token" || event.type === "delta") && typeof delta === "string";
      if (speaking) sendWords(stage, delta);
      if (!acted && speaking) {
        words = (words + delta).slice(-200);
        const mood = inferMood(words);
        if (mood) { stage.express(mood); acted = true; }
      }
      yield event;
    }
  } finally {
    release?.();
  }
}
