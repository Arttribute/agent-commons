"use client";

import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { usePathname } from "next/navigation";
import { ArrowDown, AudioLines, ChevronDown, Mic, MicOff, X } from "lucide-react";
import { useAgentContext } from "@/context/AgentContext";
import { useWorkspaceMode } from "@/context/WorkspaceModeContext";
import { callLabels, useLiveCall } from "@/hooks/use-live-call";
import { startAgentCall, endAgentCall } from "@/lib/agent-calls";
import { defaultLook, handsFreeView, portrait, readLook } from "@/lib/agent-look";
import { chatLines, nearLatest, voiceContext, voiceLines, type VoiceLine } from "@/lib/voice-transcript";
import { cn } from "@/lib/utils";
import { AgentAvatar } from "./agent-avatar";
import { CharacterCanvas } from "./character";

export type VoiceAgent = { name: string; avatar?: string | null };
type Target = { agent: VoiceAgent; agentId: string; sessionId: string };
type Conversation = Target & { history: VoiceLine[]; earlier: VoiceLine[] };
type Voice = ReturnType<typeof useLiveCall>;
const HandsFree = createContext<{
  begin: (target: Target) => void;
  trigger: Ref<HTMLButtonElement>;
  recent: (id: string, session: string) => VoiceLine[];
  dock: { node: HTMLDivElement; leave: () => void; controls: ReactNode } | null;
} | null>(null);

export function useHandsFreeDock() {
  return useContext(HandsFree)?.dock ?? null;
}

/** The chat column owns the microphone. Keep the text composer mounted so
 * drafts, pending uploads, scroll position and the selected agent survive. */
export function HandsFreeChat({ children, scope, className }: {
  children: ReactNode; scope?: string; className?: string;
}) {
  const pathname = usePathname();
  const { mode } = useWorkspaceMode();
  const { getSessionMessages } = useAgentContext();
  const voice = useLiveCall();
  const { stop } = voice;
  const [active, setActive] = useState<Conversation>();
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [last, setLast] = useState<{ agentId: string; sessionId: string; lines: VoiceLine[] }>();
  const trigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    stop();
    setActive(undefined);
    setLast(undefined);
  }, [pathname, mode, scope, stop]);

  function recent(agentId: string, sessionId: string) {
    return last?.agentId === agentId && last.sessionId === sessionId ? last.lines : [];
  }

  function listen(conversation: Conversation) {
    setActive(conversation);
    const { agentId, history, earlier } = conversation;
    void voice.start({
      agentId,
      connect: async (offer) => {
        const result = await startAgentCall({ ...offer, agentId, history: voiceContext([...history, ...earlier]) });
        if (!result.ticket) throw new Error(result.error);
        return result.ticket;
      },
      close: endAgentCall,
    });
  }

  function begin(target: Target) {
    const history = target.sessionId ? getSessionMessages(target.sessionId) : [];
    listen({ ...target, history: chatLines(history ?? []), earlier: recent(target.agentId, target.sessionId) });
  }

  function leave() {
    stop();
    if (active) {
      const lines = [...active.earlier, ...voiceLines(voice.turns)];
      if (lines.length) setLast({ agentId: active.agentId, sessionId: active.sessionId, lines });
    }
    setActive(undefined);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  const dock = active && node ? {
    node,
    leave,
    controls: <VoiceControls voice={voice} leave={leave}
      retry={() => listen({ ...active, earlier: [...active.earlier, ...voiceLines(voice.turns)] })} />,
  } : null;

  return (
    <HandsFree.Provider value={{ begin, trigger, recent, dock }}>
      <div className={active ? "hidden" : "contents"}>{children}</div>
      {active && (
        <VoiceSession conversation={active} voice={voice} leave={leave} className={className} dockRef={setNode} />
      )}
    </HandsFree.Provider>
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

/** Keep voice text available in this open chat without saving microphone
 * transcripts to the server or resubmitting them as text messages. */
export function VoiceRecap({ agentId, sessionId, name }: { agentId: string; sessionId: string; name: string }) {
  const lines = useContext(HandsFree)?.recent(agentId, sessionId);
  if (!lines?.length) return null;
  return (
    <details className="group border-b border-border">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs text-muted-foreground hover:text-foreground">
        <AudioLines className="size-4" />Voice transcript
        <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
      </summary>
      <div className="max-h-[25dvh] space-y-3 overflow-y-auto overscroll-contain px-3 pb-3">
        <p className="text-xs text-muted-foreground">Available while this chat is open.</p>
        <Lines lines={lines} name={name} />
      </div>
    </details>
  );
}

const Lines = memo(function Lines({ lines, name }: { lines: VoiceLine[]; name: string }) {
  return lines.map(({ role, text }, index) => (
    <p key={index} className={cn("w-fit whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere] sm:text-base",
      role === "user" ? "ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-100 px-4 py-2.5 dark:bg-indigo-950/40" : "max-w-[95%]")}>
      <span className="sr-only">{role === "user" ? "You" : name} said </span>{text}
    </p>
  ));
});

function VoiceControls({ voice, leave, retry }: { voice: Voice; leave: () => void; retry: () => void }) {
  const label = voice.muted ? "Unmute" : "Mute";
  const exit = voice.on ? "Stop hands-free mode" : "Back to chat";
  return (
    <>
      {voice.on ? (
        <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground hover:bg-accent disabled:opacity-40"
          onClick={voice.mute} title={label} aria-label={label} disabled={voice.state === "connecting"} aria-pressed={voice.muted}>
          {voice.muted ? <MicOff className="size-[18px]" /> : <Mic className="size-[18px]" />}
        </button>
      ) : (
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

function VoiceSession({ conversation, voice, leave, dockRef, className }: {
  conversation: Conversation; voice: Voice; leave: () => void; dockRef: (node: HTMLDivElement | null) => void; className?: string;
}) {
  const { agent, agentId, history, earlier } = conversation;
  const look = useMemo(() => readLook(agent.avatar) ?? defaultLook(agentId), [agentId, agent.avatar]);
  const photo = portrait(agent.avatar);
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  const live = useMemo(() => voiceLines(voice.turns), [voice.turns]);
  const status = voice.muted ? "Microphone muted" : voice.state ? callLabels[voice.state] : "Voice paused";

  function latest() {
    const node = transcript.current;
    if (node) node.scrollTop = node.scrollHeight;
    follow.current = true;
    setAway(false);
  }
  useEffect(() => {
    if (follow.current) latest();
  }, [live, earlier, voice.error]);
  useEffect(() => {
    const node = transcript.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(() => { if (follow.current) latest(); });
    resize.observe(node);
    return () => resize.disconnect();
  }, []);

  return (
    <section aria-label={`Hands-free chat with ${agent.name}`}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); leave(); } }}
      className={cn("relative flex min-h-0 w-full min-w-0 flex-1 flex-col items-center overflow-hidden px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-foreground", className)}>
      <div className="flex h-[51%] min-h-0 w-full shrink-0 flex-col items-center justify-end gap-2 pb-3">
        <div className="flex h-[66%] max-h-[14.5rem] w-full max-w-[18rem] items-center justify-center">
          {photo ? <AgentAvatar agentId={agentId} name={agent.name} src={photo} size={130} className="!h-auto max-h-full max-w-full aspect-square" />
            : <CharacterCanvas look={look} view={handsFreeView(look)} stage={voice.stage} voice />}
        </div>
        <div className="flex max-w-full items-center gap-2 text-sm">
          <span className="truncate font-medium">{agent.name}</span>
          <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", voice.on && !voice.muted ? "bg-emerald-500" : "bg-muted-foreground")} />
          <span role="status" className="shrink-0 text-muted-foreground">{voice.error ? "Voice unavailable" : status}</span>
        </div>
      </div>

      <div className="relative min-h-0 w-full max-w-[46rem] flex-1">
        <div ref={transcript} tabIndex={0} role="log" aria-label="Conversation" aria-live="polite"
          onScroll={(event) => { follow.current = nearLatest(event.currentTarget); setAway(!follow.current); }}
          className="h-full space-y-4 overflow-y-auto overscroll-contain px-2 pb-3 pt-5 [mask-image:linear-gradient(transparent,black_1rem)] focus-visible:outline-ring sm:px-4">
          <Lines lines={history} name={agent.name} />
          <Lines lines={earlier} name={agent.name} />
          <Lines lines={live} name={agent.name} />
          {voice.error ? <p role="alert" className="text-center text-sm text-destructive">{voice.error.message}</p>
            : !history.length && !earlier.length && !live.length && voice.on && (
              <p className="text-center text-sm text-muted-foreground">{voice.state === "connecting" ? "Getting your microphone ready…" : "Speak naturally. You can interrupt at any time."}</p>
            )}
        </div>
        {away && <button type="button" onClick={latest} title="Jump to latest" aria-label="Jump to latest"
          className="absolute bottom-1 left-1/2 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background shadow-card hover:bg-muted">
          <ArrowDown className="size-4" />
        </button>}
      </div>

      <div className="flex w-full max-w-[46rem] shrink-0 flex-col gap-2 pt-3 sm:px-1">
        <div ref={dockRef} />
        <p className="text-center text-xs tabular-nums text-muted-foreground">
          {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")} / 10:00 · Uses account credits
        </p>
      </div>
    </section>
  );
}
