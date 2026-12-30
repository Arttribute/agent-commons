import { notifyAgentsChanged } from "@/hooks/use-agents";
import type { PurposeDraft } from "@/lib/agent-setup";
import { localAgentToCommon } from "@/lib/local-agent-adapter";
import type { CommonAgent } from "@/types/agent";

// Save just the approved fields. In particular, choosing a face later must
// never replace the prompt with a stale copy from the start of the chat.
export async function saveProfile(
  agentId: string,
  local: boolean,
  change: PurposeDraft | { avatar: string; ttsProvider?: string | null; ttsVoice?: string | null },
  onAgentUpdated?: (agent: CommonAgent) => void
) {
  let updated: CommonAgent;
  if (local) {
    const bridge = window.agentCommonsLocal;
    const agent = (await bridge?.getState())?.agents.find((item) => item.id === agentId);
    if (!bridge || !agent) throw new Error("Local agent unavailable.");
    const state = await bridge.saveAgent({
      id: agentId,
      name: agent.name,
      model: agent.model,
      instructions: agent.instructions,
      ...change,
    });
    const current = state.agents.find((item) => item.id === agentId);
    if (!current) throw new Error("Local agent unavailable.");
    updated = localAgentToCommon(current, state);
  } else {
    const response = await fetch(`/api/agents/${encodeURIComponent(agentId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    });
    const result = await response.json();
    if (!response.ok || result.data?.agentId !== agentId) throw new Error("Agent update failed.");
    updated = result.data;
  }
  if (
    "avatar" in change
      ? updated.avatar !== change.avatar ||
        (change.ttsVoice !== undefined && ((updated.ttsVoice ?? null) !== change.ttsVoice ||
          (updated.ttsProvider ?? null) !== change.ttsProvider))
      : updated.instructions !== change.instructions || updated.description !== change.description
  ) {
    throw new Error("Agent update failed.");
  }
  onAgentUpdated?.(updated);
  notifyAgentsChanged();
}
