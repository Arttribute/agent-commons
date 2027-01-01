"use client";

import { useCallback, useRef, useState } from "react";
import { useCanvasStore } from "@/stores/canvas-store";
import { changedCanvas, createdAnnotation, editedPreview, voiceContext, type ChatPreview, type RegisterDraft, type VoiceContext } from "@/lib/chat-controls";

type Result = {
  task: string;
  after: number;
  text: string;
  decision?: { id: string; accept: boolean };
  toolCalls?: { name: string; args: unknown; status?: string; result?: unknown }[];
};
type Draft = { id: string; decide: (accept: boolean) => void; until: number };

async function run(body: string, task: string, signal: AbortSignal): Promise<Result> {
  let delay = 600;
  for (;;) {
    signal.throwIfAborted();
    const response = await fetch("/api/agents/run/voice", {
      method: "POST", headers: { "Content-Type": "application/json" }, body, signal,
    });
    if (!response.ok) throw new Error("Couldn’t check the result. Check before trying again.");
    const { data } = await response.json();
    if (data?.task === task) return data;
    if (!data?.pending) throw new Error("Missing result");
    await new Promise(resolve => setTimeout(resolve, delay));
    delay = Math.min(3000, delay * 1.5);
  }
}

export function useVoiceActions(on: boolean, muted: boolean) {
  const [answers, setAnswers] = useState<Result[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState("");
  const [preview, show] = useState<ChatPreview>();
  const open = useRef<ChatPreview | undefined>(undefined);
  const seen = useRef(new Set<string>());
  const draft = useRef<Draft | undefined>(undefined);
  const allowed = useRef(false);
  allowed.current = on && !muted;

  const register = useCallback<RegisterDraft>((id, decide) => {
    const current = { id, decide, until: Date.now() + 60000 };
    draft.current = current;
    return () => { if (draft.current === current) draft.current = undefined; };
  }, []);

  const showPreview = useCallback((file?: ChatPreview) => {
    open.current = file;
    show(file);
  }, []);

  function reset() {
    draft.current = undefined;
    seen.current = new Set();
    setAnswers([]);
    setWaiting(0);
    setError("");
    showPreview();
  }

  async function task(id: string, key: string, signal: AbortSignal, context?: VoiceContext) {
    if (seen.current.has(key) || signal.aborted) return;
    seen.current.add(key);
    const active = allowed.current && !document.hidden ? draft.current : undefined;
    const draftId = active && active.until > Date.now() ? active.id : undefined;
    const viewed = open.current;
    const input = { id, task: key, draftId, ...voiceContext(context, viewed) };
    setError("");
    setWaiting(n => n + 1);
    try {
      const answer = await run(JSON.stringify(input), key, signal);
      if (signal.aborted) return;
      if (answer.decision) {
        if (!active || !allowed.current || document.hidden || active !== draft.current ||
            active.until < Date.now() || answer.decision.id !== draftId) {
          setError("The draft changed. Review it and use the buttons to decide.");
        } else {
          draft.current = undefined;
          active.decide(answer.decision.accept);
        }
      }
      if (viewed) {
        void editedPreview(viewed, answer.toolCalls).then(next => {
          if (next && !signal.aborted && open.current === viewed) showPreview(next);
        });
      } else if (input.uiContext.routeName === "Library preview") {
        context?.onPreviewEdit?.(answer.toolCalls);
      } else if (input.uiContext.resourceType === "canvas" && changedCanvas(answer.toolCalls) &&
          useCanvasStore.getState().context?.artifact.itemId === input.uiContext.activeLibraryItemId) {
        useCanvasStore.getState().bumpRevision(createdAnnotation(answer.toolCalls));
      }
      setAnswers(old => [...old, answer].sort((a, b) => a.after - b.after));
    } catch {
      if (!signal.aborted) setError("I couldn’t verify the result. Check the chat before trying again.");
    } finally {
      if (!signal.aborted) setWaiting(n => n - 1);
    }
  }

  return { answers, waiting, error, reset, register, task, preview, showPreview };
}
