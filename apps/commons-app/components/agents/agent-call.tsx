"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { startAgentCall, endAgentCall } from "@/lib/agent-calls";
import { useAgentContext } from "@/context/AgentContext";
import { callLabels, useLiveCall } from "@/hooks/use-live-call";
import { defaultLook, portrait, readLook } from "@/lib/agent-look";
import { AgentAvatar } from "./agent-avatar";
import { CharacterCanvas } from "./character";
import { Choices } from "./look-controls";

export type CallAgent = { name: string; avatar?: string | null };

export function AgentCall({ agentId, agent, sessionId, disabled }: {
  agentId: string; agent: CallAgent; sessionId: string; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"face" | "body">("face");
  const { getSessionMessages } = useAgentContext();
  const captions = useRef<HTMLDivElement>(null);
  const look = useMemo(() => readLook(agent.avatar) ?? defaultLook(agentId), [agentId, agent.avatar]);
  const photo = portrait(agent.avatar);
  const call = useLiveCall({
    agentId,
    connect: async (offer) => {
      const history = (sessionId ? getSessionMessages(sessionId) ?? [] : [])
        .filter((message) => ["human", "user", "ai", "assistant"].includes(message.role) && typeof message.content === "string" && message.content.trim())
        .slice(-10).map((message) => ({
          role: ["human", "user"].includes(message.role) ? "user" as const : "assistant" as const,
          text: message.content.trim().slice(0, 2000),
        }));
      const result = await startAgentCall({ ...offer, agentId, history });
      if (!result.ticket) throw new Error(result.error);
      return result.ticket;
    },
    close: endAgentCall,
  });

  useEffect(() => {
    if (captions.current) captions.current.scrollTop = captions.current.scrollHeight;
  }, [call.turns]);
  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!next) call.stop();
      else setView(look.preset === "suit" ? "body" : "face");
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <button type="button" disabled={disabled} title="Live call" aria-label={`Call ${agent.name}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40">
          <Phone className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] flex-col items-center overflow-hidden rounded-3xl p-5 text-center sm:rounded-3xl">
        <DialogTitle className="max-w-[80%] truncate text-lg font-medium">{agent.name}</DialogTitle>
        <div className="flex h-[clamp(100px,27dvh,256px)] w-full shrink-0 items-center justify-center">
          {photo ? <AgentAvatar agentId={agentId} name={agent.name} src={photo} size={120} />
            : <CharacterCanvas look={look} view={view} stage={call.stage} voice />}
        </div>
        {!photo && <Choices label="Call view" options={["face", "body"] as const} value={view} onChange={setView} />}
        <div role="status" className="flex items-center gap-2 text-sm font-medium">
          {call.on && <span className="h-2 w-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" />}
          {call.muted ? "Microphone muted" : call.state ? callLabels[call.state] : "Live voice"}
          {call.state && <span className="tabular-nums text-muted-foreground">{Math.floor(call.seconds / 60)}:{String(call.seconds % 60).padStart(2, "0")}</span>}
        </div>
        <DialogDescription className="max-w-sm text-xs leading-5">
          {call.on ? "Speak naturally or interrupt at any time. Leaving this tab ends the call."
            : "Uses account credits for up to 10 minutes. Voice uses your agent’s profile and recent chat text. Tools and files are available in text chat."}
        </DialogDescription>
        {call.turns.length > 0 && (
          <div ref={captions} aria-label="Live captions" className="max-h-44 min-h-0 w-full space-y-2 overflow-y-auto overscroll-contain text-left text-sm">
            {call.turns.map((turn) => (
              <p className="break-words" key={turn.id}>
                <span className="mr-2 font-medium">{turn.who === "user" ? "You" : agent.name}</span>
                {turn.text}{turn.interrupted && "…"}
              </p>
            ))}
          </div>
        )}
        {call.error && <p role="alert" className="text-sm text-destructive">{call.error.message}</p>}
        <div className="flex shrink-0 gap-2">
          {call.on ? <>
            <Button variant="outline" className="rounded-full" onClick={call.mute} disabled={call.state === "connecting"} aria-pressed={call.muted}>
              {call.muted ? <MicOff /> : <Mic />}{call.muted ? "Unmute" : "Mute"}
            </Button>
            <Button variant="destructive" className="rounded-full" onClick={call.stop}><PhoneOff />End call</Button>
          </> : <Button className="rounded-full px-6" onClick={() => void call.start()}><Phone />{call.state === "ended" ? "Call again" : "Start call"}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
