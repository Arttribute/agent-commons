"use client";

import { useChatScreen } from "@/components/agents/chat-workspace";
import { useCallback, useRef, useState } from "react";
import { useCanvasStore } from "@/stores/canvas-store";
import { receiveBrowserFrame } from "@/stores/browser-check-store";
import { voiceResult } from "@/lib/browser-checks";
import { changedCanvas, createdAnnotation, editedPreview, voiceContext, type ChatPreview, type RegisterDraft, type VoiceContext } from "@/lib/chat-controls";

type Result = {
  sessionId?: string;
  task: string;
  after: number;
  text: string;
  decision?: { id: string; accept: boolean };
  toolCalls?: { name: string; args: unknown; status?: string; result?: unknown }[];
};
type Draft = { id: string; decide: (accept: boolean) => void; until: number };

async function run(body: string, task: string, signal: AbortSignal, watch: (value: unknown) => void, screen: (value: unknown) => void): Promise<Result> {
  let delay = 600;
  let stream = true;
  for (;;) {
    signal.throwIfAborted();
    const response = await fetch("/api/agents/run/voice", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: stream ? "text/event-stream" : "application/json" }, body, signal,
    }).catch(() => null);
    // If the connection is interrupted, collect the same task by ID. The
    // server's atomic claim ensures that a retry cannot repeat the action.
    if (stream && (!response || response.status >= 500)) { stream = false; continue; }
    if (!response) throw new Error("No response");
    if (!response.ok) throw new Error("Couldn’t check the result. Check before trying again.");
    const result = await voiceResult(response, watch, screen).catch(() => null);
    if (stream && !result) { stream = false; continue; }
    const data = result?.data;
    stream = false;
    if (data?.task === task) return data;
    if (!data?.pending) throw new Error("Missing result");
    await new Promise(resolve => setTimeout(resolve, delay));
    delay = Math.min(3000, delay * 1.5);
  }
}

export function useVoiceActions(on: boolean, muted: boolean) {
  const screen = useChatScreen();
  const [answers, setAnswers] = useState<Result[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [watching, setWatching] = useState<{ task: string; id: string }>();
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
    setWatching(undefined);
    setError("");
    showPreview();
  }

  async function task(id: string, key: string, signal: AbortSignal, agentId: string, sessionId: string, context?: VoiceContext, name?: string, snapshot?: () => string | undefined) {
    if (seen.current.has(key) || signal.aborted) return;
    seen.current.add(key);
    const active = allowed.current && !document.hidden ? draft.current : undefined;
    const draftId = active && active.until > Date.now() ? active.id : undefined;
    const viewed = open.current;
    const uiContext = screen?.context(context?.uiContext) ?? context?.uiContext;
    const input = { id, task: key, draftId, cameraFrame: allowed.current ? snapshot?.() : undefined,
      ...voiceContext({ ...context, uiContext }, viewed) };
    setError("");
    setWaiting(n => n + 1);
    try {
      const answer = await run(JSON.stringify(input), key, signal, value => {
        if (signal.aborted) return;
        const frame = receiveBrowserFrame(value, agentId, sessionId);
        if (frame) setWatching({ task: key, id: frame.checkId });
      }, request => screen?.request(request, { id: agentId, name }, sessionId, signal));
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
      screen?.refresh(answer.toolCalls);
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
      if (!signal.aborted) {
        setWaiting(n => n - 1);
        setWatching(check => check?.task === key ? undefined : check);
      }
    }
  }

  return { answers, waiting, watching, error, reset, register, task, preview, showPreview };
}
