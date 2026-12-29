"use client";

import type { Presence } from "@agent-commons/sdk/presence";

import { useMemo, useState } from "react";
import { defaultLook, portrait, readLook, type AvatarSide } from "@/lib/agent-look";
import { useAgentPresence } from "@/lib/agent-presence";
import { cn } from "@/lib/utils";
import type { AgentRunState } from "@/hooks/use-agent-activity";
import { CharacterCanvas } from "./character";

export type AgentAvatarProps = {
  agentId?: string | null;
  name?: string | null;
  src?: string | null;
  size?: number;
  className?: string;
  runState?: AgentRunState;
  live?: boolean;
  stage?: Presence;
  facing?: AvatarSide;
};

export function AgentAvatar({ agentId, name, src, size = 40, className, runState, stage, facing, live = true }: AgentAvatarProps) {
  const [broken, setBroken] = useState<string>();
  const image = portrait(src);
  const look = useMemo(() => readLook(src) ?? defaultLook(agentId || name || "agent"), [src, agentId, name]);
  const active = useAgentPresence(live ? agentId : null);
  const dimensions = { width: size, height: size };
  if (image && image !== broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={image} alt={name || "Agent"} style={dimensions} onError={() => setBroken(image)}
        className={cn("shrink-0 rounded-full object-cover ring-1 ring-border", className)} />
    );
  }
  return (
    <span role="img" aria-label={name || "Agent"} style={dimensions}
      className={cn("inline-flex shrink-0 align-middle", className)}>
      <CharacterCanvas view={look.preset === "suit" ? "body" : "face"} facing={facing} look={look} stage={stage ?? active?.stage} voice={!!stage || active?.voice} live={live}
        phase={runState === "running" ? "thinking" : runState === "awaiting_input" ? "listening" : "idle"}
        approval={runState === "awaiting_approval"} />
    </span>
  );
}

/** Match the bottom-right launcher on the Library and the open artifact. */
export function FloatingAgentAvatar(props: Pick<AgentAvatarProps, "agentId" | "name" | "src">) {
  return <AgentAvatar {...props} size={44} facing="left" />;
}

export default AgentAvatar;
