"use client";

import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import CodeBlock from "@/components/sessions/chat/code-block";
import { ChatWorkspace, useChatScreen } from "./chat-workspace";
import { CameraButton, CameraPreview, useLiveCamera } from "./live-camera";
import { useVoiceActions } from "@/hooks/use-voice-actions";
import { BrowserCheckView, BrowserTestReview } from "@/components/computers/browser-check-view";
import { useBrowserCheck } from "@/stores/browser-check-store";
import { cardsByTurn, chatControls, type VoiceContext } from "@/lib/chat-controls";
import AgentOutput from "@/components/sessions/chat/agent-output";
import { ArtifactSurface } from "@/components/artifacts/artifact-surface";
import { usePathname } from "next/navigation";
import { ArrowDown, AudioLines, Loader2, Mic, MicOff, X } from "lucide-react";
import { useAgentContext } from "@/context/AgentContext";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { notifySessionsChanged } from "@/hooks/sessions/use-user-sessions";
import { callLabels, useLiveCall } from "@/hooks/use-live-call";
import { startAgentCall, endAgentCall } from "@/lib/agent-calls";
import { defaultLook, portrait, readLook } from "@/lib/agent-look";
import { chatLines, nearLatest, withVoiceMessages, voiceLines, type VoiceLine } from "@/lib/voice-transcript";
import { cn } from "@/lib/utils";
import { AgentAvatar } from "./agent-avatar";
import { CharacterCanvas } from "./character";

export type VoiceAgent = { name: string; avatar?: string | null };
type Target = {
  agent: VoiceAgent;
  agentId: string;
  sessionId: string;
  projectId?: string;
  readContext?: () => VoiceContext | undefined;
  onSaved?: (id: string, title?: string) => void;
};
type Conversation = Target & { history: VoiceLine[] };
type Receipt = Awaited<ReturnType<typeof endAgentCall>>;
type Attempt = {
  leaving: boolean;
  closing?: { id: string; result: Promise<Receipt> };
};
type Voice = ReturnType<typeof useLiveCall>;
const HandsFree = createContext<{
  begin: (target: Target) => void;
  trigger: Ref<HTMLButtonElement>;
  dock: {
    node: HTMLDivElement;
    saving: boolean;
    leave: (sending?: boolean) => Promise<string | false>;
    controls: ReactNode;
  } | null;
} | null>(null);

export function useHandsFreeDock() {
  return useContext(HandsFree)?.dock ?? null;
}

/** The chat column owns the microphone. Keep the text composer mounted so
 * drafts, pending uploads, scroll position and the selected agent survive. */
type ChatProps = { children: ReactNode; scope?: string; className?: string; sessionId?: string };
export function HandsFreeChat(props: ChatProps) {
  return <ChatWorkspace scope={props.scope} sessionId={props.sessionId}>
    <ConversationHost {...props} />
  </ChatWorkspace>;
}

function ConversationHost({ children, scope, className }: ChatProps) {
  const screen = useChatScreen();
  const pathname = usePathname();
  const { mode } = useWorkspaceMode();
  const { getSessionMessages, setSessionHistory, activateSession } = useAgentContext();
  const voice = useLiveCall();
  const { stop } = voice;
  const camera = useLiveCamera(voice.on);
  const actions = useVoiceActions(voice.on, voice.muted);
  const [active, setActive] = useState<Conversation>();
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const current = useRef<Attempt | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setActive(undefined);
    return () => {
      current.current = null;
      stop();
    };
  }, [pathname, mode, scope, stop]);

  // Also runs on disconnect, navigation and the hands-free time limit. A
  // server receipt, never the browser's partial captions, becomes chat history.
  async function sync(id: string, sessionId: string): Promise<Receipt> {
    try {
      const saved = await endAgentCall(id);
      if (!saved) return saved;
      if (sessionId && sessionId !== saved.sessionId) return false;
      const history = getSessionMessages(saved.sessionId) ?? [];
      setSessionHistory(saved.sessionId, withVoiceMessages(history, saved.messages));
      notifySessionsChanged({ sessionId: saved.sessionId, title: saved.title ?? undefined });
      return saved;
    } catch {
      return false;
    }
  }

  function begin(target: Target) {
    const { agentId, sessionId, projectId } = target;
    const attempt: Attempt = { leaving: false };
    current.current = attempt;
    actions.reset();
    setActive({ ...target, history: chatLines(getSessionMessages(sessionId) ?? []) });
    setSaving(false);
    setSaveError(false);
    void voice.start({
      agentId,
      connect: async (offer) => {
        const result = await startAgentCall({ ...offer, agentId, sessionId, projectId });
        if (!result.ticket) throw new Error(result.error);
        return result.ticket;
      },
      task: (id, task, signal) => void actions.task(id, task, signal, agentId, sessionId, target.readContext?.(), target.agent.name, camera.snapshot),
      close: (id) => {
        const result = sync(id, sessionId);
        attempt.closing = { id, result };
        return result;
      },
    });
  }

  async function leave(sending = false): Promise<string | false> {
    const attempt = current.current;
    if (!active || !attempt || attempt.leaving) return false;
    attempt.leaving = true;
    setSaving(true);
    // stop synchronously releases the microphone and starts close once. An
    // automatic end may already have done both before the user sends text.
    camera.stop();
    stop();
    const closing = attempt.closing;
    const saved = closing ? await (saveError ? sync(closing.id, active.sessionId) : closing.result) : null;
    if (current.current !== attempt) return false;
    if (saved === false || (!saved && voice.turns.length > 0)) {
      attempt.leaving = false;
      setSaving(false);
      setSaveError(true);
      return false;
    }
    current.current = null;
    if (saved && !active.sessionId) {
      screen?.handoff(saved.sessionId);
      activateSession(saved.sessionId);
    }
    if (saved && !sending && active.onSaved) {
      // Keep the launcher locked until the destination chat owns the
      // composer. An immediate Enter here must not create a second session.
      active.onSaved(saved.sessionId, saved.title ?? undefined);
      return saved.sessionId;
    }
    setSaving(false);
    setActive(undefined);
    if (!sending) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    return saved?.sessionId ?? active.sessionId;
  }

  const exit = () => {
    if (saveError && !saving) {
      current.current = null;
      setActive(undefined);
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    } else {
      void leave();
    }
  };
  const dock = active && node ? {
    node,
    leave,
    saving,
    controls: <>{voice.on && !saving && voice.state !== "connecting" && <CameraButton camera={camera} />}
    <VoiceControls voice={voice} leave={exit} saving={saving} saveError={saveError}
      retry={() => saveError ? void leave() : begin(active)} /></>,
  } : null;

  return (
    <BrowserTestReview scope={`${pathname}:${mode}:${scope}`}>
    <HandsFree.Provider value={{ begin, trigger, dock }}>
      <div className={active ? "hidden" : "contents"}>{children}</div>
      {active && (
        <VoiceSession camera={camera} actions={actions} conversation={active} voice={voice} leave={exit} saving={saving} saveError={saveError}
          className={screen?.active ? undefined : className} dockRef={setNode} />
      )}
    </HandsFree.Provider>
    </BrowserTestReview>
  );
}

export function HandsFreeButton({ disabled, primary, ...target }: Target & { disabled: boolean; primary: boolean }) {
  const controls = useContext(HandsFree);
  if (!controls) return null;
  return (
    <button ref={controls.trigger} type="button" disabled={disabled}
      title="Start hands-free mode · Uses credits for up to 10 minutes"
      aria-label={`Start hands-free mode with ${target.agent.name}`}
      onClick={() => controls.begin(target)}
      className={cn("flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40",
        primary ? "bg-foreground text-background hover:opacity-85" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
      <AudioLines className="size-[19px]" strokeWidth={2} aria-hidden />
    </button>
  );
}

// Keep the same emphasis and snippets when switching modes. A transcript
// should never fetch a remote image or start navigation by itself.
const transcriptParts: Components = {
  img: ({ alt }) => <>{alt}</>,
  a: ({ children }) => <>{children}</>,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const value = String(children);
    const language = /language-([\w+-]+)/.exec(className ?? "")?.[1];
    if (!language && !value.includes("\n")) return <code className="rounded bg-muted px-1 text-[.9em]">{value}</code>;
    return <CodeBlock language={language || "text"} code={value.replace(/\n$/, "")} />;
  },
};

const Lines = memo(function Lines({ lines, name }: { lines: VoiceLine[]; name: string }) {
  return lines.map(({ role, text }, index) => (
    <div key={index} className={cn("w-fit text-sm leading-relaxed [overflow-wrap:anywhere] sm:text-base",
      role === "user" ? "ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-indigo-100 px-4 py-2.5 dark:bg-indigo-950/40"
        : "max-w-[95%] space-y-2 [&_ol]:list-decimal [&_ul]:list-disc [&_ol]:pl-5 [&_ul]:pl-5")}>
      <span className="sr-only">{role === "user" ? "You" : name} said </span>
      {role === "user" ? text : <ReactMarkdown skipHtml components={transcriptParts}>{text}</ReactMarkdown>}
    </div>
  ));
});

function VoiceControls({ voice, leave, retry, saving, saveError }: {
  voice: Voice; leave: () => void; retry: () => void; saving: boolean; saveError: boolean;
}) {
  if (saving) return <span role="status" className="flex h-9 items-center gap-1.5 px-2 text-xs text-muted-foreground">
    <Loader2 className="size-4 animate-spin" />Saving…
  </span>;
  const label = voice.muted ? "Unmute" : "Mute";
  const exit = voice.on ? "Stop hands-free mode" : "Back to chat";
  return (
    <>
      {saveError ? (
        <button type="button" onClick={retry}
          className="h-9 shrink-0 rounded-full bg-muted px-3 text-xs hover:bg-accent">Retry save</button>
      ) : voice.on ? (
        <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground hover:bg-accent disabled:opacity-40"
          onClick={voice.mute} title={label} aria-label={label} disabled={voice.state === "connecting"} aria-pressed={voice.muted}>
          {voice.muted ? <MicOff className="size-[18px]" /> : <Mic className="size-[18px]" />}
        </button>
      ) : voice.state !== "ended" && (
        <button type="button" className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-muted px-2 text-xs hover:bg-accent" onClick={retry}>
          <AudioLines className="size-4" />{voice.error ? "Retry" : "Resume"}
        </button>
      )}
      <button autoFocus type="button" title={exit} aria-label={exit} onClick={leave} aria-keyshortcuts="Escape"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-background transition-opacity hover:opacity-80">
        <X className="size-5" strokeWidth={1.75} />
      </button>
    </>
  );
}

function VoiceSession({ conversation, voice, leave, saving, saveError, dockRef, className, actions, camera }: {
  camera: ReturnType<typeof useLiveCamera>;
  actions: ReturnType<typeof useVoiceActions>;
  saving: boolean; saveError: boolean;
  conversation: Conversation; voice: Voice; leave: () => void; dockRef: (node: HTMLDivElement | null) => void; className?: string;
}) {
  const { agent, agentId, history } = conversation;
  const look = useMemo(() => readLook(agent.avatar) ?? defaultLook(agentId), [agentId, agent.avatar]);
  const photo = portrait(agent.avatar);
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  // Layout, font loading and focus changes can all generate scroll events.
  // Only detach from live replies when the reader actually navigates back.
  const interactingUntil = useRef(0);
  const reading = () => { interactingUntil.current = performance.now() + 1200; };
  const [away, setAway] = useState(false);
  const live = useMemo(() => voiceLines(voice.turns), [voice.turns]);
  const { answers, waiting, error, preview, showPreview } = actions;
  const check = useBrowserCheck(agentId, actions.watching?.id);
  const cards = useMemo(() => cardsByTurn(voice.turns, answers), [answers, voice.turns]);
  const pane = useChatScreen();
  const hasCards = cards.size > 0 || !!check || pane?.active;
  const cameraOn = !!camera.stream;
  const latestAnswer = answers.at(-1);
  const draftCount = chatControls(latestAnswer?.toolCalls ?? [], agentId, conversation.sessionId)
    .filter(c => c.draft).length;
  const status = saving ? "Saving chat" : saveError ? "Couldn’t save" : voice.muted ? "Microphone muted" : voice.state ? callLabels[voice.state] : "Voice paused";

  function latest() {
    const node = transcript.current;
    if (node) node.scrollTop = node.scrollHeight;
    follow.current = true;
    setAway(false);
  }
  // Reflow from opening a camera or a page can fire scroll before the
  // resize observer runs. Pin prior followers before paint, keeping a
  // reader who intentionally scrolled up in place.
  useLayoutEffect(() => {
    if (follow.current) latest();
  }, [live, saveError, voice.error, answers, waiting, error, cameraOn, camera.expanded, hasCards, pane?.active]);
  useEffect(() => {
    const node = transcript.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(() => { if (follow.current) latest(); });
    resize.observe(node);
    if (node.firstElementChild) resize.observe(node.firstElementChild);
    return () => resize.disconnect();
  }, []);

  return (
    <section aria-label={`Hands-free chat with ${agent.name}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.stopPropagation();
        if (preview) showPreview(); else leave();
      }}
      className={cn("relative flex min-h-0 w-full min-w-0 flex-1 flex-col items-center overflow-hidden px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-foreground", className)}>
      <div className={cn("flex min-h-0 w-full shrink-0 flex-col items-center justify-end gap-2 pb-3", hasCards ? "h-[23%]" : cameraOn ? (camera.expanded ? "h-[21%]" : "h-[24%] md:h-[39%]") : "h-[51%]")}>
        <div className="flex h-[66%] max-h-[14.5rem] w-full max-w-[18rem] items-center justify-center">
          {photo ? <AgentAvatar agentId={agentId} name={agent.name} src={photo} size={130} className="!h-auto max-h-full max-w-full aspect-square" />
            : <CharacterCanvas look={look} stage={voice.stage} voice />}
        </div>
        <div className="flex max-w-full items-center gap-2 text-sm">
          <span className="truncate font-medium">{agent.name}</span>
          <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", voice.on && !voice.muted ? "bg-emerald-500" : "bg-muted-foreground")} />
          <span role="status" className="shrink-0 text-muted-foreground">{voice.error ? "Voice unavailable" : status}</span>
        </div>
      </div>

      <div className="relative min-h-0 w-full max-w-[46rem] flex-1">
        <div ref={transcript} tabIndex={0} role="log" aria-label="Conversation" aria-live="polite"
          onWheel={reading} onTouchMove={reading} onPointerDown={reading}
          onKeyDown={event => {
            if (["ArrowUp", "PageUp", "Home", " "].includes(event.key)) reading();
          }}
          onScroll={event => {
            const atEnd = nearLatest(event.currentTarget);
            if (!atEnd && follow.current && performance.now() > interactingUntil.current) {
              latest();
              return;
            }
            follow.current = atEnd;
            setAway(!atEnd);
          }}
          className="h-full space-y-4 overflow-y-auto overscroll-contain [overflow-anchor:none] px-2 pb-3 pt-5 [mask-image:linear-gradient(transparent,black_1rem)] focus-visible:outline-ring sm:px-4">
          <div className="space-y-4">
            <Lines lines={history} name={agent.name} />
            {live.flatMap((line, index) => {
              const here = cards.get(index) ?? [];
              return [
                <Lines key={index} lines={[line]} name={agent.name} />,
                ...here.map(answer => (
                  <AgentOutput key={answer.task} content="" agentId={agentId} sessionId={answer.sessionId || conversation.sessionId}
                    metadata={{ toolCalls: answer.toolCalls }} onOpenArtifact={showPreview}
                    registerDraft={answer === latestAnswer && draftCount === 1 && voice.on && !voice.muted && !saving && !preview ? actions.register : undefined} />
                )),
              ];
            })}
            {check && <BrowserCheckView key={check.id} check={check} />}
            {!check && waiting > 0 && voice.on && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />Working on it…
            </p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
          {saveError ? <p role="alert" className="text-center text-sm text-destructive">
            Couldn’t confirm that your voice messages were saved. Retry or return to chat with your draft.
          </p> : voice.error ? <p role="alert" className="text-center text-sm text-destructive">{voice.error.message}</p>
            : !history.length && !live.length && voice.on && (
              <p className="text-center text-sm text-muted-foreground">{voice.state === "connecting" ? "Getting your microphone ready…" : "Speak naturally. You can interrupt at any time."}</p>
            )}
        </div>
        {away && <button type="button" onClick={latest} title="Jump to latest" aria-label="Jump to latest"
          className="absolute bottom-1 left-1/2 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background shadow-card hover:bg-muted">
          <ArrowDown className="size-4" />
        </button>}
      </div>

      {preview && !check && <div className="absolute inset-x-0 top-0 bottom-28 z-10 flex justify-center overflow-hidden bg-background [&>aside]:w-full [&>aside]:min-w-0">
        <ArtifactSurface key={`${preview.fileId}:${preview.refresh ?? 0}`} artifact={preview} onClose={() => showPreview()} />
      </div>}
      <div className="relative flex w-full max-w-[46rem] shrink-0 flex-col gap-2 pt-3 sm:px-1">
        <CameraPreview camera={camera} compact={pane?.active} />
        <div ref={dockRef} />
        <p className="text-center text-xs tabular-nums text-muted-foreground">
          {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")} / 10:00 · {voice.externalVoice ? "Voice, speech and actions use credits" : "Voice and actions use credits"}{!saveError && " · Saves to this chat"}
        </p>
      </div>
    </section>
  );
}
