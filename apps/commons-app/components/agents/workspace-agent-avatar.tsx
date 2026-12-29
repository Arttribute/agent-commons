"use client";

import { useAuth } from "@/context/AuthContext";
import { useAgents } from "@/hooks/use-agents";
import { AgentAvatar, type AgentAvatarProps } from "./agent-avatar";

// For membership and access records that carry only a principal ID.
// Resolve from the shared workspace list, without fetching individual profiles.
export function WorkspaceAgentAvatar(props: AgentAvatarProps) {
  const { authState } = useAuth();
  const { agents } = useAgents(authState.walletAddress || undefined);
  const agent = agents.find((item) => item.agentId === props.agentId);
  return <AgentAvatar src={agent?.avatar} name={agent?.name} {...props} />;
}
